/* SPDX-License-Identifier: GPL-2.0-or-later */
#pragma once

#include <stdbool.h>
#include <stdint.h>

typedef enum {
    KICK75_RF_NONE,
    KICK75_RF_RELINK,
    KICK75_RF_RESET,
} kick75_rf_action_t;

void kick75_rf_receive(void);
void kick75_rf_restart_uart(void);
bool kick75_rf_key_held(void);
bool kick75_rf_active(void);
void kick75_rf_status_received(void);
void kick75_rf_sleeping(bool sleeping);
void kick75_rf_manual_link(void);
void kick75_rf_config_window(bool open);
kick75_rf_action_t kick75_rf_poll(void);
bool kick75_rf_take_resync(void);
bool kick75_uart_write(uint8_t *data, uint32_t length);
