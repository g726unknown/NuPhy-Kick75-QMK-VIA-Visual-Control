/* SPDX-License-Identifier: GPL-2.0-or-later */
#pragma once
#include <stdint.h>
typedef uint32_t fast_timer_t;
fast_timer_t timer_read_fast(void);
#define TIMER_DIFF_FAST(now, then) ((fast_timer_t)((now) - (then)))
uint32_t timer_read32(void);
uint32_t timer_elapsed32(uint32_t);
