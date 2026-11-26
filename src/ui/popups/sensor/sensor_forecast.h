#pragma once

#include <math.h>
#include <stdint.h>
#include <stdlib.h>

// A Sensor tile's forecast (its "Forecast entity", Tile::flow_entities): the
// state of a Home Assistant entity holding the coming values as a short text,
// "<epoch>|<step minutes>|<v>,<v>,...", each value in thousandths of the
// tile's unit (an HA state holds at most 255 characters; the wall panel's
// price forecast is about 200). The popup's 24H and 6H graphs then show the
// last half of their range measured and the next half from the forecast
// (user 2026-11-26: the Grid price popup only showed the past).
namespace sensor_forecast {

constexpr int kMaxValues = 96;

struct Series {
  int64_t start = 0;
  int32_t step_s = 0;
  int count = 0;
  float values[kMaxValues] = {};
};

namespace detail {
// A whole number at `p` (optional minus), its end in `end`; false without
// digits.
inline bool read_int(const char* p, long long& value, const char*& end) {
  const char* q = p;
  if (*q == '-') ++q;
  if (*q < '0' || *q > '9') return false;
  char* stop = nullptr;
  value = strtoll(p, &stop, 10);
  end = stop;
  return true;
}
}  // namespace detail

// False (and an empty series) for anything but a well-formed text.
inline bool parse(const char* text, Series& out) {
  out.start = 0;
  out.step_s = 0;
  out.count = 0;
  if (!text) return false;
  long long start = 0, step = 0;
  const char* p = text;
  if (!detail::read_int(p, start, p) || start <= 0 || *p != '|') return false;
  if (!detail::read_int(p + 1, step, p) || step <= 0 || step > 1440 || *p != '|') return false;
  ++p;
  int count = 0;
  for (;;) {
    long long value = 0;
    if (count >= kMaxValues || !detail::read_int(p, value, p)) {
      out.count = 0;
      return false;
    }
    out.values[count++] = static_cast<float>(value) / 1000.0f;
    if (*p == '\0') break;
    if (*p != ',') {
      out.count = 0;
      return false;
    }
    ++p;
  }
  out.start = start;
  out.step_s = static_cast<int32_t>(step * 60);
  out.count = count;
  return true;
}

// The value of the step that holds `t`, NAN outside the series.
inline float value_at(const Series& s, int64_t t) {
  if (s.count <= 0 || s.step_s <= 0 || t < s.start) return NAN;
  const int64_t index = (t - s.start) / s.step_s;
  return index < s.count ? s.values[index] : NAN;
}

// `count` history points every `period_s` up to `range_end` (now) become the
// last half measured and the next half forecast, in `out` (count points):
// out[0..now] = the newest history points, out[now + 1 + j] = the forecast at
// range_end + (j + 1) * period_s (NAN after the forecast). Returns the index of
// now, with the new range in range_start_out/range_end_out, or -1 (nothing
// written) without a forecast value after now or with bad input.
inline int compose(const float* history, int count, int64_t range_end, int32_t period_s, const Series& forecast,
                   float* out, int64_t& range_start_out, int64_t& range_end_out) {
  if (!history || !out || count < 2 || period_s <= 0) return -1;
  const int keep = count - count / 2;
  if (!isfinite(value_at(forecast, range_end + period_s))) return -1;
  for (int i = 0; i < keep; ++i) out[i] = history[count - keep + i];
  for (int j = 0; keep + j < count; ++j) {
    out[keep + j] = value_at(forecast, range_end + static_cast<int64_t>(j + 1) * period_s);
  }
  range_start_out = range_end - static_cast<int64_t>(keep - 1) * period_s;
  range_end_out = range_end + static_cast<int64_t>(count - keep) * period_s;
  return keep - 1;
}

}  // namespace sensor_forecast
