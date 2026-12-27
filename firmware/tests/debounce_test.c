/* SPDX-License-Identifier: GPL-2.0-or-later */
#include <assert.h>
#include <stdio.h>
#include "debounce.h"
#include "timer.h"

static fast_timer_t now;
static matrix_row_t raw[MATRIX_ROWS], cooked[MATRIX_ROWS];

fast_timer_t timer_read_fast(void) {
    return now;
}

static void scan(unsigned ms, matrix_row_t input, matrix_row_t expected) {
    now = ms;
    bool changed = raw[0] != input;
    bool report = cooked[0] != expected;
    raw[0] = input;
    assert(debounce(raw, cooked, MATRIX_ROWS, changed) == report);
    assert(cooked[0] == expected);
}

int main(void) {
    const matrix_row_t a = 1, b = 2;
    debounce_init(MATRIX_ROWS);
    scan(0, a, a);                // Immediate press.
    scan(1, 0, a);                // Contact bounces open.
    scan(2, a | b, a | b);        // Another key in the same row still works.
    scan(4, b, a | b);
    scan(5, b, b);                // Pending release, no new raw transition.
    scan(6, a | b, b);            // Release chatter.
    scan(7, a, 0);                // B's independent 5 ms window expires.
    scan(8, 0, 0);
    scan(9, a, 0);
    scan(10, a, a);               // Next press is not lost.
    scan(11, 0, a);               // A very short tap must eventually release.
    scan(15, 0, 0);
    debounce_free();
    puts("5 ms per-key debounce tests passed");
    return 0;
}
