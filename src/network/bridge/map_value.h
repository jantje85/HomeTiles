#pragma once

// A value with line breaks in the Bridge's text maps ("entity=value" lines,
// ha_bridge_config.cpp; user 2026-11-27: Home's "Next hours" tile,
// "11h -1°\n12h 0°\n13h 1°", showed only its first line after a boot). In a
// map a value's line breaks are kept as kLineBreak (U+001F, the unit
// separator no state uses) and become line breaks again where a map is read.

#include <stddef.h>

namespace map_value {

constexpr char kLineBreak = '\x1F';

// In place, for Arduino String and std::string alike.
template <class S>
void encode(S& value) {
  for (size_t i = 0; i < value.length(); ++i) {
    if (value[i] == '\n') value[i] = kLineBreak;
  }
}

template <class S>
void decode(S& value) {
  for (size_t i = 0; i < value.length(); ++i) {
    if (value[i] == kLineBreak) value[i] = '\n';
  }
}

}  // namespace map_value
