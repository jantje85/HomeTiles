// A Sensor graph can show the hours without a value as a gap (user
// 2026-11-28: the Climate page's Flow graph, a sensor that is unavailable while
// the heat pump makes hot water or stands still, drew those hours as a flat
// line at the last flow temperature). The Bridge sends an empty bucket both
// for "no value" and, from state changes, for "no change"; with statistics
// (buckets of 5 minutes or more) an empty bucket means no value, except the
// newest minutes the Recorder has not compiled yet. So with Gap, every empty
// bucket stays empty (a heat pump cycling 6 minutes on, 12 off leaves single
// empty 5-minute buckets, user 2026-11-30), except empty buckets within the
// newest 10 minutes, which keep the value before them. The popup's 1H and 6H
// (minute buckets from state changes) take their gaps from its 24H. Join
// stays the default and fills as before. Display modes 16 (last 24 h) and 17
// (today) are the graph with Gap.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';

import {cppFunctionDefinitions} from '../../lib/cpp-source.mjs';
import {compileAndRun} from '../../lib/cpp-host.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// ---- The stored modes ------------------------------------------------------
const look = read('src/types/sensor/sensor_look.h');
assert.match(look, /\bkGraphGaps = 16,/, 'the 24 h graph with Gap is mode 16');
assert.match(look, /\bkGraphTodayGaps = 17,/, 'the Today graph with Gap is mode 17');
assert.ok(look.includes('inline constexpr uint8_t kLastMode = kGraphTodayGaps;'), 'every stored mode up to 17');

const harness = String.raw`
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <vector>
#include "src/types/sensor/sensor_look.h"
#include "src/types/sensor/graph_gaps.h"

static void print(const char* key, std::vector<float> v) {
  std::printf("%s", key);
  for (float x : v) {
    if (std::isfinite(x)) std::printf(" %g", x);
    else std::printf(" -");
  }
  std::printf("\n");
}

int main() {
  using namespace sensor_look;
  std::printf("modes %d %d %d %d %d\n", is_graph(kGraph), is_graph(kGraphToday), is_graph(kGraphGaps),
              is_graph(kGraphTodayGaps), is_graph(kTickRingHead));
  std::printf("today %d %d %d %d\n", graph_today(kGraph), graph_today(kGraphToday), graph_today(kGraphGaps),
              graph_today(kGraphTodayGaps));
  std::printf("gaps %d %d %d %d\n", leaves_gaps(kGraph), leaves_gaps(kGraphToday), leaves_gaps(kGraphGaps),
              leaves_gaps(kGraphTodayGaps));
  std::printf("make %d %d %d %d\n", graph_mode(false, false), graph_mode(true, false), graph_mode(false, true),
              graph_mode(true, true));
  std::printf("looks %d %d\n", is_look(kGraphGaps), is_look(kGraphTodayGaps));

  const float n = NAN;
  // 5-minute buckets: an empty start, a 15-minute gap, a 10-minute gap, a
  // 5-minute gap, and the newest 10 minutes without a compiled statistic.
  const std::vector<float> day = {n, n, 1, 2, n, n, n, 3, n, n, 4, n, 5, n, n};
  std::vector<float> v = day;
  graph_gaps::fill(v, 300, false);
  print("join", v);
  v = day;
  graph_gaps::fill(v, 300, true);
  print("gap", v);
  // A long gap at the end: the sensor is unavailable now.
  v = {1, 2, n, n, n, n};
  graph_gaps::fill(v, 300, true);
  print("gap_end", v);
  // Hourly buckets (7D, 30D): one empty hour is a gap.
  v = {1, n, 2};
  graph_gaps::fill(v, 3600, true);
  print("gap_hour", v);
  // Minute buckets come from state changes: an empty one means no change.
  v = {n, 1, n, n, n, n, n, n, n, n, n, n, n, n, 2, n};
  graph_gaps::fill(v, 60, true);
  print("gap_minutes", v);
  // Nothing at all.
  v = {n, n};
  graph_gaps::fill(v, 300, true);
  print("empty", v);

  // The popup's 1H and 6H (minute buckets from state changes) take their
  // gaps from its 24H (5-minute statistics, filled with Gap): a minute in a
  // 5-minute period without a value is a gap. 24H: 00:00-00:40, a value
  // until 00:15, none 00:15-00:30, a value again from 00:30.
  const std::vector<float> stats = {1, 1, 1, n, n, n, 2, 2};
  std::vector<uint8_t> mask;
  graph_gaps::value_mask(stats, 300, mask);
  std::printf("mask");
  for (uint8_t m : mask) std::printf(" %d", m);
  std::printf("\n");
  // Minutes 00:10-00:35, joined from state changes.
  v = std::vector<float>(26, 5);
  graph_gaps::apply_mask(v, 600, 60, mask, 0, 300);
  print("minutes", v);
  // Minutes beyond the 24H's end (newer than it) and before its start stay.
  v = std::vector<float>(4, 7);
  graph_gaps::apply_mask(v, 2400 - 120, 60, mask, 0, 300);
  print("newer", v);
  v = std::vector<float>(3, 7);
  graph_gaps::apply_mask(v, -180, 60, mask, 0, 300);
  print("older", v);
  // No 24H yet: nothing changes.
  v = std::vector<float>(3, 7);
  graph_gaps::apply_mask(v, 600, 60, std::vector<uint8_t>(), 0, 300);
  print("nomask", v);
  return 0;
}
`;
const output = compileAndRun({label: 'Sensor graph gaps', harness});
if (output !== null) {
  const rows = Object.fromEntries(output.trim().split('\n').map((line) => {
    const [key, ...rest] = line.trim().split(' ');
    return [key, rest];
  }));
  assert.deepEqual(rows.modes, ['1', '1', '1', '1', '0'], 'modes 2, 15, 16 and 17 are graphs');
  assert.deepEqual(rows.today, ['0', '1', '0', '1'], 'modes 15 and 17 are today');
  assert.deepEqual(rows.gaps, ['0', '0', '1', '1'], 'modes 16 and 17 keep gaps');
  assert.deepEqual(rows.make, ['2', '15', '16', '17'], 'range and gaps make the mode');
  assert.deepEqual(rows.looks, ['0', '0'], 'the gap modes are no looks');
  assert.deepEqual(rows.join, ['1', '1', '1', '2', '2', '2', '2', '3', '3', '3', '4', '4', '5', '5', '5'],
    'Join: as before, every empty bucket takes a value');
  assert.deepEqual(rows.gap, ['-', '-', '1', '2', '-', '-', '-', '3', '-', '-', '4', '-', '5', '5', '5'],
    'Gap: every empty bucket stays empty, except the newest 10 minutes');
  assert.deepEqual(rows.gap_end, ['1', '2', '-', '-', '-', '-'], 'Gap: unavailable now ends the line');
  assert.deepEqual(rows.gap_hour, ['1', '-', '2'], 'Gap: an empty hour is a gap');
  assert.deepEqual(rows.gap_minutes, ['1', '1', '1', '1', '1', '1', '1', '1', '1', '1', '1', '1', '1', '1', '2', '2'],
    'minute buckets (state changes) stay joined');
  assert.deepEqual(rows.empty, ['-', '-'], 'nothing stays nothing');
  assert.deepEqual(rows.mask, ['1', '1', '1', '0', '0', '0', '1', '1'], 'the 24H periods with a value (after Gap)');
  // 00:10-00:14 value, 00:15-00:29 gap, 00:30-00:35 value.
  assert.deepEqual(rows.minutes, [...Array(5).fill('5'), ...Array(15).fill('-'), ...Array(6).fill('5')],
    '1H/6H: the minutes of a period without a value are a gap');
  assert.deepEqual(rows.newer, ['7', '7', '7', '7'], 'minutes newer than the 24H stay joined');
  assert.deepEqual(rows.older, ['7', '7', '7'], 'minutes older than the 24H stay joined');
  assert.deepEqual(rows.nomask, ['7', '7', '7'], 'without a 24H nothing changes');
}

// ---- The tile and the popup use it ----------------------------------------
const renderer = read('src/tiles/runtime/tile_renderer.cpp');
const fn = (source, name) => {
  const found = cppFunctionDefinitions(source).find((f) => f.name === name);
  assert.ok(found, name);
  return found.source;
};
const apply = fn(renderer, 'fill_tile_graphs');
assert.match(apply, /graph_gaps::fill\(values, [a-z_]+, sensor_look::leaves_gaps\(tile\.sensor_display_mode\)\);/,
  'the tile fills by its mode');
assert.match(apply, /sensor_look::graph_today\(tile\.sensor_display_mode\)/, 'both Today modes lie on the day');
assert.ok(!apply.includes('== sensor_look::kGraphToday'), 'no check on mode 15 alone');
const sensorRenderer = read('src/types/sensor/renderer.cpp');
assert.match(sensorRenderer, /data->today = sensor_look::graph_today\(tile\.sensor_display_mode\);/,
  'both Today modes open the popup on today');
assert.match(sensorRenderer, /data->gaps = sensor_look::leaves_gaps\(tile\.sensor_display_mode\);/,
  'the popup keeps the tile\'s gaps');
assert.match(sensorRenderer, /init\.gaps = data->gaps;/);
assert.match(read('src/ui/popups/sensor/sensor_popup.h'), /bool gaps = false;/);
const popup = read('src/ui/popups/sensor/sensor_popup.cpp');
assert.match(popup, /graph_gaps::fill\(plot_values, period_s, ctx->gaps\);/, 'the popup fills like its tile');
assert.match(popup, /ctx->gaps = !init\.editable && init\.gaps;/);
// The 24H keeps its periods with a value; 1H and 6H take their gaps from it.
assert.match(popup, /graph_gaps::value_mask\(plot_values, period_s, ctx->gap_mask\);/, 'the 24H answer keeps the mask');
assert.match(popup, /PsVector<uint8_t> gap_mask;/, 'the mask lives in PSRAM');
assert.match(popup, /graph_gaps::apply_mask\(plot_values, [^;]*ctx->gap_mask, ctx->gap_mask_start, ctx->gap_mask_period_s\);/,
  'the minute views take their gaps from it');

// ---- Web Admin: the choice --------------------------------------------------
const html = read('src/types/sensor/web_html.cpp');
assert.match(html, /const SwitchChoice gaps\[\] = \{\{"0", tr\.sensor_graph_join\}, \{"1", tr\.sensor_graph_gap\}\};\s*append_switch_choice\(html, tab_id, "sensor_gaps", tr\.sensor_graph_no_value, gaps, 2\);/,
  'a choice for the hours without a value: Join or Gap');
const editor = read('src/types/sensor/admin-editor.js');
assert.ok(editor.includes("'sensor_span', 'sensor_gaps'];"), 'the gaps are one of the choices');
assert.ok(editor.includes("row('sensor_gaps', graph);"), 'the gaps only with the graph');
const ctx = {Number, Object, String, Array};
vm.createContext(ctx);
vm.runInContext(editor.slice(editor.indexOf('  function sensorModeFromChoices'), editor.indexOf('  // Shows a stored mode in the choices')) +
  '\nthis.toMode = sensorModeFromChoices; this.toChoices = sensorChoicesFromMode;', ctx);
assert.equal(ctx.toMode({layout: 1, span: 0, gaps: 1}), 16, 'graph + Last 24 h + Gap = 16');
assert.equal(ctx.toMode({layout: 1, span: 1, gaps: 1}), 17, 'graph + Today + Gap = 17');
assert.equal(ctx.toMode({layout: 1, span: 1, gaps: 0}), 15, 'graph + Today + Join = 15');
assert.equal(ctx.toMode({layout: 2, gaps: 1}), 3, 'the gaps belong to the graph alone');
for (let mode = 0; mode <= 17; ++mode) assert.equal(ctx.toMode(ctx.toChoices(mode)), mode, `mode ${mode} round trip`);
assert.equal(ctx.toChoices(17).gaps, 1);
assert.equal(ctx.toChoices(2).gaps, 0);
// The preview and the layout treat every graph mode as the graph.
assert.match(read('src/web/admin/tiles/live-preview.js'),
  /const sensorGraph = type === '1' && \(\['2', '15', '16', '17'\]\.includes\(sensorMode\) \|\|/);
assert.match(read('src/web/admin/tiles/layout.js'),
  /\(Number\(type\) === 1 && \[2, 15, 16, 17\]\.includes\(Number\(mode\)\)\)/);

// Texts in all 8 languages, after the Energy tile's Daylight.
const i18nH = read('src/core/i18n/i18n.h');
assert.match(i18nH, /const char\* energy_bars_daylight;(?:\s*\/\/[^\n]*)*\s*const char\* sensor_graph_no_value;\s*const char\* sensor_graph_join;\s*const char\* sensor_graph_gap;/);
const i18n = read('src/core/i18n/i18n.cpp');
const expected = {
  De: ['Ohne Wert', 'Verbinden', 'Lücke'], En: ['No value', 'Join', 'Gap'],
  Fr: ['Sans valeur', 'Relier', 'Trou'], Pl: ['Brak wartości', 'Połącz', 'Przerwa'],
  Cs: ['Bez hodnoty', 'Spojit', 'Mezera'], Es: ['Sin valor', 'Unir', 'Hueco'],
  Sk: ['Bez hodnoty', 'Spojiť', 'Medzera'], Ru: ['Нет значения', 'Соединить', 'Разрыв'],
  It: ['Senza valore', 'Unisci', 'Vuoto'],
};
for (const [lang, words] of Object.entries(expected)) {
  const start = i18n.indexOf(`static const Strings kStrings${lang} = {`);
  assert.ok(start >= 0, lang);
  const table = i18n.slice(start, i18n.indexOf('\n};', start));
  const texts = [...table.matchAll(/^\s*"((?:[^"\\]|\\.)*)",\s*$/gm)].map((m) => m[1]);
  // The last of this fork's texts; upstream's 40 newer ones follow (v0.9.12).
  const at = texts.indexOf(words[0]);
  assert.deepEqual(texts.slice(at, at + 3), words, `${lang}: the gap texts in order`);
  assert.equal(texts.length - at - 3, 40, `${lang}: before upstream's newer texts`);
}

console.log('Sensor graph gaps: Gap keeps hours without a value empty, Join fills as before');
