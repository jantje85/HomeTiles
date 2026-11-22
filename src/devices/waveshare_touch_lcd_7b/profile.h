#pragma once

#include <stdint.h>

#include "src/devices/device_select.h"
#include "src/devices/device_types.h"
#include "src/devices/waveshare_touch_lcd_7b/hardware_io_profile.h"

namespace DeviceWaveshareTouchLCD7BProfile {

#if defined(DEVICE_ELECROW_CROWPANEL_P4_10_1)
inline constexpr uint32_t kFlashSizeBytes = 16U * 1024U * 1024U;
#else
inline constexpr uint32_t kFlashSizeBytes = 32U * 1024U * 1024U;
#endif
inline constexpr uint32_t kPsramSizeBytes = 32U * 1024U * 1024U;

// OV5647 on the CSI connector (7B-C kit), HOMETILES_LOCAL_CAMERA in device_select.h;
// off until the user enables it in the Web Admin.
#if defined(HOMETILES_LOCAL_CAMERA)
inline constexpr bool kBuiltinCamera = true;
#else
inline constexpr bool kBuiltinCamera = false;
#endif

inline constexpr Device::Profile kProfile{
#if defined(DEVICE_ELECROW_CROWPANEL_P4_10_1)
    "elecrow_crowpanel_p4_10_1",
    "Elecrow CrowPanel P4 10.1",
#else
    "waveshare_touch_lcd_7b",
    "Waveshare Touch LCD 7B / 7B-C",
#endif
    1024,
    600,
    6,
    4,
    16,
    4,
    156,
    136,
    5,
    1,
#if defined(DEVICE_ELECROW_CROWPANEL_P4_10_1)
    // CrowPanel: the panel's native orientation is upright (Elecrow's BSP
    // uses no rotation); flipping turns picture and touch by 180 degrees.
    Device::RotationStepMode::FlipOnly,
    0,
    2,
#else
    Device::RotationStepMode::FlipOnly,
    2,
    0,
#endif
    Device::Capabilities{false, false, false, false, true, false, kBuiltinCamera},
    kHardwareIoProfile,
};

}  // namespace DeviceWaveshareTouchLCD7BProfile
