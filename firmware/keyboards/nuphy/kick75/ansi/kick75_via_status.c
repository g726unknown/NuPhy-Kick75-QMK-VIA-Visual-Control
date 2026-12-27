/*
 * Kick75 Control optional read-only status + Agent light extension.
 * SPDX-License-Identifier: GPL-2.0-or-later
 *
 * Uses VIA's keyboard-level custom channel 0. QMK's stock RGB Matrix
 * channel 3 remains entirely owned by quantum/via.c.
 */
#include "ansi.h"
#include "kick75_agent_light.h"
#include "timer.h"

#ifdef VIA_ENABLE
#include "via.h"
#endif

#define KICK75_VALUE_STATUS_V2   0x15
#define KICK75_VALUE_AGENT_STATE 0x16
#define KICK75_VALUE_CAPS_LIGHT  0x17
#define KICK75_STATUS_VERSION    2

#define KICK75_AGENT_FLAG_CAPS_ON_CAPS_KEY 0x01
#define KICK75_AGENT_FLAG_WIRELESS_STATE   0x02

extern DEV_INFO_STRUCT dev_info;
extern USART_MGR_STRUCT Usart_Mgr;
extern user_config_t user_config;

/* Written from the RF/main context, read from the VIA command handler. */
// dev_sts_sync polls every 200 ms. Expire a sample after ten missed polls.
#define KICK75_STATUS_TIMEOUT_MS 2000
static volatile uint32_t kick75_status_time;
static volatile uint8_t  kick75_battery = 0xFF;
static volatile bool    kick75_status_valid      = false;
static volatile uint8_t kick75_status_valid_mode = 0xFF;

/* Called only after rf.c accepts a matching RF status packet. */
void kick75_rf_status_mark_valid(void) {
    // The stock parser retains the previous value on out-of-range input.
    // Check the matched frame before trusting the (charge-adjusted) value.
    kick75_status_valid = false;
    kick75_battery = Usart_Mgr.RXDBuf[8] <= 100 ? dev_info.rf_baterry : 0xFF;
    kick75_status_time = timer_read32();
    kick75_status_valid_mode = dev_info.link_mode;
    kick75_status_valid = true;
}

#ifdef VIA_ENABLE
static uint16_t kick75_status_sequence = 0;

void via_custom_value_command_kb(uint8_t *data, uint8_t length) {
    if (length >= 4 && data[1] == id_custom_channel && data[2] == KICK75_VALUE_AGENT_STATE) {
        if (data[0] == id_custom_get_value) {
            if (length < 8) {
                data[0] = id_unhandled;
                return;
            }
            data[3] = KICK75_AGENT_PROTOCOL_VERSION;
            data[4] = kick75_agent_get_usb_state();
            data[5] = KICK75_AGENT_FLAG_CAPS_ON_CAPS_KEY | KICK75_AGENT_FLAG_WIRELESS_STATE;
            data[6] = 0;
            data[7] = 0;
            return;
        }
        if (data[0] == id_custom_set_value) {
            kick75_agent_set_usb_state(data[3]);
            data[3] = kick75_agent_get_usb_state();
            return;
        }
        data[0] = id_unhandled;
        return;
    }

    if (length >= 4 && data[1] == id_custom_channel && data[2] == KICK75_VALUE_CAPS_LIGHT) {
        if (data[0] == id_custom_get_value) {
            if (length < 6) {
                data[0] = id_unhandled;
                return;
            }
            data[3] = KICK75_CAPS_LIGHT_PROTOCOL_VERSION;
            data[4] = kick75_agent_get_caps_brightness();
            data[5] = 0;
            return;
        }
        if (data[0] == id_custom_set_value) {
            kick75_agent_set_caps_brightness(data[3]);
            data[3] = kick75_agent_get_caps_brightness();
            return;
        }
        data[0] = id_unhandled;
        return;
    }

    if (length < 19 || data[1] != id_custom_channel || data[2] != KICK75_VALUE_STATUS_V2 || data[0] != id_custom_get_value) {
        data[0] = id_unhandled;
        return;
    }

    const bool status_valid = kick75_status_valid && kick75_status_valid_mode == dev_info.link_mode &&
                              timer_elapsed32(kick75_status_time) < KICK75_STATUS_TIMEOUT_MS;
    if (!status_valid) kick75_status_valid = false;

    uint8_t flags = 0;
    if (status_valid) flags |= (1 << 0);
    if (status_valid && (dev_info.rf_charge & 0x01)) flags |= (1 << 1);
    if (status_valid && dev_info.rf_charge == 0x03) flags |= (1 << 2);
    if (dev_info.link_mode == LINK_USB || (status_valid && dev_info.rf_state == RF_CONNECT)) flags |= (1 << 3);
    if (user_config.sleep_enable) flags |= (1 << 4);

#ifdef VIA_EEPROM_ALLOW_RESET
    flags |= (1 << 5);
#endif
    const uint32_t uptime = timer_read32();
    const uint16_t sequence = ++kick75_status_sequence;

    data[3] = KICK75_STATUS_VERSION;
    data[4] = flags;
    data[5] = status_valid ? kick75_battery : 0xFF;
    data[6] = status_valid ? dev_info.rf_charge : 0;
    data[7] = dev_info.link_mode;
    data[8] = dev_info.rf_state;
    data[9] = dev_info.sys_sw_state;
    data[10] = dev_info.rf_channel;
    data[11] = dev_info.ble_channel;
    data[12] = user_config.sleep_enable ? 1 : 0;
    data[13] = sequence & 0xFF;
    data[14] = sequence >> 8;
    data[15] = uptime & 0xFF;
    data[16] = (uptime >> 8) & 0xFF;
    data[17] = (uptime >> 16) & 0xFF;
    data[18] = (uptime >> 24) & 0xFF;
    /* QMK's raw_hid_receive() sends the response. Do not send it here. */
}
#endif
