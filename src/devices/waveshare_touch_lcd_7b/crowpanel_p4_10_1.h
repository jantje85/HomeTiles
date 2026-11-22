#pragma once

// Elecrow CrowPanel Advanced 10.1" ESP32-P4 HMI display (DHE04310D), hardware
// V1.2, built on the Waveshare 7B driver (same EK79007 1024x600 panel and DSI
// timing). Source: Elecrow's "ESP32-P4 Display 10.1 inch V1.2 Product
// Hardware Driver Guide" (Eagle_SCH&PCB/1.2/readme.md in
// github.com/Elecrow-RD/CrowPanel-Advanced-10.1inch-ESP32-P4-HMI-AI-Display-1024x600-IPS-Touch-Screen)
// and the effective sdkconfig of its V1.2 Lesson17 Wi-Fi example.
//
//   Touch GT911    I2C0 SDA 45, SCL 46, RST 40, INT 42 (held low during the
//                  reset in vendor/gt911.cpp: address 0x5D; then polled)
//   LCD reset      GPIO41, pulled up (R69) to VDDPST_5 = LDO VO4; Elecrow's
//                  EK79007 BSP never drives it
//   LDO VO4        3.3 V before panel init (init_mipi_phy_power), or the
//                  panel stays in reset: backlight on, no picture
//   Backlight      GPIO31 PWM/EN, active high (MT9201); the GPIO29 gate
//                  MOSFET Q11 is not fitted, the boost is fed via R184
//   Orientation    native: no touch mirroring, default rotation 0
//   microSD        SDMMC slot 0, 1-bit only (CLK 43, CMD 44, D0 39);
//                  GPIO40-42 are touch/LCD signals, not SD data
//   ESP32-C6       SDIO 4-bit CLK 18, CMD 19, D0 17, D1 16, D2 15, D3 14,
//                  C6 EN on GPIO32
//   Flash / PSRAM  16 MB / 32 MB

#include "src/devices/device_select.h"

#if defined(DEVICE_ELECROW_CROWPANEL_P4_10_1)
namespace CrowPanelP4Pins {
inline constexpr int kHostedClk = 18;
inline constexpr int kHostedCmd = 19;
inline constexpr int kHostedD0 = 17;
inline constexpr int kHostedD1 = 16;
inline constexpr int kHostedD2 = 15;
inline constexpr int kHostedD3 = 14;
inline constexpr int kHostedReset = 32;
}  // namespace CrowPanelP4Pins
#endif
