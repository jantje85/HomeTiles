// A Sensor graph tile scoped to today (user 2026-11-27: the Energy page's
// "Solar today" graph showed the last 24 h, so the daily counter rose, fell to
// 0 at midnight and rose again; the Battery graph likewise showed yesterday).
// A new graph range "Today" (display mode 15, sensor_look::kGraphToday) keeps
// the buckets of the tile's 24 h history that start at or after local
// midnight, on an axis of the whole day: the line stops at now and the rest of
// the day stays empty. The 24 h graph (mode 2) stays as it was.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';

import {cppFunctionDefinitions} from '../../lib/cpp-source.mjs';
import {compileAndRun} from '../../lib/cpp-host.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// ---- The stored mode -------------------------------------------------------
const look = read('src/types/sensor/sensor_look.h');
assert.match(look, /\bkGraphToday = 15,/, 'Today is display mode 15, after the looks');
assert.ok(look.includes('inline constexpr uint8_t kLastLook = kTickRingHead;'), 'the looks end at 14');
// Modes 16 and 17 (the graph with gaps) follow it (test-sensor-graph-gaps.mjs).
assert.ok(look.includes('inline constexpr uint8_t kLastMode = kGraphTodayGaps;'), 'every stored mode up to 17');
assert.ok(look.includes('inline bool is_look(uint8_t mode) { return mode >= kLevelSide && mode <= kLastLook; }'),
  'Today is no look');
assert.match(look, /inline bool is_graph\(uint8_t mode\) \{\s*return mode == kGraph \|\| mode == kGraphToday \|\| mode == kGraphGaps \|\| mode == kGraphTodayGaps;\s*\}/,
  'both graph ranges are graphs, joined or with gaps');

// ---- The window of today's buckets ----------------------------------------
const windowOut = compileAndRun({label: 'Graph today window', harness: String.raw`
#include <cassert>
#include <cstdio>
#include "src/types/sensor/graph_today.h"
#include "src/types/sensor/sensor_look.h"
using graph_today::Window;
int main() {
  const int64_t day = 1795647600;  // a local midnight
  const int64_t next = day + 86400;
  Window w;
  // 288 buckets of 5 min ending at 13:00: 132 before midnight, 156 today.
  assert(graph_today::window(288, day + 13 * 3600 - 86400, 300, day, next, w));
  assert(w.first == 132 && w.lead == 0 && w.slots == 288);
  // Buckets not on the hour: the one starting 2 min before midnight is
  // yesterday's, the next one today's first slot.
  assert(graph_today::window(288, day - 11 * 3600 + 180, 300, day, next, w));
  assert(w.first == 132 && w.lead == 0);
  // A history starting after midnight leaves the first slots empty.
  assert(graph_today::window(10, day + 600, 300, day, next, w));
  assert(w.first == 0 && w.lead == 2);
  // Only yesterday: nothing of today.
  assert(graph_today::window(12, day - 3600, 300, day, next, w));
  assert(w.first == 12);
  // Daylight saving days: 23 and 25 hours.
  assert(graph_today::window(288, day, 300, day, day + 23 * 3600, w) && w.slots == 276);
  assert(graph_today::window(288, day, 300, day, day + 25 * 3600, w) && w.slots == 300);
  // Nothing to place.
  assert(!graph_today::window(0, day, 300, day, next, w));
  assert(!graph_today::window(288, day, 0, day, next, w));
  assert(!graph_today::window(288, day, 300, next, day, w));
  // An epoch read whole: a float would round it by minutes.
  int64_t at = 0;
  const char* json = "{\"entity_id\":\"sensor.x\",\"range_start\":1795647601,\"period_minutes\":5}";
  assert(graph_today::int_field(json, (int)strlen(json), "range_start", at) && at == 1795647601);
  assert(!graph_today::int_field(json, (int)strlen(json), "range_end", at));
  // Today is no look, both ranges are graphs.
  assert(!sensor_look::is_look(sensor_look::kGraphToday) && sensor_look::is_look(sensor_look::kTickRingHead));
  assert(sensor_look::is_graph(2) && sensor_look::is_graph(15) && !sensor_look::is_graph(0) && !sensor_look::is_graph(3));
  std::puts("ok");
  return 0;
}
`});
if (windowOut !== null) assert.equal(windowOut.trim(), 'ok');

// ---- The tile draws today only ---------------------------------------------
const renderer = read('src/tiles/runtime/tile_renderer.cpp');
const fn = (name) => {
  const found = cppFunctionDefinitions(renderer).find((f) => f.name === name);
  assert.ok(found, name);
  return found.source;
};
const harness = String.raw`
#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>
#include <math.h>
#include "src/core/json_scan.h"
#include "src/types/sensor/graph_today.h"
#include "src/types/sensor/sensor_look.h"
#include "src/types/sensor/graph_gaps.h"
#include "src/tiles/runtime/tile_graph_days.h"

struct String {
  std::string text;
  String() = default;
  String(const char* value) : text(value ? value : "") {}
  String(const std::string& value) : text(value) {}
  String operator+(const char* other) const { return String(text + other); }
  String operator+(const String& other) const { return String(text + other.text); }
  int indexOf(const String& what, int from = 0) const {
    const size_t at = text.find(what.text, static_cast<size_t>(from));
    return at == std::string::npos ? -1 : static_cast<int>(at);
  }
  int indexOf(char what, int from = 0) const {
    const size_t at = text.find(what, static_cast<size_t>(from < 0 ? 0 : from));
    return at == std::string::npos ? -1 : static_cast<int>(at);
  }
  String substring(int from, int to) const { return String(text.substr(from, to - from)); }
  void trim() {
    const size_t first = text.find_first_not_of(" \t\r\n");
    const size_t last = text.find_last_not_of(" \t\r\n");
    text = first == std::string::npos ? "" : text.substr(first, last - first + 1);
  }
  size_t length() const { return text.size(); }
  const char* c_str() const { return text.c_str(); }
  bool equalsIgnoreCase(const String& other) const {
    return text.size() == other.text.size() &&
           std::equal(text.begin(), text.end(), other.text.begin(),
                      [](char a, char b) { return std::tolower(a) == std::tolower(b); });
  }
};
struct { template <class... T> void printf(const char*, T...) {} } Serial;

typedef int32_t lv_coord_t;
constexpr int32_t LV_CHART_POINT_NONE = INT32_MAX;
constexpr int LV_CHART_AXIS_PRIMARY_Y = 0;
struct lv_obj_t { std::vector<int32_t> points; int32_t ymin = 0, ymax = 0; };
struct lv_chart_series_t {};
int32_t lv_obj_get_content_width(lv_obj_t*) { return 400; }
void lv_chart_set_point_count(lv_obj_t* chart, uint16_t count) { chart->points.assign(count, LV_CHART_POINT_NONE); }
void lv_chart_set_value_by_id(lv_obj_t* chart, lv_chart_series_t*, uint16_t id, int32_t value) { chart->points[id] = value; }
void lv_chart_set_range(lv_obj_t* chart, int, int32_t lo, int32_t hi) { chart->ymin = lo; chart->ymax = hi; }
void lv_chart_refresh(lv_obj_t*) {}

constexpr int TILE_SENSOR = 1;
constexpr int TILES_PER_GRID = 2;
struct Tile { int type = 0; uint8_t sensor_display_mode = 0; String sensor_entity; };
struct TileGridConfig { Tile tiles[TILES_PER_GRID]; };
struct { TileGridConfig grid; const TileGridConfig& getActiveGrid() const { return grid; } } tileConfig;
struct SensorTileWidgets { lv_obj_t* chart = nullptr; lv_chart_series_t* series = nullptr; };
uint32_t now_ms = 600000;
uint32_t millis() { return now_ms; }
SensorTileWidgets sensors[TILES_PER_GRID];
SensorTileWidgets* g_tab0_sensors = sensors;
SensorTileWidgets* g_screensaver_sensors = nullptr;
const TileGridConfig* image_screensaver_tile_grid() { return nullptr; }

// The panel's clock: 13:00 on a day starting at a local midnight.
const int64_t kDay = 1795647600;
bool clock_known = true;
static bool tile_graph_local_day(int64_t& now, int64_t& day_start, int64_t& day_end) {
  now = kDay + 13 * 3600;
  day_start = kDay;
  day_end = kDay + 86400;
  return clock_known;
}

${fn('extract_json_string_field')}
${fn('extract_json_number_field')}
#pragma GCC diagnostic ignored "-Wunused-parameter"
${renderer.match(/constexpr uint32_t kTileGraphClockWaitMs = [^;]*;/)?.[0] ?? ''}
${fn('keep_tile_graph_day')}
${fn('fill_tile_graphs')}
${fn('apply_tile_graph_history')}

// 288 buckets of 5 min ending at 13:00: yesterday's counter stood at 5000,
// today's rises 0, 1, 2, ... from midnight.
static std::string payload(bool with_start) {
  std::string json = "{\"entity_id\":\"sensor.solar\",\"hours\":24,\"period_minutes\":5,";
  if (with_start) json += "\"range_start\":" + std::to_string(kDay + 13 * 3600 - 86400) + ",";
  json += "\"values\":[";
  for (int i = 0; i < 288; ++i) {
    if (i) json += ",";
    json += std::to_string(i < 132 ? 5000 : i - 132);
  }
  return json + "]}";
}

static void report(const char* name, const lv_obj_t& chart) {
  size_t shown = 0, last = 0;
  bool yesterday = false;
  for (size_t i = 0; i < chart.points.size(); ++i) {
    if (chart.points[i] == LV_CHART_POINT_NONE) continue;
    ++shown;
    last = i;
    if (chart.points[i] >= 5000) yesterday = true;
  }
  std::printf("%s %zu %zu %zu %d %d %d %d\n", name, chart.points.size(), shown, last, (int)chart.points[0],
              yesterday ? 1 : 0, (int)chart.ymin, (int)chart.ymax);
}

int main() {
  lv_obj_t today_chart, day_chart;
  lv_chart_series_t a, b;
  tileConfig.grid.tiles[0] = {TILE_SENSOR, sensor_look::kGraphToday, "sensor.solar"};
  tileConfig.grid.tiles[1] = {TILE_SENSOR, sensor_look::kGraph, "sensor.solar"};
  sensors[0] = {&today_chart, &a};
  sensors[1] = {&day_chart, &b};
  apply_tile_graph_history(nullptr, payload(true).c_str());
  report("today", today_chart);
  report("day", day_chart);
  apply_tile_graph_history(nullptr, payload(false).c_str());
  report("nostart", today_chart);
  clock_known = false;
  apply_tile_graph_history(nullptr, payload(true).c_str());
  report("noclock", today_chart);
  // Right after a start the history can come before the clock (v0.9.12,
  // 2026-12-26: three graphs lay over the whole width for five minutes): a
  // Today graph stays empty and takes the kept day once the clock is there.
  lv_obj_t early_today, early_day;
  sensors[0].chart = &early_today;
  sensors[1].chart = &early_day;
  now_ms = 9000;
  apply_tile_graph_history(nullptr, payload(true).c_str());
  std::printf("early %zu %zu\n", early_today.points.size(), early_day.points.size());
  clock_known = true;
  uint32_t age = 0;
  apply_tile_graph_history(nullptr, tile_graph_days::day("sensor.solar", now_ms, age));
  report("ready", early_today);
  return 0;
}
`;
const output = compileAndRun({label: 'Sensor graph today', harness});
if (output !== null) {
  const rows = Object.fromEntries(output.trim().split('\n').map((line) => {
    const [key, ...rest] = line.trim().split(' ');
    return [key, rest.map(Number)];
  }));
  // 100 points (one per 4 px of 400) for the whole day; 00:00-13:00 is
  // 156 of 288 buckets, the first 55 points; the rest of the day is empty.
  // The line starts at midnight's 0, yesterday's 5000 is gone, the range is
  // today's.
  const [count, shown, last, first, yesterday, ymin, ymax] = rows.today;
  assert.equal(count, 100, 'a point per 4 px over the whole day');
  assert.equal(shown, 55, 'midnight to now');
  assert.equal(last, 54, 'the line stops at now, the rest of the day stays empty');
  assert.equal(first, 1, 'the line starts at midnight');
  assert.equal(yesterday, 0, "yesterday's values are gone");
  assert.ok(ymin >= 0 && ymax <= 160, `today's range (${ymin}..${ymax})`);
  // The 24 h graph keeps yesterday.
  assert.deepEqual(rows.day.slice(0, 3), [100, 100, 99], 'the 24 h graph is unchanged');
  assert.equal(rows.day[4], 1, 'the 24 h graph still shows yesterday');
  // Without range_start the history ends at now.
  assert.deepEqual(rows.nostart, rows.today, 'an answer without range_start ends at now');
  // Without the clock the tile shows its 24 h.
  assert.deepEqual(rows.noclock.slice(0, 3), [100, 100, 99], 'no clock: the 24 h');
  assert.deepEqual(rows.early, [0, 100], 'right after a start: no 24 h drawn as today, the 24 h tile as ever');
  assert.deepEqual(rows.ready, rows.today, 'the kept day once the clock is there');
}
assert.match(renderer, /static bool tile_graph_local_day\(int64_t& now, int64_t& day_start, int64_t& day_end\)/,
  'the panel clock gives the local day');
assert.match(fn('tile_graph_slot'), /sensor_look::is_graph\(tile->sensor_display_mode\)/, 'Today graphs are refreshed too');
assert.match(fn('fill_tile_graphs'), /if \(!sensor_look::is_graph\(tile\.sensor_display_mode\)\) continue;/,
  'both graph ranges take the day');
assert.match(read('src/types/sensor/renderer.cpp'), /const bool graph_enabled = sensor_look::is_graph\(display_mode\);/,
  'the tile draws a graph box for both ranges');

// ---- Web Admin: the graph's range ------------------------------------------
const html = read('src/types/sensor/web_html.cpp');
assert.match(html, /const SwitchChoice spans\[\] = \{\{"0", tr\.sensor_graph_last_day\}, \{"1", tr\.sensor_graph_today\}\};\s*append_switch_choice\(html, tab_id, "sensor_span", tr\.sensor_graph_span, spans, 2\);/,
  'a Range choice: Last 24 h or Today');
const editor = read('src/types/sensor/admin-editor.js');
assert.ok(editor.includes("const SENSOR_LAYOUT_FIELDS = ['sensor_layout', 'sensor_form', 'sensor_orientation', 'sensor_ring', 'sensor_place', 'sensor_span', 'sensor_gaps'];"),
  'the range is one of the choices');
assert.ok(editor.includes("row('sensor_span', graph);"), 'the range only with the graph');
const ctx = {Number, Object, String, Array};
vm.createContext(ctx);
vm.runInContext(editor.slice(editor.indexOf('  function sensorModeFromChoices'), editor.indexOf('  // Shows a stored mode in the choices')) +
  '\nthis.toMode = sensorModeFromChoices; this.toChoices = sensorChoicesFromMode;', ctx);
assert.equal(ctx.toMode({layout: 1, span: 1}), 15, 'graph + Today = 15');
assert.equal(ctx.toMode({layout: 1, span: 0}), 2, 'graph + Last 24 h = 2');
assert.equal(ctx.toChoices(15).layout, 1);
assert.equal(ctx.toChoices(15).span, 1);
assert.equal(ctx.toChoices(2).span, 0);
for (let mode = 0; mode <= 17; ++mode) assert.equal(ctx.toMode(ctx.toChoices(mode)), mode, `mode ${mode} round trip`);
// The preview treats both ranges as the graph.
assert.match(read('src/web/admin/tiles/live-preview.js'), /const sensorGraph = type === '1' && \(\['2', '15', '16', '17'\]\.includes\(sensorMode\) \|\|/);
assert.match(read('src/web/admin/tiles/layout.js'),
  /const sensorGraph = \(\(Number\(type\) === 1 && \[2, 15, 16, 17\]\.includes\(Number\(mode\)\)\) \|\| \(Number\(type\) === 14 && \(Number\(mode\) === 2 \|\| Number\(mode\) === 3\)\)\) && !halfHeight;/);

// Texts in all 8 languages, appended after the Energy summary's; the Energy
// tile's Daylight (2026-11-27) follows them.
const i18nH = read('src/core/i18n/i18n.h');
assert.match(i18nH, /const char\* energy_summary_saved;(?:\s*\/\/[^\n]*)*\s*const char\* sensor_graph_span;\s*const char\* sensor_graph_last_day;\s*const char\* sensor_graph_today;\s*(?:\/\/[^\n]*\s*)*const char\* energy_bars_daylight;\s*(?:\/\/[^\n]*\s*)*const char\* sensor_graph_no_value;/);
const i18n = read('src/core/i18n/i18n.cpp');
const expected = {
  De: ['Zeitraum', 'Letzte 24 h', 'Heute'], En: ['Range', 'Last 24 h', 'Today'],
  Fr: ['Période', 'Dernières 24 h', "Aujourd'hui"], Pl: ['Zakres', 'Ostatnie 24 h', 'Dzisiaj'],
  Cs: ['Rozsah', 'Posledních 24 h', 'Dnes'], Es: ['Periodo', 'Últimas 24 h', 'Hoy'],
  Sk: ['Rozsah', 'Posledných 24 h', 'Dnes'], Ru: ['Период', 'Последние 24 ч', 'Сегодня'],
  It: ['Intervallo', 'Ultime 24 h', 'Oggi'],
};
for (const [lang, words] of Object.entries(expected)) {
  const start = i18n.indexOf(`static const Strings kStrings${lang} = {`);
  assert.ok(start >= 0, lang);
  const table = i18n.slice(start, i18n.indexOf('\n};', start));
  const texts = [...table.matchAll(/^\s*"((?:[^"\\]|\\.)*)",\s*$/gm)].map((m) => m[1]);
  // Daylight, the three gap texts and upstream's 40 newer ones follow (v0.9.12).
  assert.deepEqual(texts.slice(-47, -44), words, `${lang}: the range texts, then Daylight and the gap texts`);
}

console.log('Sensor graph today: yesterday dropped, the day axis, the Range choice');
