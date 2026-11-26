// Weather popup, today's hours (user 2026-11-26): the hours before now showed
// nothing, because the forecast starts at the current hour. They now show the
// measured temperature of the Weather tile's temperature sensor (its 24 h
// history, the request the Sensor popup makes), up to and including the
// current hour; the forecast goes on from there. A plain opening of the
// Weather tile shows the days again, whatever view the last opening left.
// The current hour is measured too (user 2026-11-26 22:49: met.no's hourly
// forecast starts at the next whole hour, so hour 22 had no point and the
// line broke between 21:00 and 23:00).
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const read = (file) => readFileSync(join(repoRoot, file), "utf8");

// ---- The helper: measured value at each whole hour before now -------------
const tempRoot = mkdtempSync(join(tmpdir(), "hometiles-weather-past-"));
const sourcePath = join(tempRoot, "weather_past_test.cpp");
const outputPath = join(tempRoot, process.platform === "win32" ? "weather_past_test.exe" : "weather_past_test");

const source = String.raw`
#include "src/ui/popups/weather/weather_past_hours.h"

#include <assert.h>
#include <math.h>
#include <stdint.h>

using namespace weather_past_hours;

static bool near(float a, float b) { return fabsf(a - b) < 0.001f; }

int main() {
  const int64_t day = 1795647600;  // a local midnight
  int64_t hour_start[kHours];
  for (int h = 0; h < kHours; ++h) hour_start[h] = day + h * 3600;
  float out[kHours];
  bool has[kHours];

  // 24 h of 5-min buckets ending at 13:00: hours 0..13 get a value (13:00
  // from the half hour before it), later hours stay the forecast's.
  const int count = 288;
  const int64_t start = day + 13 * 3600 - 24 * 3600;
  float values[count];
  for (int i = 0; i < count; ++i) values[i] = 2.0f;
  assert(fill(values, count, start, 300, hour_start, 13, out, has) == 14);
  for (int h = 0; h <= 13; ++h) assert(has[h] && near(out[h], 2.0f));
  for (int h = 14; h < kHours; ++h) assert(!has[h]);

  // At 22:49 (history up to 22:45) hour 22 averages 21:30..22:45: the line
  // reaches the current hour instead of stopping at 21:00.
  {
    const int64_t now_start = day + 22 * 3600 + 49 * 60 - 24 * 3600;
    float now_values[count];
    for (int i = 0; i < count; ++i) {
      const int64_t t = now_start + (int64_t)i * 300;
      now_values[i] = t >= day + 22 * 3600 ? 3.0f : 1.0f;
    }
    fill(now_values, count, now_start, 300, hour_start, 22, out, has);
    assert(has[21] && has[22] && !has[23]);
    assert(out[22] > 1.0f && out[22] < 3.0f);
  }

  // The value at hh:00 is the mean of the buckets starting within 30 min of
  // it: 05:00 averages 04:30..05:25 (6 buckets of 4 and 6 of 6 -> 5).
  for (int i = 0; i < count; ++i) {
    const int64_t t = start + (int64_t)i * 300;
    if (t >= day + 4 * 3600 + 1800 && t < day + 5 * 3600) values[i] = 4.0f;
    if (t >= day + 5 * 3600 && t < day + 5 * 3600 + 1800) values[i] = 6.0f;
  }
  fill(values, count, start, 300, hour_start, 13, out, has);
  assert(has[5] && near(out[5], 5.0f));

  // Missing buckets don't count; a window with none stays empty.
  for (int i = 0; i < count; ++i) {
    const int64_t t = start + (int64_t)i * 300;
    if (t >= day + 7 * 3600 + 1800 && t < day + 8 * 3600 + 1800) values[i] = NAN;
    if (t >= day + 9 * 3600 + 1800 && t < day + 10 * 3600) values[i] = NAN;
  }
  assert(fill(values, count, start, 300, hour_start, 13, out, has) == 13);
  assert(!has[8]);
  assert(has[10] && near(out[10], 2.0f));

  // History that starts after midnight leaves the first hours empty.
  const int64_t late = day + 3 * 3600;
  float short_values[120];
  for (int i = 0; i < 120; ++i) short_values[i] = 1.5f;
  assert(fill(short_values, 120, late, 300, hour_start, 13, out, has) == 11);
  assert(!has[0] && !has[1] && !has[2] && has[3] && near(out[3], 1.5f));

  // Just after midnight, hour 0 comes from the half hour around it.
  assert(fill(values, count, start, 300, hour_start, 0, out, has) == 1);
  assert(has[0] && !has[1]);
  // Nothing to do without usable input.
  assert(fill(values, count, start, 300, hour_start, -1, out, has) == 0);
  assert(fill(values, 0, start, 300, hour_start, 13, out, has) == 0);
  assert(fill(values, count, start, 0, hour_start, 13, out, has) == 0);
  assert(fill(nullptr, count, start, 300, hour_start, 13, out, has) == 0);
  for (int h = 0; h < kHours; ++h) assert(!has[h]);
  return 0;
}
`;

function findCompiler() {
  for (const candidate of [process.env.CXX, "clang++", "g++", "c++"].filter(Boolean)) {
    const check = spawnSync(candidate, ["--version"], { encoding: "utf8" });
    if (!check.error && check.status === 0) return candidate;
  }
  throw new Error("No C++ compiler found for the weather past-hours test");
}

try {
  writeFileSync(sourcePath, source, "utf8");
  const compile = spawnSync(findCompiler(),
    ["-std=c++17", "-Wall", "-Wextra", "-Werror", "-I", repoRoot, sourcePath, "-o", outputPath],
    { encoding: "utf8" });
  assert.equal(compile.status, 0, `weather past-hours test did not compile:\n${compile.stdout}${compile.stderr}`);
  const run = spawnSync(outputPath, [], { encoding: "utf8" });
  assert.equal(run.status, 0, `weather past-hours regression failed:\n${run.stdout}${run.stderr}`);
} finally {
  rmSync(tempRoot, { recursive: true, force: true });
}

// ---- Wiring ----------------------------------------------------------------
const popup = read("src/ui/popups/weather/weather_popup.cpp");
const header = read("src/ui/popups/weather/weather_popup.h");
const mqtt = read("src/network/mqtt/mqtt_handlers.cpp");

// The popup asks the temperature sensor's 24 h history, the same request as
// the Sensor popup's default range (shared answer, no clash with its graph).
assert.match(popup, /mqttPublishHistoryRequest\(ctx->temperature_sensor\.c_str\(\), 24, 5, 288\)/);

// Numeric history answers reach the weather popup too.
assert.match(header, /void queue_weather_popup_history\(const char\* payload, size_t len\);/);
assert.match(mqtt, /if \(!is_discrete\) \{[^}]*queue_weather_popup_history\(large_buf, copy_len\);/s);
// ...and so does a stored answer the request replays.
assert.match(mqtt, /static bool replay_history_response\([\s\S]*?queue_weather_popup_history\(entry->payload, entry->length\);[\s\S]*?return true;/);

// Today's past hours draw the measured values instead of skipping them.
assert.match(popup, /weather_past_hours::fill\(/);
assert.doesNotMatch(popup, /if \(clip_today && hour\.hour_local < now_hour\) continue;/);
assert.match(popup, /ctx->past_has\[h\]/);
// ...including the current hour, which then gives the "now" marker its
// temperature (the dot sits on the measured line).
assert.match(popup, /for \(int h = 0; h <= now_hour && h < kDetailDataHourCount; \+\+h\)/);
assert.match(popup, /if \(h == now_hour\) \{\s*now_marker_has_temp = true;\s*now_marker_temp = ctx->past_temp\[h\];/);

// The measured hours redraw the open day through show_day_view():
// update_detail_view() hides the day container while it updates and only
// set_popup_view_mode() shows it again (2026-11-26 on the panel: a bare
// update_detail_view() left today's whole day view hidden, "no graph").
const applyHistory = popup.slice(popup.indexOf("static void apply_temperature_history("),
  popup.indexOf("void show_weather_popup(const WeatherPopupInit& init)"));
assert.match(applyHistory, /show_day_view\(ctx, ctx->selected_day_index\);/);
assert.doesNotMatch(applyHistory, /update_detail_view\(/);

// Measured is a solid line, the forecast a dotted one (user 2026-11-26).
// LVGL's software renderer dashes only straight horizontal/vertical lines, so
// the hourly chart keeps its points but no line; a second chart on top draws
// the measured hours solid, and a draw callback dots the forecast segments.
assert.match(popup, /lv_obj_set_style_line_opa\(detail_temp_chart, LV_OPA_TRANSP, LV_PART_ITEMS\);/);
assert.match(popup, /ctx->detail_past_series =\s*lv_chart_add_series\(detail_past_chart,/);
assert.match(popup, /lv_obj_add_event_cb\(detail_temp_chart, draw_forecast_dots, LV_EVENT_DRAW_POST, ctx\);/);
// The solid part ends at the last measured hour; -1 dots the whole day.
assert.match(popup, /ctx->detail_solid_until = -1;/);
assert.match(popup, /ctx->detail_solid_until = h;/);
assert.match(popup, /lv_chart_set_value_by_id\(ctx->detail_past_chart, ctx->detail_past_series, h, scaled\);/);
// Dots start at the first segment past the solid part.
assert.match(popup, /for \(int i = ctx->detail_solid_until < 0 \? 0 : ctx->detail_solid_until; i < kDetailChartPointCount - 1; \+\+i\)/);

// A plain opening shows the days; "hours:<id>" still opens on today's hours.
assert.match(popup, /if \(!on_today && ctx->view_mode != WeatherPopupViewMode::Week\) show_week_view\(ctx\);/);

console.log("Weather popup today's past hours and view reset passed");
