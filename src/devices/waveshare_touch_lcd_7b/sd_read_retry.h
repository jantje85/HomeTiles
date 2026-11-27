#pragma once

// CrowPanel P4 microSD: a card can take longer than ESP-IDF's fixed 100 ms
// read timeout (sdmmc_host_set_data_timeout) to start a read shortly after a
// write. The read then fails with ESP_ERR_TIMEOUT and the card stays in its
// data state, refusing other commands, until it is done (2026-11-27: a
// Philips 8 GB card failed 3 of 60 write-then-read rounds with no C6 traffic,
// reads after writes took up to 99 ms, and the card then answered 0x400b00:
// illegal command, data state). read() waits for the card to be back in its
// transfer state, stopping a read it is still in, and tries once more.

#include <cstdint>
#if __has_include(<esp_err.h>)
#include <esp_err.h>
#endif

namespace sd_read_retry {

// R1 card status: current state in bits 12:9, READY_FOR_DATA in bit 8.
constexpr uint32_t kStateTran = 4;
constexpr uint32_t kStateData = 5;
constexpr uint32_t kStateRcv = 6;
constexpr uint32_t kReadyForData = 1u << 8;
// Status polls while waiting; a stop (CMD12) at most this often.
constexpr uint32_t kPollMs = 10;
constexpr uint32_t kStopEveryMs = 100;

inline uint32_t state(uint32_t r1) { return (r1 >> 9) & 0xF; }

// A slow card (no data within the timeout) or a corrupted block; anything
// else (bad argument, no card, ...) is not helped by asking again.
inline bool retryable(esp_err_t err) {
  return err == ESP_ERR_TIMEOUT || err == ESP_ERR_INVALID_CRC;
}

// Card operations: esp_err_t read(), esp_err_t status(uint32_t& r1),
// esp_err_t stop(), void delay_ms(uint32_t), uint32_t now_ms().
// Waits up to wait_ms for the card to be in its transfer state and ready for
// data; a card still sending (or receiving) is stopped.
template <class Card>
bool wait_ready(Card& card, uint32_t wait_ms) {
  const uint32_t start = card.now_ms();
  bool stopped = false;
  uint32_t last_stop = start;
  while (true) {
    uint32_t r1 = 0;
    if (card.status(r1) == ESP_OK) {
      const uint32_t st = state(r1);
      if (st == kStateTran && (r1 & kReadyForData)) return true;
      if ((st == kStateData || st == kStateRcv) &&
          (!stopped || card.now_ms() - last_stop >= kStopEveryMs)) {
        card.stop();
        stopped = true;
        last_stop = card.now_ms();
      }
    }
    if (card.now_ms() - start >= wait_ms) return false;
    card.delay_ms(kPollMs);
  }
}

// One read; after a slow or corrupted one, waits for the card and reads once
// more. `retried` tells whether the second read was needed.
template <class Card>
esp_err_t read(Card& card, uint32_t wait_ms, bool& retried) {
  retried = false;
  const esp_err_t err = card.read();
  if (err == ESP_OK || !retryable(err)) return err;
  retried = true;
  if (!wait_ready(card, wait_ms)) return err;
  return card.read();
}

}  // namespace sd_read_retry
