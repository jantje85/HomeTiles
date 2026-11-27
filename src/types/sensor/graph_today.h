#pragma once

// A Sensor graph scoped to today (display mode sensor_look::kGraphToday; user
// 2026-11-27: the Energy page's "Solar today" graph showed the last 24 h, so
// the daily counter rose, fell to 0 at midnight and rose again). The tile
// keeps the buckets of its 24 h history that start at or after local midnight
// and places them on an axis of the whole day: the line stops at now, the
// rest of the day stays empty.

#include <math.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <time.h>

#include <algorithm>
#include <vector>

#include "src/core/json_scan.h"

namespace graph_today {

struct Window {
  size_t first = 0;  // the first of the history's buckets that starts today
  size_t lead = 0;   // empty slots before it (a history starting after midnight)
  size_t slots = 0;  // the whole day's slots
};

// count buckets of period_s seconds, the first starting at range_start;
// day_start and day_end are the local midnights around now (23 or 25 hours
// apart on a daylight saving day). False when there is nothing to place: the
// caller then shows its 24 h.
inline bool window(size_t count, int64_t range_start, int32_t period_s, int64_t day_start, int64_t day_end,
                   Window& out) {
  if (count == 0 || period_s <= 0 || day_end <= day_start) return false;
  out.slots = static_cast<size_t>((day_end - day_start + period_s - 1) / period_s);
  int64_t first = 0;
  if (range_start < day_start) first = (day_start - range_start + period_s - 1) / period_s;
  if (first > static_cast<int64_t>(count)) first = static_cast<int64_t>(count);
  out.first = static_cast<size_t>(first);
  const int64_t lead = (range_start + first * period_s - day_start) / period_s;
  out.lead = lead < 0 ? 0 : (static_cast<size_t>(lead) > out.slots ? out.slots : static_cast<size_t>(lead));
  return true;
}

// The history's buckets before midnight dropped (before its gaps are filled,
// so today's leading gap never takes yesterday's value).
inline void drop_before(std::vector<float>& values, const Window& w) {
  values.erase(values.begin(), values.begin() + std::min(w.first, values.size()));
}

// Today's buckets in their slots of the whole day (after the gap fill): the
// rest of the day stays empty instead of carrying now's value on.
inline void lay_out(std::vector<float>& values, const Window& w) {
  std::vector<float> laid(w.slots, NAN);
  const size_t room = w.slots > w.lead ? w.slots - w.lead : 0;
  const size_t shown = std::min(values.size(), room);
  std::copy(values.begin(), values.begin() + shown, laid.begin() + w.lead);
  values.swap(laid);
}

// The start of the day's last slot: a chart of w.slots points runs from
// day_start to here, so a point's time is linear on its index.
inline int64_t last_slot_start(const Window& w, int64_t day_start, int32_t period_s) {
  return day_start + static_cast<int64_t>(w.slots > 0 ? w.slots - 1 : 0) * period_s;
}

// The local midnights around `clock` (epoch seconds); false while the clock
// is not set yet.
inline bool local_day(int64_t clock, int64_t& day_start, int64_t& day_end) {
  const time_t at = static_cast<time_t>(clock);
  struct tm day_tm;
#ifdef _WIN32
  if (localtime_s(&day_tm, &at) != 0) return false;
#else
  if (!localtime_r(&at, &day_tm)) return false;
#endif
  if (day_tm.tm_year + 1900 < 2024) return false;
  day_tm.tm_hour = 0;
  day_tm.tm_min = 0;
  day_tm.tm_sec = 0;
  day_tm.tm_isdst = -1;
  struct tm next_tm = day_tm;
  next_tm.tm_mday += 1;
  next_tm.tm_isdst = -1;
  day_start = static_cast<int64_t>(mktime(&day_tm));
  day_end = static_cast<int64_t>(mktime(&next_tm));
  return day_start > 0 && day_end > day_start;
}

// A whole number field (an epoch): a float keeps only 24 bits and would move
// it by minutes.
inline bool int_field(const char* json, int length, const char* key, int64_t& out) {
  const int pos = hometiles_json::valueOffset(json, length, key);
  if (pos < 0) return false;
  const char* start = json + pos;
  if (*start == '"') ++start;
  char* end = nullptr;
  const long long value = strtoll(start, &end, 10);
  if (!end || end == start) return false;
  out = static_cast<int64_t>(value);
  return true;
}

}  // namespace graph_today
