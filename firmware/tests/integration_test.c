/* Exercise the patched NuPhy code against simulated hardware.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */
#include "ansi.h"
#include "kick75_rf.h"
#include "kick75_agent_light.h"
#include <assert.h>
#include <stdio.h>

DEV_INFO_STRUCT dev_info = {.link_mode = LINK_RF_24};
user_config_t user_config = {.sleep_enable = true};
bool f_uart_ack, f_rf_read_data_ok, f_rf_sts_sysc_ok, f_rf_new_adv_ok, f_rf_reset, f_rf_hand_ok;
bool f_goto_sleep, f_wakeup_prepare, f_send_channel, f_dial_sw_init_ok = true;
uint8_t host_mode = HOST_RF_TYPE, rf_blink_cnt, keyboard_protocol;
uint16_t rf_link_show_time, rf_linking_time, no_act_time;
host_driver_t *m_host_driver;
extern host_driver_t rf_host_driver;
void uart_send_mouse_report(void);
void uart_send_consumer_report(void);
void uart_send_system_report(void);
report_nkro_t *nkro_report;
int SD1;
static uint32_t now, writes[256], resets, restarts, led_writes;
static bool held, resetting, blocked, short_keys;
static uint8_t rx[10], pos = sizeof(rx), last_keys[8], last_bits[16];

uint32_t timer_read32(void) { return now; }
uint32_t timer_elapsed32(uint32_t start) { return now - start; }
uint32_t matrix_get_row(uint8_t row) { return held && row == 1; }
void uart_init(uint32_t baud) { assert(baud == 460800); }
host_driver_t *host_get_driver(void) { return NULL; }
void host_set_driver(host_driver_t *driver) { (void)driver; }
void m_break_all_key(void) {}
led_t host_keyboard_led_state(void) { return (led_t){false}; }
bool rgb_matrix_indicators_advanced_user(uint8_t min, uint8_t max) { return min < max; }
void rgb_matrix_set_color(uint8_t index, uint8_t r, uint8_t g, uint8_t b) {
    assert(index >= 80 && index < 85 && (r || g || b));
    ++led_writes;
}
void eeconfig_update_user_datablock(const void *data) { assert(data == &user_config); }
void writePinLow(int pin) { if (pin == NRF_RESET_PIN) resetting = true; }
void writePinHigh(int pin) {
    if (pin == NRF_RESET_PIN) {
        assert(resetting);
        ++resets;
        resetting = false;
    }
}
void sdStop(int *driver) { assert(driver == &SD1 && resetting); }
void sdStart(int *driver, const SerialConfig *config) {
    assert(driver == &SD1 && resetting && config->speed == 460800);
    ++restarts;
    blocked = short_keys = false;
}
msg_t sdGetTimeout(int *driver, uint32_t timeout) {
    assert(driver == &SD1 && timeout == 0);
    return pos == sizeof(rx) ? -1 : rx[pos++];
}
uint32_t sdWriteTimeout(int *driver, uint8_t *buf, uint32_t len, uint32_t timeout) {
    assert(driver == &SD1 && timeout == 3 && buf[0] == UART_HEAD && len == buf[3] + 5U);
    if (blocked) return 0;
    if (short_keys && buf[1] == CMD_RPT_BYTE_KB) return len - 1;
    ++writes[buf[1]];
    if (buf[1] == CMD_RPT_BYTE_KB) memcpy(last_keys, buf + 4, sizeof(last_keys));
    if (buf[1] == CMD_RPT_BIT_KB) memcpy(last_bits, buf + 4, sizeof(last_bits));
    return len;
}

#include "timer_pro.inc"
void uart_receive_pro(void);
void uart_send_report_func(void);
void uart_send_report_keyboard(report_keyboard_t *report);
void uart_send_report_nkro(report_nkro_t *report);
void dev_sts_sync(void);
uint8_t uart_send_cmd(uint8_t cmd, uint8_t wait_ack, uint8_t delayms);
void Sleep_Handle(void);
void via_custom_value_command_kb(uint8_t *data, uint8_t length);

static void status(uint8_t state, uint8_t leds) {
    uint8_t mode = dev_info.link_mode;
    uint8_t frame[] = {UART_HEAD, CMD_RF_STS_SYSC, 0, 5, mode, state, leds, 0, 73, mode + state + leds + 73};
    memcpy(rx, frame, sizeof(frame));
    pos = 0;
    uart_receive_pro();
    assert(dev_info.rf_state == state);
}

static void stale_status(void) {
    rx[4] = LINK_BT_1;
    rx[9] = LINK_BT_1 + rx[5] + rx[6] + 73;
    pos = 0;
    uart_receive_pro();
}

static void check_lights_and_battery(void) {
    uint8_t data[32] = {id_custom_get_value, 0, 0x15};
    via_custom_value_command_kb(data, sizeof(data));
    assert(data[5] == 0xff);
    dev_info.rf_baterry = 100;
    uint8_t invalid[] = {UART_HEAD, CMD_RF_STS_SYSC, 0, 5, LINK_RF_24, RF_CONNECT, 0, 0, 255, (uint8_t)(LINK_RF_24 + RF_CONNECT + 255)};
    memcpy(rx, invalid, sizeof(invalid));
    pos = 0;
    uart_receive_pro();
    via_custom_value_command_kb(data, sizeof(data));
    assert((data[4] & 1) && data[5] == 0xff);
    status(RF_CONNECT, 0);
    now += 2000;
    via_custom_value_command_kb(data, sizeof(data));
    assert(!(data[4] & 1) && data[5] == 0xff);
    status(RF_CONNECT, 0);
    dev_info.link_mode = LINK_USB;
    via_custom_value_command_kb(data, sizeof(data));
    assert(!(data[4] & 1) && data[5] == 0xff);
    dev_info.link_mode = LINK_RF_24;
    status(RF_CONNECT, 0x1a);
    via_custom_value_command_kb(data, sizeof(data));
    assert(data[3] == 2 && (data[4] & 9) == 9 && data[5] == 73);
    assert(kick75_agent_caps_lock_active());
    kick75_agent_light_render();
    uint8_t symbols[] = {1, 5, 0, 1, 5};
    for (size_t i = 0; i < sizeof(symbols); ++i) {
        now += 120;
        status(RF_CONNECT, symbols[i] | 2);
        kick75_agent_light_render();
    }
    assert(led_writes == 5);
    status(RF_DISCONNECT, 0);
    kick75_agent_light_render();
    status(RF_CONNECT, 2);
    kick75_agent_light_render();
    assert(led_writes == 5 && kick75_agent_get_state() == KICK75_AGENT_STATE_IDLE);
}

int main(void) {
    check_lights_and_battery();
    uart_send_mouse_report();
    uart_send_system_report();
    uart_send_consumer_report();
    assert(!writes[CMD_RPT_MS] && !writes[CMD_RPT_SYS] && !writes[CMD_RPT_CONSUME]);
    rf_host_driver.send_mouse(&(report_mouse_t){.buttons = 1});
    rf_host_driver.send_extra(&(report_extra_t){.report_id = REPORT_ID_SYSTEM, .usage = 0x82});
    rf_host_driver.send_extra(&(report_extra_t){.report_id = REPORT_ID_CONSUMER, .usage = 0xe9});
    assert(writes[CMD_RPT_MS] == 3 && writes[CMD_RPT_SYS] == 3 && writes[CMD_RPT_CONSUME] == 3);
    report_keyboard_t keys = {.keys = {26}}; // W
    uart_send_report_keyboard(&keys);
    held = true;
    timer_pro();
    for (int i = 1; i <= 37000; ++i) {
        now += 10;
        timer_pro();
        if (!(i % 20)) status(RF_CONNECT, 2);
        uart_send_report_func();
        dev_sts_sync();
        Sleep_Handle();
        assert(!f_goto_sleep && !f_wakeup_prepare);
    }
    assert(no_act_time == 0 && writes[CMD_RPT_BYTE_KB] > 18000 && resets == 0);
    for (int i = 0; i <= 30; ++i) {
        now += 200;
        status(RF_DISCONNECT, 0);
        dev_sts_sync();
        Sleep_Handle();
        assert(!f_goto_sleep && writes[CMD_SET_LINK] == (unsigned)((i >= 10) + (i >= 30)));
    }
    assert(resets == 1 && restarts == 1);
    // Key released while offline. Both reports must be fresh, including zero releases.
    held = false;
    keys.keys[0] = 0;
    uart_send_report_keyboard(&keys);
    uint32_t before = writes[CMD_RPT_BYTE_KB], bits = writes[CMD_RPT_BIT_KB];
    now += 200;
    status(RF_CONNECT, 0);
    dev_sts_sync();
    assert(writes[CMD_RPT_BYTE_KB] == before + 3 && writes[CMD_RPT_BIT_KB] == bits + 3);
    assert(!memcmp(last_keys, (uint8_t[8]){0}, 8) && !memcmp(last_bits, (uint8_t[16]){0}, 16));

    // NuPhy splits the first six NKRO keys and the remaining bits. Change
    // both parts while offline and check what the host would receive.
    report_nkro_t multi = {.mods = 2, .bits = {0xf0, 7}};
    nkro_report = &multi;
    status(RF_DISCONNECT, 0);
    uart_send_report_nkro(&multi);
    now += 200;
    status(RF_CONNECT, 0);
    dev_sts_sync();
    assert(!memcmp(last_keys, (uint8_t[]){2, 0, 4, 5, 6, 7, 8, 9}, 8));
    assert(last_bits[2] == 4);
    status(RF_DISCONNECT, 0);
    memset(&multi, 0, sizeof(multi));
    uart_send_report_nkro(&multi);
    now += 200;
    status(RF_CONNECT, 0);
    dev_sts_sync();
    assert(!memcmp(last_keys, (uint8_t[8]){0}, 8) && !memcmp(last_bits, (uint8_t[16]){0}, 16));

    now += 16000;
    status(RF_CONNECT, 0);
    // A wedged transmitter may still receive valid status updates.
    blocked = true;
    for (int i = 0; i <= 8; ++i) {
        now += 200;
        status(RF_CONNECT, 0);
        dev_sts_sync();
        assert(resets == (i < 8 ? 1U : 2U));
    }
    assert(resets == 2 && restarts == 2 && !blocked && writes[CMD_SET_LINK] == 3);
    now += 200;
    status(RF_CONNECT, 0);
    dev_sts_sync();
    no_act_time = SLEEP_TIME_DELAY;
    Sleep_Handle();
    assert(f_goto_sleep);
    now += 50;
    Sleep_Handle();
    assert(f_wakeup_prepare);
    now += 30000;
    dev_sts_sync();
    assert(resets == 2);
    no_act_time = 0;
    Sleep_Handle();
    assert(!f_wakeup_prepare);

    f_send_channel = true;
    uart_send_cmd(CMD_NEW_ADV, 0, 1);
    for (int i = 0; i < 20; ++i) {
        now += 200;
        stale_status();
        dev_sts_sync();
        assert(dev_info.rf_state == RF_PAIRING && writes[CMD_SET_LINK] == 3 && resets == 2);
    }

    // Exit pairing without connecting. The radio ignores the first SET_LINK
    // after reset but still replies. Retry softly every 15s while active.
    status(RF_PAIRING, 0);
    held = true;
    for (int i = 0; i <= 450; ++i) {
        now += 200;
        timer_pro();
        status(i < 300 ? RF_DISCONNECT : RF_LINKING, 0);
        dev_sts_sync();
        Sleep_Handle();
        unsigned expected = 3 + (i >= 10) + (i >= 30 ? 1 + (i - 30) / 75 : 0);
        assert(writes[CMD_SET_LINK] == expected && resets == (unsigned)(2 + (i >= 30)));
        assert(!f_goto_sleep && !f_wakeup_prepare);
    }
    status(RF_CONNECT, 0);
    uint32_t links = writes[CMD_SET_LINK];
    for (int i = 0; i < 6; ++i) {
        now += 200;
        stale_status();
        if (i == 5) status(RF_CONNECT, 0);
        dev_sts_sync();
    }
    assert(writes[CMD_SET_LINK] == links && dev_info.rf_state == RF_CONNECT);

    // Short writes of keyboard reports must not be masked by successful
    // status queries or by successful NKRO writes.
    short_keys = true;
    keys.keys[0] = 26;
    uart_send_report_keyboard(&keys);
    for (int i = 1; i <= 9; ++i) {
        now += 200;
        status(RF_CONNECT, 0);
        dev_sts_sync();
        assert(resets == (unsigned)(3 + (i >= 8)));
    }
    assert(writes[CMD_SET_LINK] == links + 1 && last_keys[2] == 26);
    for (int mode = LINK_BT_1; mode <= LINK_USB; ++mode) {
        dev_info.link_mode = mode;
        for (int i = 0; i < 50; ++i) {
            now += 200;
            status(RF_DISCONNECT, 0);
            dev_sts_sync();
        }
        assert(resets == 4 && writes[CMD_SET_LINK] == links + 1);
    }
    puts("Kick75 patch and NuPhy integration tests passed");
}
