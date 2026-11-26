#pragma once

#include <climits>
#include <cmath>
#include <cstdint>

// The points of a Sensor graph's line (area_graph.h) and the dots of its
// dotted part: a forecast after now (user 2026-11-26: the Grid price popup's
// coming hours dotted, as the Weather popup draws its forecast). Kept apart
// from area_graph.h, which needs LVGL, so the host tests can compile it.
namespace area_graph {

// A point of the line in the chart's coordinates (lv_chart's own
// positions); a gap (LV_CHART_POINT_NONE) has y == kGap.
struct Point {
  int16_t x;
  int16_t y;
};
inline constexpr int16_t kGap = INT16_MIN;

// Centres of dots every `spacing` px along the polyline, the first on its
// first point; the walk carries over corners and ends at the first gap. At
// most `capacity` centres; returns their count.
inline int dot_centres(const Point* points, int32_t count, float spacing, float* xs, float* ys, int capacity) {
  if (!points || count < 1 || points[0].y == kGap || spacing <= 0.0f || capacity < 1) return 0;
  int n = 0;
  float walked = 0.0f;
  float next = 0.0f;
  for (int32_t i = 1; i < count && n < capacity; ++i) {
    if (points[i].y == kGap) break;
    const float ax = points[i - 1].x, ay = points[i - 1].y;
    const float dx = points[i].x - ax, dy = points[i].y - ay;
    const float length = std::sqrt(dx * dx + dy * dy);
    while (next <= walked + length + 0.001f && n < capacity) {
      const float t = length > 0.0f ? std::fmin(1.0f, (next - walked) / length) : 0.0f;
      xs[n] = ax + t * dx;
      ys[n] = ay + t * dy;
      ++n;
      next += spacing;
    }
    walked += length;
  }
  if (n == 0) {
    xs[0] = points[0].x;
    ys[0] = points[0].y;
    n = 1;
  }
  return n;
}

}  // namespace area_graph
