#pragma once

// Today's hours before now in the weather popup's day view (user 2026-11-26:
// they stayed empty, because the forecast starts at the current hour). The
// Weather tile's temperature sensor fills them from its numeric history.

#include <math.h>
#include <stdint.h>

namespace weather_past_hours {

constexpr int kHours = 24;
// A whole hour's value is the mean of the buckets starting within this many
// seconds of it (before or after), so the line goes through hh:00.
constexpr int32_t kHalfWindowSeconds = 1800;

// values: equal buckets of period_s seconds, the first starting at
// range_start (epoch seconds); NAN = no data. hour_start[h] = epoch of the
// local hour h of the day (the caller handles daylight saving time). Fills
// out/has for the hours up to and including now_hour (its window is partly
// past: the half hour before it, user 2026-11-26: met.no's hourly forecast
// starts at the next whole hour, so the current hour had no point and the
// line broke); every other hour gets has = false. Returns how many hours got
// a value.
inline int fill(const float* values, int count, int64_t range_start, int32_t period_s,
                const int64_t* hour_start, int now_hour, float* out, bool* has) {
  for (int h = 0; h < kHours; ++h) {
    has[h] = false;
    out[h] = 0.0f;
  }
  if (!values || count <= 0 || period_s <= 0 || !hour_start || now_hour < 0) return 0;
  if (now_hour >= kHours) now_hour = kHours - 1;
  int filled = 0;
  for (int h = 0; h <= now_hour; ++h) {
    const int64_t from = hour_start[h] - kHalfWindowSeconds;
    const int64_t to = hour_start[h] + kHalfWindowSeconds;
    // Only the buckets that can start inside [from, to).
    int64_t first = (from - range_start + period_s - 1) / period_s;
    if (from <= range_start) first = 0;
    double sum = 0.0;
    int n = 0;
    for (int64_t i = first; i < count; ++i) {
      const int64_t t = range_start + i * period_s;
      if (t >= to) break;
      if (t < from) continue;
      const float v = values[i];
      if (!isfinite(v)) continue;
      sum += v;
      ++n;
    }
    if (n) {
      out[h] = static_cast<float>(sum / n);
      has[h] = true;
      ++filled;
    }
  }
  return filled;
}

}  // namespace weather_past_hours
