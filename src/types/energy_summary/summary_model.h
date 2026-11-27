#pragma once

// Today's energy and costs for the Energy summary tile. Home Assistant packs
// them into one state text (an HA state holds at most 255 characters):
//
//   v1|solar,battery_out,grid_in|house,heat_pump,battery_in,grid_out|bought,sold,market,saved
//
// kWh, EUR and EUR/kWh as plain decimals with '.'. An empty field is a value
// Home Assistant does not have right now; anything else that does not fit
// (another prefix, wrong field counts, a non-number) makes the whole text
// invalid, so the tile shows unavailable rather than wrong numbers.
// Header-only and free of Arduino/LVGL so the host tests compile it
// (tools/tests/tiles/test-energy-summary-model.mjs).

#include <math.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

namespace energy_summary {

constexpr size_t kMaxText = 255;

struct Value {
  float v = 0.0f;
  bool has = false;
};

struct Summary {
  Value came[3];  // solar, battery (discharged), grid (bought)
  Value went[4];  // house (excl. heat pump), heat pump, battery (charged), grid (sold)
  Value bought_eur;
  Value sold_eur;
  Value market;  // average all-in import price today, EUR/kWh
  Value saved;   // saved by solar + battery, EUR (negative possible)
};

namespace detail {

// One field [begin, end): empty -> no value; a whole number text -> value.
inline bool parse_field(const char* begin, const char* end, Value& out) {
  out = Value();
  if (begin == end) return true;
  char buf[32];
  const size_t len = static_cast<size_t>(end - begin);
  if (len >= sizeof(buf)) return false;
  memcpy(buf, begin, len);
  buf[len] = '\0';
  char* stop = nullptr;
  const float v = strtof(buf, &stop);
  if (stop != buf + len || !isfinite(v)) return false;
  out.v = v;
  out.has = true;
  return true;
}

// A group [begin, end) of exactly n comma-separated fields.
inline bool parse_group(const char* begin, const char* end, Value* out, int n) {
  const char* field = begin;
  for (int i = 0; i < n; ++i) {
    const char* comma = field;
    while (comma < end && *comma != ',') ++comma;
    if (i < n - 1 && comma == end) return false;  // too few fields
    if (i == n - 1 && comma != end) return false; // too many fields
    if (!parse_field(field, comma, out[i])) return false;
    field = comma + 1;
  }
  return true;
}

}  // namespace detail

inline bool parse(const char* text, Summary& out) {
  out = Summary();
  if (!text) return false;
  const size_t len = strlen(text);
  if (len > kMaxText || strncmp(text, "v1|", 3) != 0) return false;
  const char* end = text + len;
  const char* bars[3] = {};
  int count = 0;
  for (const char* p = text + 3; p < end; ++p) {
    if (*p != '|') continue;
    if (count == 2) return false;  // more than four groups
    bars[count++] = p;
  }
  if (count != 2) return false;
  Summary s;
  Value money[4];
  if (!detail::parse_group(text + 3, bars[0], s.came, 3) ||
      !detail::parse_group(bars[0] + 1, bars[1], s.went, 4) ||
      !detail::parse_group(bars[1] + 1, end, money, 4)) {
    return false;
  }
  s.bought_eur = money[0];
  s.sold_eur = money[1];
  s.market = money[2];
  s.saved = money[3];
  out = s;
  return true;
}

// Sum of the values that exist.
inline float total(const Value* values, int n) {
  float sum = 0.0f;
  for (int i = 0; i < n; ++i) {
    if (values[i].has) sum += values[i].v;
  }
  return sum;
}

// A value's share of its column in whole percent; 0 without a value or total.
inline int share_pct(const Value& value, float column_total) {
  if (!value.has || column_total <= 0.0f) return 0;
  return static_cast<int>(lroundf(value.v / column_total * 100.0f));
}

// Bought minus sold (EUR); negative when more was sold.
inline bool net_cost(const Summary& s, float& out) {
  if (!s.bought_eur.has || !s.sold_eur.has) return false;
  out = s.bought_eur.v - s.sold_eur.v;
  return true;
}

// Bought EUR over bought kWh; none while (almost) nothing was bought.
inline bool paid_per_kwh(const Summary& s, float& out) {
  if (!s.bought_eur.has || !s.came[2].has || s.came[2].v <= 0.005f) return false;
  out = s.bought_eur.v / s.came[2].v;
  return true;
}

// "€5.79", "-€0.40", "+€1.01" with plus; an amount that rounds to zero is
// "€0.00". An ASCII minus: the panel fonts carry U+2000-U+206F and the euro
// sign, not U+2212. Returns the length, or -1 when out is too small.
inline int format_eur(float v, int decimals, bool plus, char* out, size_t n) {
  if (!out || n == 0) return -1;
  const float half_step = 0.5f * powf(10.0f, -static_cast<float>(decimals));
  if (fabsf(v) < half_step) v = 0.0f;
  const char* sign = v < 0.0f ? "-" : ((plus && v > 0.0f) ? "+" : "");
  const int len = snprintf(out, n, "%s\xE2\x82\xAC%.*f", sign, decimals, static_cast<double>(fabsf(v)));
  if (len < 0 || static_cast<size_t>(len) >= n) return -1;
  return len;
}

}  // namespace energy_summary
