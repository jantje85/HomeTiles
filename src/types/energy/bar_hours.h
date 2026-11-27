#pragma once

// The hours an Energy tile's bars show (renderer.cpp): the whole day (display
// mode 2) or daylight only (mode 3, user 2026-11-27: "Solar today" was mostly
// empty hours in winter), from one hour before sunrise to one hour after
// sunset. Sun times in minutes after local midnight, as the Bridge sends them
// with the weather (weather_icons::SunDay); without usable times 06:00-20:00,
// the Automatic theme's 07:00-19:00 (theme_schedule.h) with the same hour on
// each side.

#include <stdint.h>

namespace energy_bar_hours {

// Hours first..last of the day, both drawn.
struct Range {
  int first = 0;
  int last = 23;
  int count() const { return last - first + 1; }
  bool contains(int hour) const { return hour >= first && hour <= last; }
};

inline constexpr int kMarginMin = 60;
inline constexpr int kFallbackRise = 7 * 60;
inline constexpr int kFallbackSet = 19 * 60;

inline Range whole_day() { return Range{0, 23}; }

namespace detail {
inline Range around(int rise, int set) {
  Range r;
  const int from = rise - kMarginMin;
  const int to = set + kMarginMin;  // the hour holding this minute's end
  r.first = from <= 0 ? 0 : from / 60;
  r.last = (to + 59) / 60 - 1;
  if (r.last > 23) r.last = 23;
  if (r.last < r.first) r.last = r.first;
  return r;
}
}  // namespace detail

inline Range fallback() { return detail::around(kFallbackRise, kFallbackSet); }

// `up` as weather_icons::SunDay: 1 polar day, 0 polar night, -1 rise/set.
inline Range daylight(int rise, int set, int up) {
  if (up == 1) return whole_day();
  if (up == 0 || rise < 0 || set < 0 || set <= rise) return fallback();
  return detail::around(rise, set);
}

}  // namespace energy_bar_hours
