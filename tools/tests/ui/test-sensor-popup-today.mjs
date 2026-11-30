// The popup of a Sensor graph tile scoped to today (user 2026-11-27: "looks
// right on the graphs themselves, but not on the popups"). On such a tile the
// popup's 24H button reads Today (the Energy popup's short word) and shows
// midnight to now on an axis of the whole day, hour labels every 6 hours,
// the readout's times on that axis; 6H, 7D and 30D stay as they are, and so
// does every other tile's popup.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {cppFunctionDefinitions} from '../../lib/cpp-source.mjs';
import {compileAndRun} from '../../lib/cpp-host.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const fn = (source, name) => {
  const found = cppFunctionDefinitions(source).find((f) => f.name === name);
  assert.ok(found, name);
  return found.source;
};

// ---- The shared helpers: drop yesterday, lay today out on the day ----------
const out = compileAndRun({label: 'Graph today lay out', harness: String.raw`
#include <cassert>
#include <cmath>
#include <cstdio>
#include <vector>
#include "src/types/sensor/graph_today.h"
int main() {
  const int64_t day = 1795647600;
  graph_today::Window w;
  // 6 buckets of an hour from 21:00 yesterday: 3 before midnight.
  assert(graph_today::window(6, day - 3 * 3600, 3600, day, day + 86400, w));
  std::vector<float> v = {9, 9, 9, 1, NAN, 3};
  graph_today::drop_before(v, w);
  assert(v.size() == 3 && v[0] == 1 && std::isnan(v[1]) && v[2] == 3);
  graph_today::lay_out(v, w);
  assert(v.size() == 24 && v[0] == 1 && v[2] == 3);
  for (size_t i = 3; i < v.size(); ++i) assert(std::isnan(v[i]));
  // A history starting at 02:00: two empty hours first.
  assert(graph_today::window(2, day + 2 * 3600, 3600, day, day + 86400, w));
  std::vector<float> late = {5, 6};
  graph_today::drop_before(late, w);
  graph_today::lay_out(late, w);
  assert(late.size() == 24 && std::isnan(late[0]) && std::isnan(late[1]) && late[2] == 5 && late[3] == 6);
  // The last slot's start: the readout's time of the last point.
  assert(graph_today::last_slot_start(w, day, 3600) == day + 23 * 3600);
  // The local day around a clock (2026-11-27 13:00 UTC).
  int64_t start = 0, end = 0;
  assert(graph_today::local_day(1795784400, start, end));
  assert(start <= 1795784400 && end > 1795784400 && end - start >= 23 * 3600 && end - start <= 25 * 3600);
  assert(!graph_today::local_day(0, start, end));
  std::puts("ok");
  return 0;
}
`});
if (out !== null) assert.equal(out.trim(), 'ok');

// ---- The tile hands Today to its popup ------------------------------------
const header = read('src/ui/popups/sensor/sensor_popup.h');
assert.match(header, /bool today = false;/, 'SensorPopupInit.today');
const sensorRenderer = read('src/types/sensor/renderer.cpp');
// Both Today modes, joined or with gaps (test-sensor-graph-gaps.mjs).
assert.match(sensorRenderer, /if \(tile\.type == TILE_SENSOR\) \{\s*data->today = sensor_look::graph_today\(tile\.sensor_display_mode\);/);
assert.match(sensorRenderer, /init\.today = data->today;/);

// ---- The popup ---------------------------------------------------------------
const popup = read('src/ui/popups/sensor/sensor_popup.cpp');
assert.match(popup, /#include "src\/types\/sensor\/graph_today\.h"/);
assert.match(popup, /ctx->today = !init\.editable && init\.today;/, 'editors keep their 24H');
// The 24H button's word.
assert.match(fn(popup, 'day_range_label'),
  /return ctx && ctx->today \? i18n::weather_today_button_label\(configManager\.getConfig\(\)\.language\) : "24H";/);
assert.match(popup, /if \(label\) lv_label_set_text\(label, day_range_label\(ctx\)\);/, 'set when the popup opens');
assert.doesNotMatch(popup, /lv_label_set_text\(label, "24H"\);/);
// The history: yesterday dropped before the gaps are filled, today laid out
// on the whole day after, no forecast on it.
const apply = fn(popup, 'apply_history_payload');
const dayAt = apply.indexOf('const bool day_axis = ctx->today && !ctx->editable && ctx->history_range == SensorHistoryRange::Day24 &&');
const dropAt = apply.indexOf('graph_today::drop_before(plot_values, day);');
const fillAt = apply.indexOf('graph_gaps::fill(plot_values, period_s, ctx->gaps);');
const layAt = apply.indexOf('graph_today::lay_out(plot_values, day);');
const forecastAt = apply.indexOf('if (!ctx->editable && !day_axis && forecast_range(ctx->history_range)) {');
assert.ok(dayAt > 0 && dropAt > dayAt && fillAt > dropAt && layAt > fillAt && forecastAt > layAt,
  `crop, fill, lay out, forecast in order (${dayAt}, ${dropAt}, ${fillAt}, ${layAt}, ${forecastAt})`);
assert.match(apply, /const int64_t now_s = static_cast<int64_t>\(time\(nullptr\)\);/);
assert.match(apply, /graph_today::local_day\(now_s, day_start, day_end\)/);
assert.match(apply, /range_start = static_cast<uint64_t>\(day_start\);\s*range_end = static_cast<uint64_t>\(graph_today::last_slot_start\(day, day_start, period_s\)\);/,
  'the readout\'s times run from midnight on the day\'s slots');
assert.match(apply, /count = plot_values\.size\(\);\s*points = static_cast<uint16_t>\(count\);/, 'the chart takes the whole day\'s slots');
assert.match(apply, /ctx->today_axis = day_axis;/);
// The axis: hour labels every 6 hours over the day.
assert.match(fn(popup, 'calc_time_axis'),
  /if \(ctx->today_axis && ctx->chart_range_end > ctx->chart_range_start\) \{\s*return calc_span_hours_axis\(static_cast<time_t>\(ctx->chart_range_start\),\s*static_cast<time_t>\(ctx->chart_range_end\), 6, out_labels, out_frac, max_markers\);/);

// ---- The tile shares the helpers -------------------------------------------
const tileRenderer = read('src/tiles/runtime/tile_renderer.cpp');
assert.match(fn(tileRenderer, 'tile_graph_local_day'), /now = static_cast<int64_t>\(time\(nullptr\)\);\s*return graph_today::local_day\(now, day_start, day_end\);/);
assert.match(fn(tileRenderer, 'apply_tile_graph_history'), /graph_today::drop_before\(values, day\);/);
assert.match(fn(tileRenderer, 'apply_tile_graph_history'), /if \(day_axis\) graph_today::lay_out\(values, day\);/);

console.log('Sensor popup: Today on a Today tile, the 24H elsewhere');
