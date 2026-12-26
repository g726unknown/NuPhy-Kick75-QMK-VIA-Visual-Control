/*
 * Kick75 Control optional Caps Lock / Agent status light extension.
 * SPDX-License-Identifier: GPL-2.0-or-later
 *
 * - Moves the Caps Lock indicator from the 5 side LEDs to the Caps key LED.
 * - Renders Agent task states on the 5 side LEDs in USB (VIA custom channel)
 *   and wireless (host LED byte) modes.
 * - Idle leaves the stock side-light / battery / RF indicators untouched.
 */
#include "ansi.h"
#include "kick75_agent_light.h"
#include "timer.h"

extern DEV_INFO_STRUCT dev_info;
extern user_config_t user_config;
extern void eeconfig_update_user_datablock(const void *data);

#define KICK75_AGENT_USB_TIMEOUT_MS       5000
#define KICK75_AGENT_WIRELESS_TIMEOUT_MS  1200
#define KICK75_AGENT_RENDER_INTERVAL_MS   10

static volatile uint8_t  usb_agent_state = KICK75_AGENT_STATE_IDLE;
static volatile uint32_t usb_agent_time  = 0;

static uint8_t  known_link_mode       = 0xFF;
static uint8_t  last_wireless_symbol  = 0;
static uint8_t  wireless_history[3]   = {0, 0, 0};
static uint8_t  wireless_history_len  = 0;
static uint8_t  wireless_candidate    = 0xFF;
static uint8_t  wireless_candidate_n  = 0;
static uint8_t  last_wireless_state   = KICK75_AGENT_STATE_IDLE;
static uint32_t last_wireless_contact = 0;

static uint32_t last_calc_time         = 0;
static uint8_t  cached_state           = 0xFF;
static uint8_t  cached_r               = 0;
static uint8_t  cached_g               = 0;
static uint8_t  cached_b               = 0;

static const uint8_t breathe_curve[32] = {
    24,  25,  27,  30,  34,  39,  45,  52,
    60,  69,  79,  90,  102, 115, 129, 143,
    157, 171, 185, 198, 210, 221, 231, 239,
    246, 250, 253, 255, 255, 253, 250, 246,
};

static uint8_t scale_channel(uint8_t channel, uint8_t level) {
    return (uint8_t)(((uint16_t)channel * level + 255) >> 8);
}

static uint8_t breathe_level(uint32_t now_ms, uint8_t shift) {
    uint8_t phase = (uint8_t)((now_ms >> shift) & 0x3F);
    uint8_t index = phase < 32 ? phase : (uint8_t)(63 - phase);
    return breathe_curve[index];
}

static uint8_t wireless_symbol_from_led(uint8_t led_byte) {
    uint8_t symbol = 0;
    if (led_byte & KICK75_AGENT_WIRELESS_BIT0) symbol |= 0x01;
    if (led_byte & KICK75_AGENT_WIRELESS_BIT2) symbol |= 0x02;
    return symbol;
}

/**
 * Map three consecutive distinct symbols to a state by taking the canonical
 * rotation (smallest symbol first). Returns 0xFF for invalid/unknown triples.
 */
static uint8_t classify_wireless_triplet(uint8_t a, uint8_t b, uint8_t c) {
    if (a == b || b == c || a == c) return 0xFF;

    uint8_t x = a;
    uint8_t y = b;
    uint8_t z = c;
    if (b < a && b < c) {
        x = b;
        y = c;
        z = a;
    } else if (c < a && c < b) {
        x = c;
        y = a;
        z = b;
    }

    if (x == 0) {
        if (y == 1 && z == 2) return KICK75_AGENT_STATE_IDLE;
        if (y == 1 && z == 3) return KICK75_AGENT_STATE_WORKING;
        if (y == 2 && z == 1) return KICK75_AGENT_STATE_TOOL;
        if (y == 2 && z == 3) return KICK75_AGENT_STATE_OUTPUT;
        if (y == 3 && z == 1) return KICK75_AGENT_STATE_WAITING;
        if (y == 3 && z == 2) return KICK75_AGENT_STATE_COMPLETE;
    } else if (x == 1) {
        if (y == 2 && z == 3) return KICK75_AGENT_STATE_ERROR;
    }
    return 0xFF;
}

static void track_link_mode(void) {
    if (dev_info.link_mode == known_link_mode) return;
    known_link_mode = dev_info.link_mode;

    if (known_link_mode != LINK_USB) {
        usb_agent_state = KICK75_AGENT_STATE_IDLE;
        usb_agent_time  = timer_read32();
    }

    /* Require fresh symbol changes after any link-mode change so stale RF LED
     * bytes from the previous channel are never decoded as a state. */
    last_wireless_symbol  = wireless_symbol_from_led(dev_info.rf_led);
    wireless_history_len  = 0;
    wireless_candidate    = 0xFF;
    wireless_candidate_n  = 0;
    last_wireless_state   = KICK75_AGENT_STATE_IDLE;
    last_wireless_contact = 0;
}

void kick75_agent_set_usb_state(uint8_t state) {
    if (dev_info.link_mode != LINK_USB) return;
    if (state > KICK75_AGENT_STATE_MAX) state = KICK75_AGENT_STATE_IDLE;
    usb_agent_state = state;
    usb_agent_time  = timer_read32();
}

uint8_t kick75_agent_get_usb_state(void) {
    if (dev_info.link_mode != LINK_USB) return KICK75_AGENT_STATE_IDLE;
    if (timer_elapsed32(usb_agent_time) > KICK75_AGENT_USB_TIMEOUT_MS) {
        return KICK75_AGENT_STATE_IDLE;
    }
    uint8_t state = usb_agent_state;
    return state <= KICK75_AGENT_STATE_MAX ? state : KICK75_AGENT_STATE_IDLE;
}

uint8_t kick75_agent_get_state(void) {
    track_link_mode();

    if (dev_info.link_mode == LINK_USB) {
        return kick75_agent_get_usb_state();
    }

    // Give the stock pairing/reconnection indicators priority and do not
    // complete a symbol sequence across a wireless outage.
    if (dev_info.rf_state != RF_CONNECT) {
        last_wireless_symbol = wireless_symbol_from_led(dev_info.rf_led);
        last_wireless_state = KICK75_AGENT_STATE_IDLE;
        wireless_history_len = wireless_candidate_n = 0;
        wireless_candidate = 0xFF;
        return KICK75_AGENT_STATE_IDLE;
    }

    uint8_t symbol = wireless_symbol_from_led(dev_info.rf_led);
    if (symbol != last_wireless_symbol) {
        last_wireless_symbol  = symbol;
        last_wireless_contact = timer_read32();

        wireless_history[0] = wireless_history[1];
        wireless_history[1] = wireless_history[2];
        wireless_history[2] = symbol;
        if (wireless_history_len < 3) wireless_history_len++;

        if (wireless_history_len == 3) {
            uint8_t decoded = classify_wireless_triplet(
                wireless_history[0], wireless_history[1], wireless_history[2]);
            if (decoded <= KICK75_AGENT_STATE_MAX) {
                if (decoded == wireless_candidate) {
                    if (wireless_candidate_n < 3) wireless_candidate_n++;
                    if (wireless_candidate_n >= 3) last_wireless_state = decoded;
                } else {
                    wireless_candidate   = decoded;
                    wireless_candidate_n = 1;
                }
            } else {
                wireless_candidate   = 0xFF;
                wireless_candidate_n = 0;
            }
        }
    }

    if (timer_elapsed32(last_wireless_contact) > KICK75_AGENT_WIRELESS_TIMEOUT_MS) {
        last_wireless_state  = KICK75_AGENT_STATE_IDLE;
        wireless_history_len = 0;
        wireless_candidate   = 0xFF;
        wireless_candidate_n = 0;
        return KICK75_AGENT_STATE_IDLE;
    }

    return last_wireless_state <= KICK75_AGENT_STATE_MAX ? last_wireless_state : KICK75_AGENT_STATE_IDLE;
}

bool kick75_agent_caps_lock_active(void) {
    if (dev_info.link_mode == LINK_USB) {
        return host_keyboard_led_state().caps_lock;
    }
    return (dev_info.rf_led & KICK75_AGENT_WIRELESS_CAPS_BIT) != 0;
}

uint8_t kick75_agent_get_caps_brightness(void) {
    uint8_t brightness = user_config.retain2;
    return brightness == 0 ? 255 : brightness;
}

void kick75_agent_set_caps_brightness(uint8_t brightness) {
    if (brightness == 0) brightness = 1;
    user_config.retain2 = brightness;
    eeconfig_update_user_datablock(&user_config);
}

void kick75_agent_light_render(void) {
    uint8_t state = kick75_agent_get_state();
    if (state == KICK75_AGENT_STATE_IDLE || state > KICK75_AGENT_STATE_MAX) {
        cached_state = 0xFF;
        return;
    }

    uint32_t now = timer_read32();
    if (state != cached_state ||
        timer_elapsed32(last_calc_time) >= KICK75_AGENT_RENDER_INTERVAL_MS) {
        last_calc_time = now;

        uint8_t r     = 0;
        uint8_t g     = 0;
        uint8_t b     = 0;
        uint8_t level = 255;

        switch (state) {
            case KICK75_AGENT_STATE_WORKING:
                r     = 255;
                level = breathe_level(now, 5);
                break;
            case KICK75_AGENT_STATE_TOOL:
                r = 255;
                break;
            case KICK75_AGENT_STATE_OUTPUT:
                r     = 255;
                g     = 160;
                level = breathe_level(now, 5);
                break;
            case KICK75_AGENT_STATE_WAITING:
                g     = 96;
                b     = 255;
                level = breathe_level(now, 3);
                break;
            case KICK75_AGENT_STATE_COMPLETE:
                g = 255;
                b = 64;
                break;
            case KICK75_AGENT_STATE_ERROR:
                r     = 255;
                level = ((now / 200) & 1) == 0 ? 255 : 0;
                break;
            default:
                cached_state = 0xFF;
                return;
        }

        cached_r     = scale_channel(r, level);
        cached_g     = scale_channel(g, level);
        cached_b     = scale_channel(b, level);
        cached_state = state;
    }

    /* Write cached colors on every housekeeping pass so stock side-light /
     * battery / RF writes earlier in the same pass can never alternate with
     * the Agent color and cause visible flicker. */
    for (uint8_t i = 0; i < KICK75_AGENT_SIDE_LED_COUNT; i++) {
        rgb_matrix_set_color(KICK75_AGENT_SIDE_LED_INDEX + i, cached_r, cached_g, cached_b);
    }
}

/**
 * QMK advanced RGB Matrix indicator hook: paint the Caps key LED cyan when
 * Caps Lock is active using the per-indicator brightness setting. Stock
 * firmware painted all 5 side LEDs in side.c.
 */
bool rgb_matrix_indicators_advanced_kb(uint8_t led_min, uint8_t led_max) {
    if (kick75_agent_caps_lock_active()) {
        uint8_t brightness = kick75_agent_get_caps_brightness();
        rgb_matrix_set_color(KICK75_AGENT_CAPS_LED_INDEX, 0x00, brightness, brightness);
    }
    return rgb_matrix_indicators_advanced_user(led_min, led_max);
}
