// SPDX-License-Identifier: GPL-2.0-or-later
#include "ansi.h"
#include "hal.h"
#include "timer.h"
#include "kick75_rf.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

int SD1;
USART_MGR_STRUCT Usart_Mgr;
DEV_INFO_STRUCT dev_info;
bool f_goto_sleep, f_dial_sw_init_ok = true;
uint16_t no_act_time;
static bool held;
uint32_t matrix_get_row(uint8_t row) { return row == MATRIX_ROWS - 1 && held ? 1U << 16 : 0; }
static uint32_t now, accepted, dispatched;
static uint8_t queue[256];
static size_t count;

uint32_t timer_read32(void) { return now; }
uint32_t timer_elapsed32(uint32_t start) { return now - start; }
void sdStop(int *driver) {
    assert(driver == &SD1);
    count = 0;
}
void sdStart(int *driver, const SerialConfig *config) {
    assert(driver == &SD1 && config->speed == 460800 && config->cr1 == (USART_CR1_M0 | USART_CR1_PCE));
}
msg_t sdGetTimeout(int *driver, uint32_t timeout) {
    assert(driver == &SD1 && timeout == 0);
    if (!count) return -1;
    uint8_t byte = queue[0];
    memmove(queue, queue + 1, --count);
    return byte;
}
uint32_t sdWriteTimeout(int *driver, uint8_t *buf, uint32_t len, uint32_t timeout) {
    assert(driver == &SD1 && timeout > 0 && timeout <= 3);
    return buf[0] == UART_HEAD ? len : 0;
}
void kick75_rf_status_mark_valid(void) { ++accepted; }
void RF_Protocol_Receive(void) {
    const uint8_t *p = Usart_Mgr.RXDBuf;
    uint8_t n = Usart_Mgr.RXDLen;
    assert(Usart_Mgr.RXDState == RX_Done && p[0] == UART_HEAD);
    ++dispatched;
    if (n == 3) {
        assert(p[2] == 0xa0 && p[1] != CMD_RF_STS_SYSC && p[1] != CMD_READ_DATA);
        return;
    }
    assert(n >= 5 && n <= UART_MAX_LEN && n == p[3] + 5);
    uint8_t sum = 0;
    for (int i = 4; i < n - 1; ++i) sum += p[i];
    assert(p[n-1] == sum);
    if (p[1] == CMD_READ_DATA) assert(n >= 37);
    if (p[1] == CMD_RF_STS_SYSC) {
        assert(n >= 10);
        if (p[4] == dev_info.link_mode) {
            dev_info.rf_state = p[5];
            kick75_rf_status_received();
        }
    }
}

static void feed(const uint8_t *data, size_t len) {
    assert(count + len <= sizeof(queue));
    memcpy(queue + count, data, len);
    count += len;
    kick75_rf_receive();
}
static void status(uint8_t mode, uint8_t state) {
    uint8_t p[] = {90,201,0,5,mode,state,0,0,80,mode+state+80};
    feed(p, sizeof(p));
}
static void framing(void) {
    uint8_t good[] = {90,201,0,5,0,3,0,0,87,90};
    for (size_t i=0; i<=sizeof(good); ++i) {
        uint32_t before = accepted;
        feed(good,i);
        ++now;
        feed(good+i,sizeof(good)-i);
        assert(accepted == before+1);
    }
    uint8_t burst[] = {0,10,90,242,160,90,201,0,5,0,4,0,0,85,89,
                       90,201,0,5,0,3,0,0,85,88,90,242,160};
    uint32_t before = dispatched;
    feed(burst,sizeof(burst));
    assert(dispatched == before+4 && dev_info.rf_state == RF_CONNECT);
    assert(kick75_rf_take_resync() && !kick75_rf_take_resync());
    uint8_t bad[] = {90,201,0,5,0,4,0,0,85,1,90,201,0,1,0,0,
                     90,129,160,90,201,0,255,90,201,0,59};
    before = dispatched;
    feed(bad,sizeof(bad));
    feed(good,sizeof(good));
    now += 15;
    kick75_rf_receive();
    assert(dispatched == before+1);
    uint8_t noise[128] = {0};
    feed(noise,sizeof(noise));
    assert(count == 64);
    kick75_rf_receive();
    assert(count == 0);
    assert(kick75_uart_write(good,sizeof(good)) && !kick75_uart_write(noise,2));

    uint8_t config[37] = {UART_HEAD, CMD_READ_DATA, 0, FUNC_VALID_LEN};
    before = dispatched;
    feed(config, sizeof(config));
    assert(dispatched == before);
    kick75_rf_config_window(true);
    feed(config, sizeof(config));
    kick75_rf_config_window(false);
    feed(config, sizeof(config));
    assert(dispatched == before + 1);
    feed(good, 5);
    kick75_rf_restart_uart();
    feed(good + 5, 5);
    assert(dispatched == before + 1);
}
static void recovery(void) {
    uint8_t ack[] = {90,242,160};
    now = UINT32_MAX - 1000;
    status(0,3);
    for (int i=0;i<8;++i) {
        now += 200;
        feed(ack,3);
        status(1,3);
    }
    status(0,3); // late reply must win, even across timer wrap
    assert(kick75_rf_poll() == KICK75_RF_NONE);
    for (int i=0;i<8;++i) {
        now += 200;
        feed(ack,3);
        status(1,3);
    }
    assert(kick75_rf_poll() == KICK75_RF_RESET);
    now += 2000;
    assert(kick75_rf_poll() == KICK75_RF_NONE);
    status(0,3);
    assert(kick75_rf_take_resync());
    now += 1600;
    assert(kick75_rf_poll() == KICK75_RF_NONE); // still cooling
    status(0,3);
    assert(kick75_rf_take_resync());
    now += 16000;
    status(0,3);
    for (int i=0;i<=40;++i) {
        now += 200;
        status(0,4);
        assert(kick75_rf_poll() == (i==10 ? KICK75_RF_RELINK :
                                    i==30 ? KICK75_RF_RESET : KICK75_RF_NONE));
    }
    status(0,3);
    assert(kick75_rf_take_resync() && !kick75_rf_take_resync());
    no_act_time = 600;
    status(0,4);
    now += 20000;
    status(0,4);
    assert(kick75_rf_poll() == KICK75_RF_NONE);
    held = true;
    assert(kick75_rf_active());
    assert(kick75_rf_poll() == KICK75_RF_NONE);
    now += 2000;
    status(0,4);
    assert(kick75_rf_poll() == KICK75_RF_RELINK);
    now += 4000;
    status(0,4);
    assert(kick75_rf_poll() == KICK75_RF_RESET);
    held = false;
    no_act_time = 0;
    kick75_rf_sleeping(true);
    now += 20000;
    assert(kick75_rf_poll() == KICK75_RF_NONE);
    kick75_rf_sleeping(false);
    assert(kick75_rf_poll() == KICK75_RF_NONE);
    for (int mode = 1; mode <= 4; ++mode) {
        dev_info.link_mode = mode;
        status(mode,3);
        status(mode,4);
        now += 20000;
        status(mode,4);
        assert(kick75_rf_poll() == KICK75_RF_NONE);
        assert(!kick75_rf_take_resync());
        now += 20000; // new 2.4G watchdog never takes over USB or BLE
        assert(kick75_rf_poll() == KICK75_RF_NONE);
    }
    dev_info.link_mode = 0;
    no_act_time = 600;
    for (int state=1; state<=6; ++state) {
        if (state != RF_PAIRING && state != RF_SLEEP && state != RF_SNIF) continue;
        status(0,state);
        now += 20000;
        assert(kick75_rf_poll() == KICK75_RF_NONE);
    }
}
int main(void) {
    framing();
    recovery();
    puts("Kick75 RF tests passed");
}
