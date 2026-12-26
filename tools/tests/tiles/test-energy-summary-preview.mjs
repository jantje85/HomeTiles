// The Energy summary in the Web Admin preview (user 2026-12-26: the panel
// showed the tile, the Web Admin an empty card). The preview reads the same
// state text and shows the same figures as the panel: this test runs the
// panel's model (summary_model.h) and the preview's (admin.js) on the same
// texts and compares every figure.
import assert from 'node:assert/strict';
import vm from 'node:vm';

import {compileAndRun} from '../../lib/cpp-host.mjs';
import {readRepoFile} from '../../lib/admin-source.mjs';

const admin = readRepoFile('src/types/energy_summary/admin.js');
const I18N = {cameFrom: 'Came from', wentTo: 'Went to', costToday: 'Cost today', total: 'Total', solar: 'Solar',
  battery: 'Battery', grid: 'Grid', house: 'House', heatPump: 'Heat pump', gridSold: 'Grid <sold>', bought: 'Bought',
  sold: 'Sold', paid: 'Paid per kWh', market: 'market avg', saved: 'Saved'};
const LAYOUT = {padH: 20, padV: 16, gap: 24, space8: 8, space6: 6, space4: 4, line16: 21, line20: 27, line40: 51};
const context = {Math, Number, String, Array, Object, parseFloat, ENERGY_SUMMARY_I18N: I18N, ENERGY_SUMMARY_LAYOUT: LAYOUT,
  document: undefined, panelLight: () => false,
  escapeHtml: (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;')};
vm.createContext(context);
vm.runInContext(`${admin}
this.parse = energySummaryParse; this.figures = energySummaryFigures; this.html = energySummaryHtml;
this.layout = energySummaryLayout; this.apply = applyEnergySummaryPreview;`, context);

// ---- The same figures as the panel's model ---------------------------------
const TEXTS = [
  'v1|1.25,7.20,13.96|12.12,9.00,1.20,0.05|3.07,0.00,0.2297,1.16',
  'v1|18.4,3.1,0.6|9.7,4.2,5.0,3.2|0.14,1.01,0.231,5.43',
  'v1|0,0,0|0,0,0,0|0,0,0.2,0',
  'v1|1.25,,13.96|12.12,,1.20,0.05|3.07,,,-1.16',
  'v1|,,|,,,|,,,',
  'v1|0.001,0.002,0.004|0.001,0,0,0.002|0.001,0.4,0.0004,-0.001',
  'v1|1e1,2,3|1,2,3,4|1,2,3,4',
  // Not a summary: every value missing.
  '', 'unavailable', 'v2|1,2,3|1,2,3,4|1,2,3,4', 'v1|1,2|1,2,3,4|1,2,3,4', 'v1|1,2,3|1,2,3|1,2,3,4',
  'v1|1,2,3|1,2,3,4|1,2,3', 'v1|1,2,3|1,2,3,4|1,2,3,4|5', 'v1|1,2,x|1,2,3,4|1,2,3,4', 'v1|1,2,3,4|1,2,3,4|1,2,3,4',
  'v1|1 ,2,3|1,2,3,4|1,2,3,4', `v1|1,2,3|1,2,3,4|1,2,3,${'4'.repeat(250)}`,
];
const output = compileAndRun({label: 'Energy summary preview figures', harness: String.raw`
#include <cstdio>
#include <iostream>
#include <string>
#include "src/types/energy_summary/summary_model.h"
using namespace energy_summary;
static void eur(bool has, float v, int decimals, bool plus) {
  char text[24];
  if (!has || format_eur(v, decimals, plus, text, sizeof(text)) < 0) std::printf("|-");
  else std::printf("|%s", text);
}
static void column(const Value* values, int n) {
  const float sum = total(values, n);
  for (int i = 0; i < n; ++i) {
    if (values[i].has) std::printf("|%.1f %d", (double)values[i].v, share_pct(values[i], sum));
    else std::printf("|- %d", share_pct(values[i], sum));
  }
  std::printf("|%.1f", (double)sum);
}
int main() {
  std::string line;
  while (std::getline(std::cin, line)) {
    Summary s;
    std::printf("%d", parse(line.c_str(), s) ? 1 : 0);
    column(s.came, 3);
    column(s.went, 4);
    float v = 0;
    bool ok = net_cost(s, v);
    eur(ok, v, 2, false);
    eur(s.bought_eur.has, s.bought_eur.v, 2, false);
    eur(s.sold_eur.has, s.sold_eur.v, 2, true);
    ok = paid_per_kwh(s, v);
    eur(ok, v, 3, false);
    eur(s.market.has, s.market.v, 3, false);
    eur(s.saved.has, s.saved.v, 2, false);
    std::printf("\n");
  }
}
`, input: TEXTS.join('\n') + '\n'});
const MISSING = '–';
const row = (text) => {
  const figures = context.figures(text);
  const cell = (value) => value === MISSING ? '-' : value;
  const column = (side) => [...side.rows.map((r) => `${cell(r.value)} ${r.share}`), side.sum];
  return [context.parse(text) ? '1' : '0', ...column(figures.came), ...column(figures.went), cell(figures.net),
    cell(figures.bought), cell(figures.sold), cell(figures.paid), cell(figures.market), cell(figures.saved)].join('|');
};
if (output !== null) {
  output.trimEnd().split('\n').forEach((line, i) => assert.equal(row(TEXTS[i]), line, `the panel's figures: ${TEXTS[i]}`));
}
// Without a compiler the preview's own figures still hold.
assert.equal(row(TEXTS[0]), '1|1.2 6|7.2 32|14.0 62|22.4|12.1 54|9.0 40|1.2 5|0.1 0|22.4|€3.07|€3.07|€0.00|€0.220|€0.230|€1.16');

// ---- The panel's places (renderer.cpp render_energy_summary_tile) -----------
const renderer = readRepoFile('src/types/energy_summary/renderer.cpp');
for (const rule of ['const int col_w = (width - 2 * gap) * 10 / 32;', 'const int pct_w = width / 6 > 40 ? width / 6 : 40;',
  'const int value_w = width * 3 / 10;', 'const int name_w = width - value_w - pct_w - 6;',
  'const int value_w = i == 3 ? money_w * 2 / 5 : money_w * 3 / 5;', 'const int money_line = (height - money_top) / 4;']) {
  assert.ok(renderer.includes(rule), `the preview copies: ${rule}`);
}
const l = context.layout(900, 360);
// width 860, height 328: columns (860 - 48) * 10 / 32 = 253, money 306.
assert.deepEqual([l.colW, l.moneyW, l.x1, l.x2, l.width, l.height], [253, 306, 277, 554, 860, 328]);
// Head and total 21 + 8, rows (328 - 58) / 4 = 67.
assert.deepEqual([l.headH, l.rowH, l.totalY], [29, 67, 307]);
assert.deepEqual([l.moneyTop, l.moneyLine], [86, 60]);
assert.equal(context.layout(900, 120).rowH, 35, 'a low tile keeps a row as high as its text and bar');

// ---- The markup ---------------------------------------------------------------
const html = context.html(TEXTS[1], 900, 360, false);
for (const text of ['Came from', 'Went to', 'Cost today', '18.4', '3.1', 'Total  22.1 kWh', '0.6 kWh  €0.14', '3.2 kWh  +€1.01',
  '-€0.87', '€0.233', 'market avg €0.231', '€5.43', 'Grid &lt;sold>']) {
  assert.ok(html.includes(`>${text}<`), `shows ${text}`);
}
assert.ok(!html.includes('<sold>'), 'texts are escaped');
for (const color of ['EF9F27', '1D9E75', '378ADD', '7F77DD', 'D85A30', '43A047', '8C8C8C']) {
  assert.ok(renderer.includes(`0x${color}`) && html.includes(`#${color}`), `the panel's ${color}`);
}
assert.ok(context.html(TEXTS[1], 900, 360, true).includes('#6E6E6E'), 'the light theme has its own grey');
const missing = context.html('unavailable', 900, 360, false);
assert.ok(!/NaN|undefined|null/.test(missing) && missing.includes(`>Total  ${MISSING}<`) && !missing.includes('%<'),
  'unavailable: dashes, no shares');

// ---- Where it is used -----------------------------------------------------------
for (const file of ['src/web/admin/tiles/grid-preview.js', 'src/web/admin/tiles/live-preview.js']) {
  assert.match(readRepoFile(file), /applyEnergySummaryPreview\(/, `${file} draws it`);
}
const registry = readRepoFile('src/types/types_registry.cpp');
assert.match(registry, /append_energy_summary_fields_wrapper,\s*append_no_scripts,\s*append_energy_summary_scripts/);
// The panel's own translated texts (AGENTS.md section 3).
const scripts = readRepoFile('src/types/energy_summary/web_scripts.cpp');
for (const key of Object.keys(I18N)) assert.match(scripts, new RegExp(`\\{"${key}", tr\\.energy_summary_\\w+\\}`), key);
for (const key of Object.keys(LAYOUT)) assert.ok(scripts.includes(`${key}: %d`), key);

console.log('Energy summary preview passed');
