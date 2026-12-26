// The Web Admin preview draws the Sensor graphs and the Energy bars from the
// days the panel keeps (user 2026-12-26: the Climate page was almost empty in
// the Web Admin, every graph's box stayed blank). GET /api/tile_graphs hands
// them over without asking the Bridge; graph-preview.js places them by the
// panel's rules, compared here with the panel's own headers on the same data.
import assert from 'node:assert/strict';
import vm from 'node:vm';

import {compileAndRun} from '../../lib/cpp-host.mjs';
import {readRepoFile} from '../../lib/admin-source.mjs';

const source = readRepoFile('src/web/admin/tiles/graph-preview.js');
const context = {Math, Number, String, Array, Object, Promise, Date, parseFloat, isFinite, document: undefined};
vm.createContext(context);
vm.runInContext(`${source}
this.values = tileGraphValues; this.hours = tileGraphBarHours; this.reduce = tileGraphReduce; this.lines = tileGraphLines;
this.graphSvg = tileGraphLineSvg; this.barsSvg = tileGraphBarsSvg; this.setData = setTileGraphData;
this.render = renderTileGraphPreview; this.width = tileGraphPanelWidth;
this.setStore = (data) => { tileGraphData = data; tileGraphFetchedMs = Date.now(); };`, context);

// ---- Today, gaps and joins like the panel ------------------------------------
const n = null;
const DAY = 1766703600;  // a local midnight
const CASES = [];
for (const mode of [2, 15, 16, 17]) {
  for (const day of [
    // Four hours of yesterday, then today up to 05:00, in hours.
    {start: DAY - 4 * 3600, minutes: 60, values: [9, n, 8, 7, n, 1, 2, n, 3]},
    // 5-minute buckets with gaps, the newest 10 minutes not compiled yet.
    {start: DAY - 600, minutes: 5, values: [5, 6, n, n, 1, 2, n, n, n, 3, n, 4, n, n]},
    // A history that starts after midnight.
    {start: DAY + 7200, minutes: 60, values: [n, 1.5, n, 2.5]},
    // Only yesterday, nothing, one value.
    {start: DAY - 7200, minutes: 60, values: [1, 2]},
    {start: DAY - 600, minutes: 5, values: [n, n, n, n]},
    {start: DAY, minutes: 5, values: [4]},
  ]) CASES.push({mode, ...day});
}
const input = CASES.map((c) => [c.mode, c.start, c.minutes * 60, c.values.length,
  ...c.values.map((v) => v === null ? 'nan' : v)].join(' ')).join('\n') + '\n';
const output = compileAndRun({label: 'Tile graph preview', harness: String.raw`
#include <cmath>
#include <cstdio>
#include <iostream>
#include <string>
#include <vector>
#include "src/types/sensor/sensor_look.h"
#include "src/types/sensor/graph_gaps.h"
#include "src/types/sensor/graph_today.h"
#include "src/types/energy/bar_hours.h"
int main() {
  const int64_t day_start = ${DAY}, day_end = ${DAY} + 86400;
  int mode;
  while (std::cin >> mode) {
    long long start;
    int period;
    size_t count;
    std::cin >> start >> period >> count;
    std::vector<float> values(count);
    for (float& v : values) { std::string t; std::cin >> t; v = t == "nan" ? NAN : std::stof(t); }
    graph_today::Window day;
    bool axis = false;
    if (sensor_look::graph_today(mode)) {
      axis = graph_today::window(values.size(), start, period, day_start, day_end, day);
      if (axis) graph_today::drop_before(values, day);
    }
    if (!values.empty()) {
      graph_gaps::fill(values, period, sensor_look::leaves_gaps(mode));
      if (axis) graph_today::lay_out(values, day);
    }
    std::printf("%zu", values.size());
    for (size_t i = 0; i < values.size(); ++i) if (std::isfinite(values[i])) std::printf(" %zu:%g", i, (double)values[i]);
    std::printf("\n");
  }
}
`, input});
const clock = {dayStart: DAY, dayEnd: DAY + 86400, now: DAY + 5 * 3600};
const shown = (values) => [values.length, ...values.flatMap((v, i) => v === null ? [] : [`${i}:${v}`])].join(' ');
const placed = CASES.map((c) => shown(context.values({range_start: c.start, period_minutes: c.minutes, values: c.values}, c.mode, clock)));
if (output !== null) {
  output.trimEnd().split('\n').forEach((line, i) => assert.equal(placed[i], line, `like the panel: ${JSON.stringify(CASES[i])}`));
}
// Without a compiler: today with gaps, 24 h joined.
assert.equal(placed[CASES.findIndex((c) => c.mode === 17)], '24 1:1 2:2 4:3', 'today with gaps');
assert.equal(placed[0], '9 0:9 1:9 2:8 3:7 4:7 5:1 6:2 7:2 8:3', 'the last 24 h joined');
// An answer without its start ends when the panel got it, not when the page
// asked: counted from now, a graph kept for five minutes sat a slot too far
// and a short run between two gaps was gone (Flow, 2026-12-26).
assert.equal(shown(context.values({age: 7200, period_minutes: 60, values: [7, 1, 2, 3]}, 15, clock)),
  shown(context.values({period_minutes: 60, values: [7, 1, 2, 3]}, 15, {...clock, now: clock.now - 7200})), 'placed where the panel drew it');
assert.notEqual(shown(context.values({age: 7200, period_minutes: 60, values: [7, 1, 2, 3]}, 15, clock)),
  shown(context.values({period_minutes: 60, values: [7, 1, 2, 3]}, 15, clock)));

// Without the panel's clock a graph of today shows its 24 h, as on the panel.
assert.equal(context.values({period_minutes: 60, values: [1, 2]}, 15, {}).length, 2);
// Without a start the history ends now.
assert.equal(shown(context.values({period_minutes: 60, values: [7, 1, 2, 3, 4, 5]}, 15, clock)), '24 0:1 1:2 2:3 3:4 4:5');

// ---- The line's points -------------------------------------------------------
assert.deepEqual([...context.reduce([1, 3, null, null, 5, null], 3)], [2, null, 5], 'each run\'s mean, an empty run a gap');
assert.deepEqual([...context.reduce([1, 2], 96)], [1, 2], 'few points stay');
const lines = context.lines([0, 10, null, 4, null, 5, 5], 60, 26, 3);
// 3 px above and below: 10 at the top, 0 at the bottom; a lone value draws nothing.
assert.deepEqual(JSON.parse(JSON.stringify(lines)), [[[0, 23], [10, 3]], [[50, 13], [60, 13]]]);
assert.deepEqual(JSON.parse(JSON.stringify(context.lines([4, 4], 10, 22, 1))), [[[0, 11], [10, 11]]], 'a flat line in the middle');
const box = {x: 6, y: 78, w: 400, h: 100, r: 25};
const graph = context.graphSvg({range_start: DAY, period_minutes: 60, values: [1, 2, 3]}, 15, clock, box, {pad: 8, line: 3});
assert.match(graph, /var\(--control-fill/);
assert.match(graph, /stroke:var\(--icon-shown, currentColor\)[^>]*stroke-width="3"/);
assert.equal(context.graphSvg({values: []}, 2, clock, box, {pad: 8, line: 3}), '', 'nothing kept: an empty box');
assert.ok(!/NaN|undefined/.test(graph));

// The number of points follows the tile's width in panel pixels: a browser's
// whole-pixel width gave 93 points where the panel has 94, and a short run
// between two gaps was missing (the Climate page's Flow, 2026-12-26).
const sizes = {cell: 185, gap: 16};
assert.equal(context.width(385.73, '2', sizes), 386, 'two cells as the panel places them');
assert.equal(context.width(184.6, '1', sizes), 185);
assert.equal(context.width(300, '2', sizes), 300, 'a tile shown at another size (page fields, a resize) keeps its own');
assert.equal(context.width(385.73, undefined, sizes), 385.73);

// ---- The bars -----------------------------------------------------------------
const bars = (values, hours, metrics = {edge: 2, room: 4, inset: 6}) =>
  [...context.barsSvg(values, hours, {x: 0, y: 0, w: 248, h: 110}, metrics)
    .matchAll(/<rect x="([\d.-]+)" y="([\d.-]+)" width="([\d.-]+)" height="([\d.-]+)" style="fill:var\(--(\S+?),/g)]
    .map((m) => [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), m[5]]);
// Inside 4 px at the sides and bottom, 6 at the top: 240 x 100, 24 slots, bars 6 wide.
const day = Array(24).fill(null);
day[0] = 0; day[1] = 5; day[2] = 10;
assert.deepEqual(bars(day, [0, 23]), [
  [4, 104, 6, 2, 'icon-shown'],                              // a measured 0: its edge
  [14, 56, 6, 50, 'control-fill'], [14, 56, 6, 2, 'icon-shown'],
  [24, 6, 6, 100, 'icon-shown'],                             // the running hour
]);
// Feed-in hangs below the zero line with its edge at the bottom.
const signed = Array(24).fill(null);
signed[0] = -5; signed[1] = 5;
assert.deepEqual(bars(signed, [0, 23]), [[4, 56, 6, 50, 'control-fill'], [4, 104, 6, 2, 'icon-shown'], [14, 6, 6, 50, 'icon-shown']]);
// Daylight: only its hours, on the whole width; the running hour outside them marks none.
const light = bars(Array(24).fill(1), [8, 17]);
assert.equal(light.length, 20);
assert.deepEqual([light[0][0], light.at(-1)[0] + light.at(-1)[2]], [4, 244]);
assert.deepEqual(bars(Array(24).fill(null), [0, 23]), [], 'no hours, no bars');
assert.deepEqual([...context.hours(2, {daylight: [8, 17]})], [0, 23], 'mode 2 is the whole day');
assert.deepEqual([...context.hours(3, {daylight: [8, 17]})], [8, 17], 'mode 3 the daylight the panel sends');
assert.deepEqual([...context.hours(3, {})], [6, 19], 'and its fallback');
const energy = readRepoFile('src/types/energy/renderer.cpp');
for (const rule of ['floorf(width / float(slots) * 0.62f)', 'const int32_t min_h = std::max<int32_t>(2, edge);',
  'lroundf(max_v / span * static_cast<float>(height))']) assert.ok(energy.includes(rule), `the preview copies: ${rule}`);

// ---- The endpoint --------------------------------------------------------------
const payloads = [
  '{"entity_id":"sensor.a","hours":24,"range_start":1766703600,"period_minutes":5,"values":[1,2.5,null,"unavailable",-3e-1,NaN,1234567]}',
  '{"values": [ 1 , 2 ] }', '{"values":[]}', '{"entity_id":"sensor.a"}', '', '{"values":[1,2',
];
const answer = compileAndRun({label: 'Tile graph endpoint', harness: String.raw`
#include <cstdio>
#include <iostream>
#include <string>
#include "src/tiles/runtime/tile_graph_days.h"
#include "src/web/server/handlers/tile_graph_payload.h"
int main() {
  std::string line;
  while (std::getline(std::cin, line)) {
    std::string out = "x";
    const bool ok = tile_graph_payload::append_day(out, line.c_str(), 95);
    std::printf("%d %s\n", ok ? 1 : 0, out.c_str());
  }
  // The kept days are read without counting as used.
  tile_graph_days::keep("sensor.a", "{\"values\":[1]}", 10);
  tile_graph_days::want("sensor.b", 20);
  tile_graph_days::each_day(5000, [](const char* entity, const char* payload, uint32_t age_ms) {
    std::printf("day %s %u %s\n", entity, (unsigned)age_ms, payload);
  });
  std::printf("used %u\n", (unsigned)tile_graph_days::detail::find("sensor.a")->used_ms);
}
`, input: payloads.join('\n') + '\n'});
if (answer !== null) {
  const rows = answer.trimEnd().split('\n');
  assert.equal(rows[0], '1 x{"age":95,"range_start":1766703600,"period_minutes":5,"values":[1,2.5,null,null,-0.3,null,1.23457e+06]}');
  JSON.parse(rows[0].slice(3));
  assert.equal(rows[1], '1 x{"age":95,"values":[1,2]}');
  for (const i of [2, 3, 4, 5]) assert.equal(rows[i], '0 x', `nothing to draw: ${payloads[i]}`);
  assert.deepEqual(rows.slice(6), ['day sensor.a 4990 {"values":[1]}', 'used 10'], 'only entities with a day');
}
const handler = readRepoFile('src/web/server/handlers/web_admin_tile_graphs.cpp');
assert.match(readRepoFile('src/web/server/web_admin.cpp'),
  /server\.on\("\/api\/tile_graphs", HTTP_GET,\s*guarded\(\[this\]\(\) \{ this->handleGetTileGraphs\(\); \}\)\);/, 'behind the login');
assert.doesNotMatch(handler, /energy_request|request_history|publish/, 'reading never asks the Bridge');

// ---- The tile -------------------------------------------------------------------
const element = () => {
  const el = {dataset: {}, offsetWidth: 400, offsetHeight: 184, svg: null};
  el.querySelector = () => el.svg;
  el.insertAdjacentHTML = (where, html) => {
    assert.equal(where, 'afterbegin', 'below the header');
    assert.match(html, /class="tile-graph-svg"/);
    el.svg = {innerHTML: '', setAttribute() {}, remove() { el.svg = null; }};
  };
  return el;
};
context.setStore({clock, daylight: [8, 17], graphs: {'sensor.power': {range_start: DAY, period_minutes: 60, values: [1, 2, 3]}},
  energy: {consumption_total: day}});
let el = element();
context.setData(el, 1, 15, {sensor_entity: 'sensor.Power'}, true);
context.render(el);
assert.match(el.svg.innerHTML, /<path/, 'a graph, its entity in any case');
context.setData(el, 1, 0, {sensor_entity: 'sensor.power'}, false);
context.render(el);
assert.equal(el.svg, null, 'another look removes it');
el = element();
context.setData(el, 14, 2, {sensor_entity: 'consumption_total'}, true);
context.render(el);
assert.match(el.svg.innerHTML, /<rect/, 'bars');
context.setData(el, 14, 2, {sensor_entity: 'unknown_total'}, true);
context.render(el);
assert.equal(el.svg, null, 'a source without a day has an empty box, like the panel before its answer');

const bundle = readRepoFile('src/web/admin/bundle.json');
assert.ok(bundle.includes('"src/web/admin/tiles/graph-preview.js"'));
const layout = readRepoFile('src/web/admin/tiles/layout.js');
assert.match(layout, /setTileGraphData\(el, type, mode, layout, sensorGraph\);/);
assert.match(layout, /renderTileGraphPreview\(el\);/);
assert.match(readRepoFile('src/web/admin/tiles/grid-preview.js'), /applyIconDiscTint\(el\);\n\s*if \(typeof renderTileGraphPreview === 'function'\) renderTileGraphPreview\(el\);/);
assert.match(readRepoFile('src/web/admin/tiles/live-preview.js'), /layout\.sensor_entity = /);
assert.match(readRepoFile('src/web/server/render/web_admin_styles.cpp'), /--tile-graph-metrics:[\s\S]{0,400}\{energy_bars_room\(\), climate_layout::kOuterInset, GRID_CELL_W, GRID_GAP\}/);

console.log('Tile graph preview passed');
