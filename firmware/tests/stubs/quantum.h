/* SPDX-License-Identifier: GPL-2.0-or-later */
#pragma once
#include <stdbool.h>
#include <stdint.h>
#include <string.h>
#include "hal.h"
#include "timer.h"

#define QK_KB_0 0
#define MATRIX_ROWS 6
#define NKRO_REPORT_BITS 30
#define VIA_ENABLE
enum { id_custom_channel = 0, id_custom_set_value = 7, id_custom_get_value = 8, id_unhandled = 255 };
typedef struct { uint8_t mods, reserved, keys[6]; } report_keyboard_t;
typedef struct { uint8_t mods, bits[NKRO_REPORT_BITS]; } report_nkro_t;
typedef struct { uint8_t buttons, axes[4]; } report_mouse_t;
enum { REPORT_ID_SYSTEM = 3, REPORT_ID_CONSUMER = 4 };
typedef struct { uint8_t report_id; uint16_t usage; } report_extra_t;
typedef struct { bool caps_lock; } led_t;
typedef struct {
    uint8_t (*keyboard_leds)(void);
    void (*send_keyboard)(report_keyboard_t *);
    void (*send_nkro)(report_nkro_t *);
    void (*send_mouse)(report_mouse_t *);
    void (*send_extra)(report_extra_t *);
} host_driver_t;
extern report_nkro_t *nkro_report;
extern uint8_t keyboard_protocol;
uint32_t matrix_get_row(uint8_t row);
host_driver_t *host_get_driver(void);
void host_set_driver(host_driver_t *driver);
led_t host_keyboard_led_state(void);
void rgb_matrix_set_color(uint8_t index, uint8_t r, uint8_t g, uint8_t b);
bool rgb_matrix_indicators_advanced_user(uint8_t min, uint8_t max);

enum { NRF_RESET_PIN, NRF_WAKEUP_PIN, DC_BOOST_PIN, RGB_DRIVER_SDB1, RGB_DRIVER_SDB2 };
void writePinLow(int pin);
void writePinHigh(int pin);
#define wait_ms(ms) ((void)(ms))
#define wait_us(us) ((void)(us))
#define USB_SUSPENDED 1
#define usb_lld_wakeup_host(driver) ((void)(driver))
#define usbWakeupHost(driver) ((void)(driver))
#define restart_usb_driver(driver) ((void)(driver))
static struct { int status, state; } USB_DRIVER __attribute__((unused));
static struct { int CR1, OSPEEDR, PUPDR; } registers __attribute__((unused));
#define USART1 (&registers)
#define GPIOB (&registers)
enum { USART_CR1_UE = 1, GPIO_OSPEEDER_OSPEEDR6, GPIO_OSPEEDER_OSPEEDR7, GPIO_PUPDR_PUPDR6_0, GPIO_PUPDR_PUPDR7_0 };
