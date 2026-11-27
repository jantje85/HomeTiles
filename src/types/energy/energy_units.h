#pragma once

// Energy sources in MWh or Wh shown in kWh (user 2026-11-27: the Sigen
// plant's PV generation is a MWh counter, so an Energy tile on it showed
// "0.0001" and its bars stayed flat). parse_energy_response multiplies the
// answer's totals and values by this factor and names the unit kWh, so the
// tile, its bars and the Energy popup agree.

#include <string.h>

namespace energy_units {

// The factor from `unit` to kWh; 1 for kWh and every other unit (costs,
// "mWh" which is milli, not mega).
inline float kwh_factor(const char* unit) {
  if (!unit) return 1.0f;
  if (strcmp(unit, "MWh") == 0) return 1000.0f;
  if (strcmp(unit, "GWh") == 0) return 1000000.0f;
  if (strcmp(unit, "Wh") == 0) return 0.001f;
  return 1.0f;
}

}  // namespace energy_units
