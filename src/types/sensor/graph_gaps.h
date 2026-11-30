#pragma once

// The empty buckets of a Sensor graph's history (the tile and its popup).
// The Bridge sends no value for a bucket both when the sensor had none
// (unavailable) and, from state changes, when it did not change. Join, the
// default, carries the last value into every empty bucket and fills the start
// with the first, as Home Assistant's graphs do for a sensor that does not
// change. Gap (display modes sensor_look::kGraphGaps and kGraphTodayGaps;
// user 2026-11-28: the Climate page's Flow graph drew the hours the heat pump
// made hot water or stood still as a flat line) leaves the hours without a
// value empty: buckets of 5 minutes or more come from the Recorder's
// statistics, which have a bucket for every period the sensor had a value at
// all, so every empty bucket is a gap (a heat pump cycling 6 minutes on and
// 12 off leaves single empty 5-minute buckets, user 2026-11-30), except in
// the newest 10 minutes: there the Bridge reads state changes the Recorder
// has not compiled yet, and an empty bucket keeps the value before it.
// Minute buckets come from state changes, where an
// empty bucket only means no change: fill() keeps them joined, and the popup's
// 1H and 6H take their gaps from its 24H (value_mask, apply_mask).

#include <math.h>
#include <stddef.h>
#include <stdint.h>

#include <vector>

namespace graph_gaps {

// Buckets at least this long come from statistics.
constexpr int32_t kStatisticsPeriodS = 5 * 60;
// The newest minutes, not compiled into statistics yet: their empty
// buckets keep the value before them.
constexpr int32_t kShortGapS = 10 * 60;

inline void fill(std::vector<float>& values, int32_t period_s, bool keep_gaps) {
  const size_t count = values.size();
  size_t first = count;
  for (size_t i = 0; i < count; ++i) {
    if (isfinite(values[i])) {
      first = i;
      break;
    }
  }
  if (first == count) return;
  if (!keep_gaps || period_s < kStatisticsPeriodS) {
    for (size_t i = 0; i < first; ++i) values[i] = values[first];
    float last = values[first];
    for (size_t i = first + 1; i < count; ++i) {
      if (isfinite(values[i])) last = values[i];
      else values[i] = last;
    }
    return;
  }
  const size_t newest = static_cast<size_t>(kShortGapS / period_s);
  const size_t newest_from = count > newest ? count - newest : 0;
  size_t i = first + 1;
  while (i < count) {
    if (isfinite(values[i])) {
      ++i;
      continue;
    }
    size_t end = i;
    while (end < count && !isfinite(values[end])) ++end;
    if (i >= newest_from) {
      for (size_t j = i; j < end; ++j) values[j] = values[i - 1];
    }
    i = end;
  }
}

// The popup's 1H and 6H come in minute buckets from state changes, where an
// empty bucket only means no change; its 24H comes from the statistics. With
// Gap, the 24H's periods that have a value after fill() (1, else 0) mark
// which minutes had one. `Mask`: a vector of uint8_t (the popup's in PSRAM).
template <typename Mask>
inline void value_mask(std::vector<float> values, int32_t period_s, Mask& mask) {
  fill(values, period_s, true);
  mask.assign(values.size(), 0);
  for (size_t i = 0; i < values.size(); ++i) mask[i] = isfinite(values[i]) ? 1 : 0;
}

// Leaves empty every bucket (from `start_s`, `period_s` long) whose middle
// lies in a period of `mask` (from `mask_start_s`, `mask_period_s` long)
// without a value; buckets outside the mask keep their value.
template <typename Mask>
inline void apply_mask(std::vector<float>& values, int64_t start_s, int32_t period_s, const Mask& mask,
                       int64_t mask_start_s, int32_t mask_period_s) {
  if (mask.empty() || period_s <= 0 || mask_period_s <= 0) return;
  for (size_t i = 0; i < values.size(); ++i) {
    const int64_t middle = start_s + static_cast<int64_t>(i) * period_s + period_s / 2;
    if (middle < mask_start_s) continue;
    const int64_t k = (middle - mask_start_s) / mask_period_s;
    if (k < static_cast<int64_t>(mask.size()) && !mask[static_cast<size_t>(k)]) values[i] = NAN;
  }
}

}  // namespace graph_gaps
