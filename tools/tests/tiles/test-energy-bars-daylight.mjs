// The Energy tile's bars over daylight hours only (user 2026-11-27: the
// Energy page's "Solar today" showed mostly empty hours in winter). A third
// display choice "Daylight" (sensor_display_mode 3) draws the hours from one
// hour before sunrise to one hour after sunset, by the sun times the Bridge
// sends with the weather (theme_schedule keeps today's); without them
// 06:00-20:00 (the Automatic theme's 07:00-19:00 with the same hour each
// side). The whole-day bars (mode 2) and the Energy popup stay as they were.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {cppFunctionDefinitions} from '../../lib/cpp-source.mjs';
import {compileAndRun} from '../../lib/cpp-host.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const fn = (source, name) => {
  const found = cppFunctionDefinitions(source).find(item => item.name === name);
  assert.ok(found, name);
  return found.source;
};

// ---- The hours ---------------------------------------------------------------
compileAndRun({label: 'Energy bars daylight hours', harness: String.raw`
#include <cassert>
#include "src/types/energy/bar_hours.h"
using energy_bar_hours::Range;
using energy_bar_hours::daylight;
int main() {
  Range r = energy_bar_hours::whole_day();
  assert(r.first == 0 && r.last == 23 && r.count() == 24);
  // Sunrise 07:20, sunset 16:40: 06:00 to 18:00, hours 6 to 17.
  r = daylight(7 * 60 + 20, 16 * 60 + 40, -1);
  assert(r.first == 6 && r.last == 17 && r.count() == 12);
  // On the hour: sunrise 08:00 starts at 07:00; sunset 17:00 ends at 18:00.
  r = daylight(8 * 60, 17 * 60, -1);
  assert(r.first == 7 && r.last == 17);
  // A minute past the hour takes the next hour along.
  r = daylight(8 * 60, 17 * 60 + 1, -1);
  assert(r.last == 18);
  // Summer: the margin stops at midnight on both sides.
  r = daylight(30, 23 * 60 + 20, -1);
  assert(r.first == 0 && r.last == 23);
  // Polar day: the whole day.
  r = daylight(-1, -1, 1);
  assert(r.first == 0 && r.last == 23);
  // No usable times (none, polar night, set before rise): 06:00-20:00.
  const Range fb = energy_bar_hours::fallback();
  assert(fb.first == 6 && fb.last == 19);
  r = daylight(-1, -1, -1);
  assert(r.first == fb.first && r.last == fb.last);
  r = daylight(-1, -1, 0);
  assert(r.first == fb.first && r.last == fb.last);
  r = daylight(17 * 60, 8 * 60, -1);
  assert(r.first == fb.first && r.last == fb.last);
  // Where an hour sits among the drawn ones.
  r = daylight(7 * 60 + 20, 16 * 60 + 40, -1);
  assert(r.contains(6) && r.contains(17) && !r.contains(5) && !r.contains(18));
  return 0;
}
`});

// ---- Today's sun times -------------------------------------------------------
const scheduleH = read('src/ui/shared/theme_schedule.h');
assert.ok(scheduleH.includes('bool sun_today(int16_t& rise, int16_t& set, int8_t& up);'),
  'the schedule hands out today\'s sun times');
const schedule = read('src/ui/shared/theme_schedule.cpp');
const sunToday = fn(schedule, 'sun_today');
assert.ok(sunToday.includes('if (!g_time_zone || !getLocalTime(&now, 0) || now.tm_year < 2020 - 1900) return false;') &&
  sunToday.includes('strncmp(g_sun.days[i].date, date, 10) == 0'), 'only for today\'s local date');
assert.ok(schedule.includes('void note_sun(const weather_icons::SunTimes& sun) {\n  if (sun.count) g_sun = sun;'),
  'kept from every weather payload, whatever the theme');

// ---- The tile ----------------------------------------------------------------
const renderer = read('src/types/energy/renderer.cpp');
assert.ok(renderer.includes('constexpr uint8_t kEnergyDaylightMode = 3;'), 'Daylight is display mode 3');
const render = fn(renderer, 'render_energy_tile');
assert.ok(render.includes('const bool bars_shown = (tile.sensor_display_mode == kEnergyBarsMode || tile.sensor_display_mode == kEnergyDaylightMode) &&\n                          tile.span_h >= 1 && !compact;'),
  'both bar choices show bars');
const create = fn(renderer, 'create_energy_bars');
assert.ok(create.includes('bars->daylight = tile.sensor_display_mode == kEnergyDaylightMode;'), 'the tile remembers its hours');
const hours = fn(renderer, 'bar_hours_for');
assert.ok(hours.includes('if (!bars.daylight) return energy_bar_hours::whole_day();') &&
  hours.includes('if (!theme_schedule::sun_today(rise, set, up)) return energy_bar_hours::fallback();') &&
  hours.includes('return energy_bar_hours::daylight(rise, set, up);'), 'today\'s sun, else the fallback hours');
const draw = fn(renderer, 'energy_bars_draw_cb');
assert.ok(draw.includes('const energy_bar_hours::Range hours = bar_hours_for(*bars);') &&
  draw.includes('const int slots = hours.count();'), 'the drawn hours');
assert.ok(draw.includes('for (int i = hours.first; i <= hours.last; ++i) {') && !draw.includes('for (int i = 0; i < kEnergyBarHours; ++i)'),
  'scale and bars over the drawn hours only');
assert.ok(draw.includes('const int32_t x = left + static_cast<int32_t>(lroundf((i - hours.first) * float(width - bar_w) / float(slots > 1 ? slots - 1 : 1)));'),
  'the first drawn hour flush left, the last flush right');
assert.ok(draw.includes('static_cast<int32_t>(floorf(width / float(slots) * 0.62f))') && draw.includes('if (width < slots || height < 4) return;'),
  'bar width by the drawn hours');

// ---- The editor ----------------------------------------------------------------
const handler = read('src/types/energy/web_handler.cpp');
assert.ok(handler.includes('const int display = server.hasArg("sensor_display_mode") ? server.arg("sensor_display_mode").toInt() : 0;') &&
  handler.includes('tile.sensor_display_mode = (display == 2 || display == 3) ? display : 0;'), 'the web form keeps 2 and 3');
const html = read('src/types/energy/web_html.cpp');
assert.ok(html.includes('const SwitchChoice displays[] = {{"0", tr.sensor_layout_value}, {"2", tr.sensor_display_graph}, {"3", tr.energy_bars_daylight}};') &&
  html.includes('append_switch_choice(html, tab_id, "energy_display_mode", tr.switch_display, displays, 3);'), 'three choices');
const admin = read('src/types/energy/admin.js');
assert.ok(admin.includes("if (displayEl) displayEl.value = [2, 3].includes(Number(data.sensor_display_mode)) ? String(data.sensor_display_mode) : '0';"),
  'a loaded tile shows its choice');
const io = read('src/web/admin/tiles/import-export.js');
assert.ok(io.includes("fd.append('sensor_display_mode', [2, 3].includes(Number(tile.sensor_display_mode)) ? String(tile.sensor_display_mode) : '0');"),
  'import keeps the choice');
const preview = read('src/web/admin/tiles/live-preview.js');
assert.ok(preview.includes("const energyBars = isEnergyType && ['2', '3'].includes(document.getElementById(prefix + '_energy_display_mode')?.value);"),
  'the preview treats both as bars');
const layout = read('src/web/admin/tiles/layout.js');
assert.ok(layout.includes('(Number(type) === 14 && (Number(mode) === 2 || Number(mode) === 3))'), 'the layout too');

// ---- The words ------------------------------------------------------------------
const i18nH = read('src/core/i18n/i18n.h');
assert.ok(i18nH.includes('  const char* sensor_graph_today;\n  // The Energy tile\'s third display choice'), 'a new string after the last one');
// The Sensor graph's gap texts follow it (test-sensor-graph-gaps.mjs).
assert.ok(i18nH.includes('  const char* energy_bars_daylight;\n  // The Sensor graph\'s hours without a value'));
const i18n = read('src/core/i18n/i18n.cpp');
const words = {De: 'Tageslicht', En: 'Daylight', Fr: 'Journée', Pl: 'Dzień', Cs: 'Den', Es: 'Horas de luz', Sk: 'Deň', Ru: 'Световой день',
  It: 'Ore di luce'};
for (const [lang, word] of Object.entries(words)) {
  const start = i18n.indexOf(`static const Strings kStrings${lang} = {`);
  assert.ok(start >= 0, lang);
  const end = i18n.indexOf('\n};', start);
  const texts = [...i18n.slice(start, end).matchAll(/^\s*"((?:[^"\\]|\\.)*)",\s*$/gm)].map((m) => m[1]);
  // Upstream's 40 newer texts follow (v0.9.12).
  assert.equal(texts[texts.length - 44], word, `${lang}: "${word}" before the three gap texts`);
}

console.log('Energy bars daylight hours: OK');
