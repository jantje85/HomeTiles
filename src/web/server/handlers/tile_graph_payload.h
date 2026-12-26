#pragma once

// A Sensor graph's kept day (tile_graph_days.h, the Bridge's history answer)
// as the Web Admin preview's JSON: only its age, where it starts, its bucket
// length and its values, every number written anew. An answer without a start
// ends when it came, so the page needs the age to place it like the panel. The answer itself is never
// passed on, so one odd value ("unavailable", NaN) cannot make the whole
// response unreadable. Header-only for the host test
// (tools/tests/web/test-tile-graph-preview.mjs).

#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#include "src/core/json_scan.h"
#include "src/types/sensor/graph_today.h"

namespace tile_graph_payload {

// Appends the day to `out` (String or std::string); false, with `out` as it
// was, for an answer without values. The values are read like the tile reads
// them (tile_renderer.cpp fill_tile_graphs).
template <typename Out>
inline bool append_day(Out& out, const char* payload, uint32_t age_s) {
  const char* at = payload ? strstr(payload, "\"values\"") : nullptr;
  at = at ? strchr(at, '[') : nullptr;
  const char* end = at ? strchr(at, ']') : nullptr;
  if (!end) return false;
  for (++at; at < end && (*at == ' ' || *at == ','); ++at) {
  }
  if (at >= end) return false;

  const int length = static_cast<int>(strlen(payload));
  char text[48];
  snprintf(text, sizeof(text), "{\"age\":%lu,", static_cast<unsigned long>(age_s));
  out += text;
  int64_t start = 0;
  if (graph_today::int_field(payload, length, "range_start", start) && start > 0) {
    snprintf(text, sizeof(text), "\"range_start\":%lld,", static_cast<long long>(start));
    out += text;
  }
  float minutes = 0.0f;
  if (hometiles_json::numberAt(payload, hometiles_json::valueOffset(payload, length, "period_minutes"), &minutes) &&
      isfinite(minutes) && minutes > 0.0f) {
    snprintf(text, sizeof(text), "\"period_minutes\":%g,", static_cast<double>(minutes));
    out += text;
  }
  out += "\"values\":[";
  bool first = true;
  while (at < end) {
    if (*at == ' ' || *at == ',') {
      ++at;
      continue;
    }
    float value = NAN;
    if (*at == '"') {
      for (++at; at < end && *at != '"'; ++at) {
      }
      if (at < end) ++at;
    } else {
      char* stop = nullptr;
      if (strncmp(at, "null", 4) != 0) value = hometiles_json::listNumber(at, &stop);
      if (stop && stop != at) {
        at = stop;
      } else {
        while (at < end && *at != ',') ++at;
      }
    }
    if (isfinite(value)) {
      snprintf(text, sizeof(text), "%s%g", first ? "" : ",", static_cast<double>(value));
    } else {
      snprintf(text, sizeof(text), "%snull", first ? "" : ",");
    }
    out += text;
    first = false;
  }
  out += "]}";
  return true;
}

}  // namespace tile_graph_payload
