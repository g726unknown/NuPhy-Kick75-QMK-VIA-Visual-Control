/* NuPhy Kick75 UART framing and wireless recovery.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */
#include "ansi.h"
#include "kick75_rf.h"
#include "timer.h"
#include "hal.h"
#include <string.h>

extern USART_MGR_STRUCT Usart_Mgr;
extern DEV_INFO_STRUCT dev_info;
extern uint16_t no_act_time;
extern bool f_goto_sleep;
extern bool f_dial_sw_init_ok;
extern void RF_Protocol_Receive(void);
extern void kick75_rf_status_mark_valid(void);

#define FRAME_GAP_MS 12
#define MISSING_MS 1600
#define RETRY_MS 2000
#define ESCALATE_MS 4000
#define PAIRING_GRACE_MS 120000
#define RESET_COOLDOWN_MS 15000

// NuPhy's host.c invokes these no-argument hooks before driver dispatch.
// Only rf_host_driver receives the actual report. Never send it twice or
// interpret an unspecified register value as a pointer to a report.
void uart_send_mouse_report(void) {}
void uart_send_consumer_report(void) {}
void uart_send_system_report(void) {}

// The stock 10 ms counter measures key transitions. Holding a movement
// key for several seconds is still activity, even without transitions.
bool kick75_rf_key_held(void) {
    for (uint8_t row = 0; row < MATRIX_ROWS; ++row) {
        if (matrix_get_row(row)) return true;
    }
    return false;
}

bool kick75_rf_active(void) {
    return no_act_time < 500 || kick75_rf_key_held();
}

// Incoming status frames alone cannot prove that the TX queue drains.
enum { TX_OTHER = 1, TX_KEYS = 2, TX_BITS = 4 };
static uint8_t tx_blocked;
static uint32_t blocked_since;

bool kick75_uart_write(uint8_t *data, uint32_t length) {
    bool sent = sdWriteTimeout(&SD1, data, length, TIME_MS2I(3)) == length;
    // A short status query can succeed even if keyboard reports cannot.
    uint8_t kind = TX_OTHER;
    if (length >= 2 && data[1] == CMD_RPT_BYTE_KB) kind = TX_KEYS;
    if (length >= 2 && data[1] == CMD_RPT_BIT_KB) kind = TX_BITS;
    if (dev_info.link_mode != LINK_RF_24) {
        tx_blocked = 0;
    } else if (sent) {
        tx_blocked &= ~kind;
    } else {
        if (!tx_blocked) blocked_since = timer_read32();
        tx_blocked |= kind;
    }
    return sent;
}

static bool reading_config;

void kick75_rf_config_window(bool open) {
    reading_config = open;
}

static uint8_t pending[UART_MAX_LEN];
static uint8_t used;
static uint32_t last_byte;

// A radio reset alone cannot clear a stalled MCU transmit queue. QMK's
// uart_init() only runs once. Restore rf_uart_init's 460800 8E1 settings
// while the module is held in reset, discarding both old queues.
void kick75_rf_restart_uart(void) {
    static const SerialConfig config = {
        .speed = 460800,
        .cr1 = USART_CR1_M0 | USART_CR1_PCE,
    };
    sdStop(&SD1);
    used = 0;
    tx_blocked = 0;
    sdStart(&SD1, &config);
}

static void consume(uint8_t n) {
    used -= n;
    memmove(pending, pending + n, used);
}

// Process every complete frame, including a short ACK adjacent to a
// payload frame. Never let an ACK masquerade as a status/config payload.
static void parse_frames(bool expired) {
    while (used) {
        if (pending[0] != UART_HEAD) {
            consume(1);
            continue;
        }
        if (used < 3) break;

        uint8_t cmd = pending[1];
        uint8_t size = 3;
        if (pending[2] != 0xA0 || cmd == CMD_RF_STS_SYSC || cmd == CMD_READ_DATA) {
            if (used < 4) break;
            uint8_t len = pending[3];
            if (len > UART_MAX_LEN - 5 ||
                (cmd == CMD_RF_STS_SYSC && len < 5) ||
                (cmd == CMD_READ_DATA && len < FUNC_VALID_LEN)) {
                consume(1);
                continue;
            }
            size = len + 5;
            if (used < size) {
                if (!expired) break;
                consume(1);
                continue;
            }
            uint8_t sum = 0;
            for (uint8_t i = 4; i < size - 1; ++i) sum += pending[i];
            if (sum != pending[size - 1]) {
                consume(1);
                continue;
            }
        }

        // Only the boot-time READ_DATA exchange may change saved channels.
        if (cmd == CMD_READ_DATA && !reading_config) {
            consume(size);
            continue;
        }
        memcpy(Usart_Mgr.RXDBuf, pending, size);
        Usart_Mgr.RXDLen = size;
        Usart_Mgr.RXDState = RX_Done;
        RF_Protocol_Receive();
        Usart_Mgr.RXDLen = 0;
        consume(size);
    }
    if (expired) used = 0;
}

void kick75_rf_receive(void) {
    if (used && timer_elapsed32(last_byte) >= FRAME_GAP_MS) parse_frames(true);
    // A noisy radio must yield to the key matrix even when RX never empties.
    for (uint8_t budget = UART_MAX_LEN; budget; --budget) {
        msg_t byte = sdGetTimeout(&SD1, TIME_IMMEDIATE);
        if (byte < 0) break;
        if (used == sizeof(pending)) consume(1);
        pending[used++] = (uint8_t)byte;
        last_byte = timer_read32();
        parse_frames(false);
    }
}

static struct {
    uint8_t mode;
    bool initialized;
    bool lost;
    bool retried;
    bool reset_once;
    bool resync;
    bool inactive;
    uint32_t last_status;
    uint32_t lost_since;
} radio_health;
static bool sleeping;
static bool cooling;
static uint32_t reset_at;

static void restart_tracking(void) {
    memset(&radio_health, 0, sizeof(radio_health));
    radio_health.initialized = true;
    radio_health.mode = dev_info.link_mode;
    radio_health.last_status = timer_read32();
}

void kick75_rf_manual_link(void) {
    restart_tracking();
    tx_blocked = 0;
    used = 0;
}

void kick75_rf_sleeping(bool value) {
    if (sleeping == value) return;
    sleeping = value;
    // A wake is a user request for connectivity, even if the first
    // response from the module still reports DISCONNECT.
    kick75_rf_manual_link();
}

void kick75_rf_status_received(void) {
    // Called inside parse_frames, so never modify the RX buffer here.
    if (!radio_health.initialized || radio_health.mode != dev_info.link_mode) {
        restart_tracking();
    }
    radio_health.last_status = timer_read32();
    kick75_rf_status_mark_valid();
    if (dev_info.rf_state == RF_CONNECT) {
        if (radio_health.lost) radio_health.resync = true;
        radio_health.lost = radio_health.retried = radio_health.reset_once = false;
    } else if (dev_info.rf_state == RF_PAIRING) {
        restart_tracking();
    } else if (!radio_health.lost) {
        // Also track an explicit disconnect immediately after pairing.
        radio_health.lost = true;
        radio_health.lost_since = radio_health.last_status;
    }
}

bool kick75_rf_take_resync(void) {
    // Retry partial key reports even after the stock periodic resend stops.
    if (!radio_health.resync && !(tx_blocked & (TX_KEYS | TX_BITS))) return false;
    if (radio_health.mode != LINK_RF_24 || dev_info.link_mode != LINK_RF_24 ||
        dev_info.rf_state != RF_CONNECT || !f_dial_sw_init_ok || sleeping || f_goto_sleep) return false;
    radio_health.resync = false;
    return true;
}

kick75_rf_action_t kick75_rf_poll(void) {
    if (!radio_health.initialized || radio_health.mode != dev_info.link_mode) {
        kick75_rf_manual_link();
        return KICK75_RF_NONE;
    }
    if (sleeping || f_goto_sleep || !f_dial_sw_init_ok || radio_health.mode != LINK_RF_24) {
        radio_health.last_status = timer_read32();
        return KICK75_RF_NONE;
    }

    // Evaluate after RX so a fresh reply cancels a pending silence timeout.
    bool pairing = dev_info.rf_state == RF_PAIRING;
    bool resting = dev_info.rf_state == RF_SLEEP || dev_info.rf_state == RF_SNIF;
    uint32_t silent_ms = timer_elapsed32(radio_health.last_status);
    if (pairing && silent_ms < PAIRING_GRACE_MS) return KICK75_RF_NONE;
    bool active = kick75_rf_active();
    if (!active) {
        radio_health.inactive = true;
        if (resting || radio_health.reset_once) return KICK75_RF_NONE;
    } else if (radio_health.inactive) {
        radio_health.inactive = false;
        radio_health.lost_since = timer_read32();
        radio_health.retried = radio_health.reset_once = false;
        if (resting) {
            radio_health.last_status = timer_read32();
            return KICK75_RF_NONE;
        }
    }
    bool missing = silent_ms >= MISSING_MS || (tx_blocked && timer_elapsed32(blocked_since) >= MISSING_MS);
    bool active_loss = radio_health.lost && active;
    // A module can miss the first SET_LINK while rebooting. Keep trying
    // at low frequency without repeatedly resetting a responsive module.
    uint32_t retry_after = radio_health.reset_once ? RESET_COOLDOWN_MS : RETRY_MS;
    if (active_loss && !missing && (!radio_health.retried || radio_health.reset_once) &&
        timer_elapsed32(radio_health.lost_since) >= retry_after) {
        radio_health.retried = true;
        radio_health.lost_since = timer_read32();
        return KICK75_RF_RELINK;
    }
    bool stuck = active_loss && radio_health.retried && !radio_health.reset_once &&
                 timer_elapsed32(radio_health.lost_since) >= ESCALATE_MS;
    if (!missing && !stuck) return KICK75_RF_NONE;
    // Even during reset cooldown, a silent link needs fresh key reports
    // when it recovers. Avoid repeated resets for a responsive receiver.
    if (!radio_health.lost) {
        radio_health.lost = true;
        radio_health.lost_since = timer_read32();
    }
    if (cooling && timer_elapsed32(reset_at) < RESET_COOLDOWN_MS) return KICK75_RF_NONE;
    cooling = true;
    reset_at = timer_read32();
    radio_health.lost_since = reset_at;
    radio_health.last_status = reset_at;
    radio_health.reset_once = radio_health.retried = true;
    return KICK75_RF_RESET;
}
