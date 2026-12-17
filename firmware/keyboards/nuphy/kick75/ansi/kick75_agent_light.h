/*
 * Kick75 Control optional Caps Lock / Agent status light extension.
 * SPDX-License-Identifier: GPL-2.0-or-later
 */
#pragma once

#include <stdbool.h>
#include <stdint.h>

#define KICK75_AGENT_PROTOCOL_VERSION 1
#define KICK75_CAPS_LIGHT_PROTOCOL_VERSION 1

#define KICK75_AGENT_STATE_IDLE     0
#define KICK75_AGENT_STATE_WORKING  1
#define KICK75_AGENT_STATE_TOOL     2
#define KICK75_AGENT_STATE_OUTPUT   3
#define KICK75_AGENT_STATE_WAITING  4
#define KICK75_AGENT_STATE_COMPLETE 5
#define KICK75_AGENT_STATE_ERROR    6
#define KICK75_AGENT_STATE_MAX      KICK75_AGENT_STATE_ERROR

#define KICK75_AGENT_CAPS_LED_INDEX  44
#define KICK75_AGENT_SIDE_LED_INDEX  80
#define KICK75_AGENT_SIDE_LED_COUNT  5

/* Wireless host LED byte uses only the stock low 3 bits: bit1 is Caps Lock,
 * bits0/2 carry one of four symbols (0..3). A repeating 3-symbol cycle with
 * three distinct symbols encodes each Agent state; no high LED bits are used. */
#define KICK75_AGENT_WIRELESS_CAPS_BIT 0x02
#define KICK75_AGENT_WIRELESS_BIT0     0x01
#define KICK75_AGENT_WIRELESS_BIT2     0x04

void    kick75_agent_set_usb_state(uint8_t state);
uint8_t kick75_agent_get_usb_state(void);
uint8_t kick75_agent_get_state(void);
bool    kick75_agent_caps_lock_active(void);
void    kick75_agent_light_render(void);

uint8_t kick75_agent_get_caps_brightness(void);
void    kick75_agent_set_caps_brightness(uint8_t brightness);
