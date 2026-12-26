// Power flow battery by its charge (user 2026-11-24): the Power flow tile's
// own Rules hold one color bar whose value is the battery charge in percent.
// While the battery does not charge its node takes the bar's color at the
// charge; charging keeps the pink node; no Rules, no bar, Rules off or an
// unknown charge keep the teal node of before. The header icon, the other
// nodes and the lines keep their colors. The record travels like every
// rules record (sidecar, save, import/export, copy/paste), the Web Admin
// shows only the Rules with the bar and a localized hint, and the real
// preview code colors the battery like the panel.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n?/g, '\n');

// Policy: the record is stored for Power flow, but every icon path stays shut.
const policy = read('src/types/tile_type_policy.h');
assert.match(policy, /static constexpr bool tileTypeHasBatteryRules\(int type\) \{ return type == TILE_POWER_FLOW; \}/);
assert.match(policy, /static constexpr bool tileTypeStoresIconColors\(int type\) \{\s*return tileTypeHasIconColors\(type\) \|\| tileTypeHasBatteryRules\(type\);/);
const hasIconColors = policy.slice(policy.indexOf('static constexpr bool tileTypeHasIconColors('),
  policy.indexOf('}', policy.indexOf('static constexpr bool tileTypeHasIconColors(')));
assert.doesNotMatch(hasIconColors, /POWER_FLOW|BatteryRules/, 'the header icon never reads the record');

// Persistence: normalized on every path, read back from the sidecar.
const header = read('src/tiles/config/tile_config.h');
assert.match(header, /if \(!tileTypeStoresIconColors\(type\) \|\| !record \|\| !\*record\) return String\(\);[\s\S]*?tileTypeHasBatteryRules\(type\)\s*\? tile_icon_colors::normalize_own_bar\(record, out, sizeof\(out\)\)/);
assert.match(read('src/tiles/config/tile_config.cpp'),
  /if \(!tileTypeStoresIconColors\(tile\.type\) \|\| !readIconColorsSd\(folder_id, index, record\)\) continue;/);
assert.match(read('src/web/server/handlers/web_admin_tiles.cpp'),
  /if \(server\.hasArg\("icon_colors"\)\) tile\.icon_colors = server\.arg\("icon_colors"\);\s*tile\.icon_colors = normalizeTileIconColors\(tile\.type, tile\.icon_colors\.c_str\(\)\);/);

// Panel: the battery node only, charging first.
const renderer = read('src/types/power_flow/renderer.cpp');
const batteryColor = renderer.slice(renderer.indexOf('uint32_t battery_node_color('),
  renderer.indexOf('\n}\n', renderer.indexOf('uint32_t battery_node_color(')) + 3);
assert.match(batteryColor, /if \(in\.has_battery && takes\(in\.battery\)\) return kBatteryColor;\s*if \(st\.battery_rules && has_charge\) return tile_icon_colors::bar_color\(st\.battery_bar, charge\);\s*return kBatteryOutColor;/);
assert.ok(renderer.includes('st->battery_rules = tile_icon_colors::own_bar(tile.icon_colors.c_str(), st->battery_bar);'));
assert.ok(renderer.includes('color_node(st, st.node[kNodeBattery], battery_node_color(st, in, has_charge, charge));'));
assert.ok(renderer.includes('flows.home_source == kNodeCount ? node_color(kNodeGrid, in) : source_color(flows.home_source)'), 'home unchanged');
assert.ok(renderer.includes('const uint32_t color = live ? source_color(line_source(static_cast<Line>(line), flows)) : st.idle_color;'),
  'lines unchanged');
assert.match(renderer, /constexpr uint32_t kHeaderIconColor = 0xF29C06;/);

// Web Admin: the type's own load/save/reset carry the record; the editor
// shows the Rules with the bar alone and the hint; the live preview passes it.
const admin = read('src/types/power_flow/admin.js');
assert.match(admin, /function loadPowerFlowFields\(tab, data\) \{[\s\S]*?loadIconColorFields\(tab, data\);/);
assert.match(admin, /function savePowerFlowFields\(tab, formData\) \{[\s\S]*?saveIconColorFields\(tab, formData\);/);
assert.match(admin, /function resetPowerFlowFields\(tab\) \{[\s\S]*?resetIconColorFields\(tab\);/);
assert.match(read('src/web/admin/tiles/live-preview.js'),
  /icon_name: iconInput\?\.value \|\| '',\s*icon_colors: typeof collectIconColorRecord === 'function' \? collectIconColorRecord\(prefix\) : ''/);
const iconColors = read('src/web/admin/tiles/icon-colors.js');
assert.match(iconColors, /iconColorEl\(tab, '_tile_icon_color_fixed'\)\?\.classList\.toggle\('hidden', !visible \|\| battery\);/);
assert.match(iconColors, /iconColorEl\(tab, '_tile_icon_source_kinds'\)\?\.classList\.toggle\('hidden', !own \|\| battery\);/);
assert.match(iconColors, /iconColorEl\(tab, '_tile_icon_source_modes'\)\?\.classList\.toggle\('hidden', battery\);/);
assert.match(iconColors, /iconColorEl\(tab, '_tile_icon_battery_hint'\)\?\.classList\.toggle\('hidden', !battery\);/);
const html = read('src/web/server/render/tile_icon_colors_html.cpp');
assert.match(html, /_tile_icon_battery_hint">\)html";\s*appendHtmlEscaped\(html, tr\.tile_rules_power_flow_hint\);/);
assert.match(html, /<p class="hint hidden" id="\)html";/);

// The hint in every language.
const i18nHeader = read('src/core/i18n/i18n.h');
assert.match(i18nHeader, /const char\* tile_rules_power_flow_hint;/);
const i18n = read('src/core/i18n/i18n.cpp');
for (const text of ['Auf dieser Kachel färben die Regeln die Batterie', 'On this tile the rules color the battery',
  'Sur cette tuile, les règles colorent la batterie', 'Na tym kafelku reguły barwią baterię',
  'Na této dlaždici pravidla barví baterii', 'En este mosaico las reglas colorean la batería',
  'Na tejto dlaždici pravidlá farbia batériu', 'На этой плитке правила окрашивают батарею']) {
  assert.ok(i18n.includes('"' + text), text);
}

// The real editor and preview code.
const vars = {'--radius-preview-scale': '0.5', '--preview-cell-w': '97', '--preview-cell-h': '76', '--preview-gap': '8',
  '--tile-card': '#1A1A1A', '--icon-glow-pct': '25'};
const elements = new Map();
const element = id => {
  if (!elements.has(id)) {
    elements.set(id, {id, value: '', checked: false, dataset: {},
      classList: {toggle() {}, add() {}, remove() {}, contains: () => false}, querySelectorAll: () => []});
  }
  return elements.get(id);
};
const context = vm.createContext({
  Math, Number, String, Object, Array, JSON, Set, Map, parseFloat, parseInt, console,
  POWER_FLOW_LAYOUT: {ring: 36, disc: 30, ringCorner: 30, discCorner: 24, insetX: 24, insetY: 20, spacing: 18, lineWidth: 4,
    dotRadius: 5, iconPx: 48, valuePx: 20, valueLine: 24, valueBase: 5, valueGap: 12, valueBelow: 15, edge: 6, titleRight: 17,
    titleTop: 25},
  document: {documentElement: {}, addEventListener() {}, getElementById: element, querySelectorAll: () => []},
  getComputedStyle: () => ({getPropertyValue: name => vars[name] || ''}),
  panelLight: () => false, panelVar: (name, fallback) => fallback, panelRoleHex: (name, fallback) => fallback,
  toneFill: (card, rgb) => ({disc: rgb.map(v => Math.round(v * 0.41))}),
  toneHex: rgb => '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase(),
  toneBlend: (a) => a, toneReadableIcon: rgb => rgb,
  formatLocalizedNumber: (value, decimals) => Number(value).toFixed(decimals),
  escapeHtml: text => String(text).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]),
  normalizeMdiIconName: name => String(name || '').replace(/^mdi:/, ''),
});
vm.runInContext(iconColors + '\n' + admin + `
this.applyPowerFlowPreview = applyPowerFlowPreview;
this.normalizePowerFlowBatteryRecord = normalizePowerFlowBatteryRecord;
this.iconColorOwnBar = iconColorOwnBar;
this.collectIconColorRecord = collectIconColorRecord;
this.iconColorBatteryRules = iconColorBatteryRules;
this.tileTypeHasIconColors = tileTypeHasIconColors;`, context);

// The user's bar: red at 12 % and below, amber below 18 %, yellow below 30 %, teal
// from 30 % (steps 0-100).
const userBar = 'bar steps 0 100 0:EF4444 121:F59E0B 180:FACC15 300:4DB6AC';
const record = 'v2\n\n' + userBar;
assert.equal(context.normalizePowerFlowBatteryRecord('v2\nff0000\nfill 20\n' + userBar.replace('0:EF4444', '0:ef4444,battery-alert') +
  '\nis 22C55E on'), record, 'only the bar, without fixed color, fill, stop icons or state lines');
assert.equal(context.normalizePowerFlowBatteryRecord('v2\n\nsrc rules self off\n' + userBar), 'v2\n\nsrc rules self off\n' + userBar);
assert.equal(context.normalizePowerFlowBatteryRecord('v2\n\nsrc auto sensor.other\n' + userBar), record, 'no other entity');
assert.equal(context.normalizePowerFlowBatteryRecord('v2\nff0000'), '', 'nothing without a bar');
assert.equal(context.normalizePowerFlowBatteryRecord('ff0000'), '', 'no b39 records');
assert.ok(context.iconColorBatteryRules('28') && !context.iconColorBatteryRules('1') && !context.tileTypeHasIconColors('28'));
assert.ok(context.iconColorOwnBar(record) && !context.iconColorOwnBar('v2\n\nsrc rules self off\n' + userBar));

// The editor's record for the tile: Rules on with the bar, off, bar off.
element('t_tile_type').value = '28';
element('t_tile_icon_bar').value = 'steps 0:EF4444 121:F59E0B 180:FACC15 300:4DB6AC';
element('t_tile_icon_bar_min').value = '0';
element('t_tile_icon_bar_max').value = '100';
element('t_tile_icon_color').value = '#FF0000';
element('t_tile_icon_color').dataset.unset = '0';
element('t_tile_icon_fill').checked = true;
element('t_tile_icon_rules_on').value = '1';
assert.equal(context.collectIconColorRecord('t'), record);
element('t_tile_icon_rules_on').value = '0';
assert.equal(context.collectIconColorRecord('t'), 'v2\n\nsrc rules self off\n' + userBar);
element('t_tile_icon_bar').value = '';
assert.equal(context.collectIconColorRecord('t'), '');

const preview = (values, iconColorsRecord, key_code = 0) => {
  const el = {classList: {add() {}, toggle() {}, contains: () => false}, style: {setProperty() {}},
    querySelectorAll: () => [], isConnected: true, offsetWidth: 202, offsetHeight: 160, closest: () => null,
    insertAdjacentHTML(where, markup) { this.html = markup; }};
  context.applyPowerFlowPreview(el, {flow_entities: 'sensor.pv\nsensor.grid\nsensor.bat\nsensor.soc', key_code, span_w: 2,
    span_h: 2, icon_colors: iconColorsRecord, icon_name: 'flash'}, {values, units: {}, icons: {'sensor.soc': 'mdi:battery-70'}});
  return el.html;
};
const batteryColorOf = drawn => /mdi-battery[a-z0-9-]*" style="[^"]*color:(#[0-9A-F]{6})/.exec(drawn)?.[1];
const resting = soc => ({'sensor.pv': '0', 'sensor.grid': '200', 'sensor.bat': '300', 'sensor.soc': soc});
for (const [soc, color] of [['5', '#EF4444'], ['12', '#EF4444'], ['12.5', '#F59E0B'], ['17', '#F59E0B'], ['18', '#FACC15'],
  ['29', '#FACC15'], ['30', '#4DB6AC'], ['78', '#4DB6AC'], ['0', '#EF4444'], ['100', '#4DB6AC']]) {
  assert.equal(batteryColorOf(preview(resting(soc), record)), color, 'battery at ' + soc + ' %');
}
// The discharging battery's flow and the home it feeds keep teal.
const low = preview(resting('8'), record);
assert.ok(/mdi-home-lightning-bolt" style="[^"]*color:#4DB6AC/.test(low), 'the home keeps its source color');
assert.ok(low.includes('fill="none" stroke="#4DB6AC"'), 'the battery flow keeps teal');
assert.ok(/mdi-flash" style="[^"]*color:#F29C06/.test(preview(resting('8'), record, 1)), 'the header icon keeps its color');
// Charging keeps pink; no Rules, Rules off and an unknown charge keep teal.
const charging = {'sensor.pv': '0', 'sensor.grid': '200', 'sensor.bat': '-300', 'sensor.soc': '8'};
assert.equal(batteryColorOf(preview(charging, record)), '#F06292');
assert.equal(batteryColorOf(preview(resting('8'), '')), '#4DB6AC');
assert.equal(batteryColorOf(preview(resting('8'), 'v2\n\nsrc rules self off\n' + userBar)), '#4DB6AC');
assert.equal(batteryColorOf(preview(resting('unavailable'), record)), '#4DB6AC');
// A smooth bar blends like the panel (mix_colors).
assert.equal(batteryColorOf(preview(resting('50'), 'v2\n\nbar smooth 0 100 0:000000 1000:FFFFFF')), '#808080');

// Native: the firmware record model and the panel's node color agree.
const compiler = [process.env.CXX, 'clang++', 'g++'].filter(Boolean)
  .find(candidate => spawnSync(candidate, ['--version']).status === 0);
if (!compiler) {
  console.log('SKIP: Power flow battery rules native checks need a C++ compiler');
} else {
  const constants = renderer.match(/constexpr uint32_t kBatteryColor = 0x[0-9A-F]+;[^\n]*\nconstexpr uint32_t kBatteryOutColor = 0x[0-9A-F]+;/)[0];
  const cpp = String.raw`
#include "src/tiles/config/tile_icon_colors.h"
#include "src/types/power_flow/flow_model.h"
#include <cassert>
#include <cstring>
#include <string>
using namespace power_flow;
${constants}
struct FlowTileState { tile_icon_colors::Bar battery_bar; bool battery_rules = false; };
${batteryColor}
std::string own_bar_record(const char* in) {
  char out[tile_icon_colors::kMaxRecordBytes + 1];
  return tile_icon_colors::normalize_own_bar(in, out, sizeof(out)) ? std::string(out) : std::string();
}
int main() {
  const char* record = ${JSON.stringify(record)};
  assert(own_bar_record(${JSON.stringify('v2\nff0000\nfill 20\n' + userBar.replace('0:EF4444', '0:ef4444,battery-alert') + '\nis 22C55E on')}) == record);
  assert(own_bar_record(${JSON.stringify('v2\n\nsrc rules self off\n' + userBar)}) == ${JSON.stringify('v2\n\nsrc rules self off\n' + userBar)});
  assert(own_bar_record(${JSON.stringify('v2\n\nsrc auto sensor.other\n' + userBar)}) == record);
  assert(own_bar_record("v2\nff0000").empty() && own_bar_record("ff0000").empty() && own_bar_record(nullptr).empty());
  FlowTileState st;
  st.battery_rules = tile_icon_colors::own_bar(record, st.battery_bar);
  assert(st.battery_rules);
  FlowTileState off;
  assert(!tile_icon_colors::own_bar(${JSON.stringify('v2\n\nsrc rules self off\n' + userBar)}, off.battery_bar));
  Inputs rest; rest.has_battery = true; rest.battery = from_signed(300.0f, false);
  Inputs charge = rest; charge.battery = from_signed(-300.0f, false);
  const struct { float soc; uint32_t color; } cases[] = {{5, 0xEF4444}, {12, 0xEF4444}, {12.5f, 0xF59E0B}, {17, 0xF59E0B},
    {18, 0xFACC15}, {29, 0xFACC15}, {30, 0x4DB6AC}, {78, 0x4DB6AC}, {0, 0xEF4444}, {100, 0x4DB6AC}};
  for (const auto& c : cases) assert(battery_node_color(st, rest, true, c.soc) == c.color);
  assert(battery_node_color(st, charge, true, 8) == kBatteryColor);
  assert(battery_node_color(st, rest, false, 8) == kBatteryOutColor);
  assert(battery_node_color(off, rest, true, 8) == kBatteryOutColor);
  return 0;
}
`;
  const dir = path.join(root, 'build/tests/power-flow-battery-rules');
  fs.mkdirSync(dir, {recursive: true});
  const cppPath = path.join(dir, 'test.cpp');
  const binary = path.join(dir, process.platform === 'win32' ? 'test.exe' : 'test');
  fs.writeFileSync(cppPath, cpp);
  let result = spawnSync(compiler, ['-std=c++17', '-I', root, cppPath, '-o', binary], {encoding: 'utf8'});
  assert.equal(result.status, 0, result.stdout + result.stderr);
  result = spawnSync(binary, [], {encoding: 'utf8'});
  assert.equal(result.status, 0, result.stdout + result.stderr);
}
console.log('Power flow battery rules: policy, persistence, panel color, editor, hint in every language, real preview');
