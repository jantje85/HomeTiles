#pragma once

#include "src/devices/device_select.h"
#include "src/devices/device_types.h"
#include "src/devices/elecrow_crowpanel_10_1/hardware_io_profile.h"

namespace DeviceElecrowCrowPanel10Profile {

inline constexpr uint32_t kFlashSizeBytes = 16U * 1024U * 1024U;
inline constexpr uint32_t kPsramSizeBytes = 32U * 1024U * 1024U;

// SC2336 on the CSI connector ("With 2MP Camera" variant),
// HOMETILES_LOCAL_CAMERA in device_select.h; off until the user enables it.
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
    "elecrow_crowpanel_10_1",
    "Elecrow CrowPanel Advanced 10.1",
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
    Device::RotationStepMode::FlipOnly,
#if defined(DEVICE_ELECROW_CROWPANEL_P4_10_1)
    // The panel's native orientation is upright on the wall (Elecrow's BSP
    // uses no rotation); flipping turns picture and touch by 180 degrees.
    0,
    2,
#else
    2,
    0,
#endif
    Device::Capabilities{false, false, false, false, true, false, kBuiltinCamera},
    kHardwareIoProfile,
};

}  // namespace DeviceElecrowCrowPanel10Profile
