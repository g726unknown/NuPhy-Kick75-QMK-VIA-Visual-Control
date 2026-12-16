/*
 * Kick75 Control optional read-only status extension.
 * SPDX-License-Identifier: GPL-2.0-or-later
 *
 * Uses VIA's keyboard-level custom channel 0. QMK's stock RGB Matrix
 * channel 3 remains entirely owned by quantum/via.c.
 */
#include "ansi.h"
#include "timer.h"

#ifdef VIA_ENABLE
#include "via.h"
#endif

#define KICK75_VALUE_STATUS_V2 0x15
#define KICK75_STATUS_VERSION 2

extern DEV_INFO_STRUCT dev_info;
extern user_config_t user_config;

/* Written from the RF/main context, read from the VIA command handler. */
static volatile bool kick75_status_valid = false;

/* Called only after rf.c accepts a matching RF status packet. */
void kick75_rf_status_mark_valid(void) {
    kick75_status_valid = true;
}

#ifdef VIA_ENABLE
static uint16_t kick75_status_sequence = 0;

void via_custom_value_command_kb(uint8_t *data, uint8_t length) {
    if (length < 19 || data[1] != id_custom_channel || data[2] != KICK75_VALUE_STATUS_V2 || data[0] != id_custom_get_value) {
        data[0] = id_unhandled;
        return;
    }

    // Invalidate the cached reading when the selected link mode changes; wait
    // for the next valid RF status packet before reporting battery again.
    static uint8_t last_link_mode = 0xFF;
    if (last_link_mode != dev_info.link_mode) {
        last_link_mode = dev_info.link_mode;
        kick75_status_valid = false;
    }

    uint8_t flags = 0;
    if (kick75_status_valid) flags |= (1 << 0);
    if (dev_info.rf_charge & 0x01) flags |= (1 << 1);
    if (dev_info.rf_charge == 0x03) flags |= (1 << 2);
    if (dev_info.link_mode == LINK_USB || dev_info.rf_state == RF_CONNECT) flags |= (1 << 3);
    if (user_config.sleep_enable) flags |= (1 << 4);

    const uint32_t uptime = timer_read32();
    const uint16_t sequence = ++kick75_status_sequence;

    data[3] = KICK75_STATUS_VERSION;
    data[4] = flags;
    data[5] = kick75_status_valid ? dev_info.rf_baterry : 0xFF;
    data[6] = dev_info.rf_charge;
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
