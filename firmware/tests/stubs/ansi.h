/* SPDX-License-Identifier: GPL-2.0-or-later */
#pragma once
#include <stdbool.h>
#include <stdint.h>
#define MATRIX_ROWS 6
uint32_t matrix_get_row(uint8_t row);
#define FUNC_VALID_LEN 32
#define UART_HEAD 0x5a
#define UART_MAX_LEN 64
#define CMD_RF_STS_SYSC 0xc9
#define CMD_RPT_BYTE_KB 0xe1
#define CMD_RPT_BIT_KB 0xe2
#define CMD_READ_DATA 0x81
#define RF_PAIRING 1
#define RF_LINKING 2
#define RF_CONNECT 3
#define RF_DISCONNECT 4
#define RF_SLEEP 5
#define RF_SNIF 6
#define LINK_RF_24 0
#define LINK_USB 4
#define RX_Done 2
typedef struct { uint8_t RXDBuf[UART_MAX_LEN], RXDLen, RXDState; } USART_MGR_STRUCT;
typedef struct { uint8_t link_mode, rf_state; } DEV_INFO_STRUCT;
