#pragma once

#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

// A Sensor tile's "Tap opens" choice (user 2026-11-24): what the tile's popup
// gesture opens. Kept in Tile::key_macro, which a Sensor tile never used, so
// PackedTileV7 and every sidecar stay as they are; the Sensor request handler
// writes it on every save (types/sensor/web_handler.cpp) and a type change
// away from Sensor clears it (web_admin_tiles.cpp). The Web Admin field and
// the import/export value are "tap_target".
//
//   ""            the tile's own popup (default, also for anything invalid)
//   "tile:<id>"   another tile's popup, by its stable ID (Tile::view_id)
//   "full:<id>"   a Camera tile's full screen
//   "hours:<id>"  a Weather tile's popup on today's hours
//
// The same IDs as the View select's catalog (ui/navigation/view_navigation.cpp);
// a target that no longer exists opens the tile's own popup. No Arduino/LVGL
// dependency: host tests compile it unchanged.
namespace tile_tap_target {

enum class Kind : uint8_t { None, Popup, FullScreen, Hours };

struct Target {
  Kind kind = Kind::None;
  uint16_t view_id = 0;
};

// The longest canonical text, "hours:65535", with its terminator.
inline constexpr size_t kMaxBytes = 12;

inline const char* prefix_of(Kind kind) {
  switch (kind) {
    case Kind::Popup: return "tile:";
    case Kind::FullScreen: return "full:";
    case Kind::Hours: return "hours:";
    default: return nullptr;
  }
}

// "<prefix><id>" with 1-5 digits and an ID of 1..65535, nothing else.
inline Target parse(const char* text) {
  Target out;
  if (!text) return out;
  static const Kind kKinds[] = {Kind::Popup, Kind::FullScreen, Kind::Hours};
  for (Kind kind : kKinds) {
    const char* prefix = prefix_of(kind);
    const size_t length = strlen(prefix);
    if (strncmp(text, prefix, length) != 0) continue;
    const char* digits = text + length;
    uint32_t id = 0;
    size_t count = 0;
    for (const char* p = digits; *p; ++p) {
      if (*p < '0' || *p > '9' || ++count > 5) return Target{};
      id = id * 10 + static_cast<uint32_t>(*p - '0');
    }
    if (!count || id == 0 || id > 0xFFFF) return Target{};
    out.kind = kind;
    out.view_id = static_cast<uint16_t>(id);
    return out;
  }
  return out;
}

// The canonical text of a target, "" for none; returns its length.
inline size_t format(const Target& target, char* out, size_t out_size) {
  if (!out || out_size == 0) return 0;
  out[0] = '\0';
  const char* prefix = prefix_of(target.kind);
  if (!prefix || !target.view_id) return 0;
  const int written = snprintf(out, out_size, "%s%u", prefix, static_cast<unsigned>(target.view_id));
  if (written <= 0 || static_cast<size_t>(written) >= out_size) {
    out[0] = '\0';
    return 0;
  }
  return static_cast<size_t>(written);
}

// Any input (Web Admin, import) to its canonical text, "" for the own popup.
inline size_t normalize(const char* text, char* out, size_t out_size) {
  return format(parse(text), out, out_size);
}

}  // namespace tile_tap_target
