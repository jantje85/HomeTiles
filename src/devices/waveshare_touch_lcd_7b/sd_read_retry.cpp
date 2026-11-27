// CrowPanel P4: microSD reads that time out right after a write wait for the
// card and are tried once more (sd_read_retry.h). The profile links this with
// -Wl,--wrap=sdmmc_read_sectors (tools/device-profiles.json), so FATFS's reads
// (diskio_sdmmc) come here. It only sends card commands through the normal
// host transaction path; it never mounts, unmounts or resets the SDMMC host
// that the C6 Wi-Fi link shares on slot 1 (issue #55).

#include "src/devices/device_select.h"

#if defined(DEVICE_ELECROW_CROWPANEL_P4_10_1)

#include <Arduino.h>
#include <esp_err.h>
#include <esp_timer.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include <sd_protocol_defs.h>
#include <sdmmc_cmd.h>

#include "src/devices/waveshare_touch_lcd_7b/sd_read_retry.h"

extern "C" {
esp_err_t __real_sdmmc_read_sectors(sdmmc_card_t* card, void* dst, size_t start_sector, size_t sector_count);
// ESP-IDF's own command helpers (components/sdmmc/sdmmc_cmd.c); not in a
// public header, but global and used the same way by sdmmc_read_sectors.
esp_err_t sdmmc_send_cmd(sdmmc_card_t* card, sdmmc_command_t* cmd);
esp_err_t sdmmc_send_cmd_send_status(sdmmc_card_t* card, uint32_t* out_status);
}

namespace {

// Long enough for the slowest recovery seen (about 160 ms), short enough that
// a card that does not come back fails the request rather than stalling it.
constexpr uint32_t kWaitMs = 1000;

struct Card {
  sdmmc_card_t* card;
  void* dst;
  size_t start;
  size_t count;

  esp_err_t read() { return __real_sdmmc_read_sectors(card, dst, start, count); }
  esp_err_t status(uint32_t& r1) { return sdmmc_send_cmd_send_status(card, &r1); }
  esp_err_t stop() {
    sdmmc_command_t cmd = {};
    cmd.opcode = MMC_STOP_TRANSMISSION;
    cmd.flags = SCF_RSP_R1B;
    return sdmmc_send_cmd(card, &cmd);
  }
  void delay_ms(uint32_t ms) { vTaskDelay(pdMS_TO_TICKS(ms) ? pdMS_TO_TICKS(ms) : 1); }
  uint32_t now_ms() const { return static_cast<uint32_t>(esp_timer_get_time() / 1000); }
};

}  // namespace

extern "C" esp_err_t __wrap_sdmmc_read_sectors(sdmmc_card_t* card, void* dst, size_t start_sector,
                                               size_t sector_count) {
  Card ops{card, dst, start_sector, sector_count};
  bool retried = false;
  const int64_t t0 = esp_timer_get_time();
  const esp_err_t err = sd_read_retry::read(ops, kWaitMs, retried);
  if (retried) {
    Serial.printf("[SD] Read of sector %u (+%u) %s after a retry (%u ms)\n",
                  static_cast<unsigned>(start_sector), static_cast<unsigned>(sector_count),
                  err == ESP_OK ? "succeeded" : "failed",
                  static_cast<unsigned>((esp_timer_get_time() - t0) / 1000));
  }
  return err;
}

#endif  // DEVICE_ELECROW_CROWPANEL_P4_10_1
