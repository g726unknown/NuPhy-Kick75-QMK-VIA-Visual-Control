/* SPDX-License-Identifier: GPL-2.0-or-later */
#pragma once
#include <stdint.h>
typedef int32_t msg_t;
extern int SD1;
typedef struct { uint32_t speed, cr1; } SerialConfig;
#define USART_CR1_M0 (1U << 12)
#define USART_CR1_PCE (1U << 10)
void sdStop(int *driver);
void sdStart(int *driver, const SerialConfig *config);
#define TIME_IMMEDIATE 0
#define TIME_MS2I(n) (n)
msg_t sdGetTimeout(int *, uint32_t);
uint32_t sdWriteTimeout(int *, uint8_t *, uint32_t, uint32_t);
