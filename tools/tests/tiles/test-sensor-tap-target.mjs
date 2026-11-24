// Sensor "Tap opens" (user 2026-11-24): a Sensor tile's popup gesture can
// open another tile's popup, a Camera tile's full screen or a Weather popup on
// today's hours instead of its own popup, through the View command's way
// (view_navigation.cpp, test-view-navigation.mjs runs it), without the
// Sensor's own popup first and with the tap's folder back once the target's
// popup closed. The choice lives in Tile::key_macro (PackedTileV7 unchanged)
// and travels through save, GET, drafts, copy/paste and import/export; a
// missing target opens the own popup. The Web Admin lists the View select's
// targets with their names plus each Weather tile's hours, in every language.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n?/g, '\n');

// Storage: the Sensor handler writes key_macro on every save; another type
// never inherits it; GET names it tap_target.
const handler = read('src/types/sensor/web_handler.cpp');
assert.match(handler, /tile\.key_macro = server\.hasArg\("tap_target"\) &&\s*tile_tap_target::normalize\(server\.arg\("tap_target"\)\.c_str\(\), tap_target,\s*sizeof\(tap_target\)\)\s*\? String\(tap_target\)\s*: String\(\);/);
const tiles = read('src/web/server/handlers/web_admin_tiles.cpp');
assert.match(tiles, /if \(tile\.type == TILE_SENSOR && type != TILE_SENSOR\) tile\.key_macro = "";\s*tile\.type = static_cast<TileType>\(type\);/);
assert.match(tiles, /if \(tile\.type == TILE_SENSOR\) \{\s*out \+= ",\\"tap_target\\":\\"";\s*appendJsonEscaped\(out, tile\.key_macro\);/);
assert.match(tiles, /void WebAdminServer::handleGetViewTargets\(\) \{[\s\S]*?viewNavigationAppendTapTargets\(json\);/);
assert.match(read('src/web/server/web_admin.cpp'), /server\.on\("\/api\/view_targets", HTTP_GET,\s*guarded\(\[this\]\(\) \{ this->handleGetViewTargets\(\); \}\)\);/);
// key_macro is packed for every type but Image, and compared in the no-op check.
const persistence = read('src/tiles/config/tile_config.cpp');
assert.match(persistence, /copyString\(in\.key_macro, out\.key_macro, sizeof\(out\.key_macro\)\);/);
assert.match(read('src/tiles/config/tile_config.h'), /a\.key_macro == b\.key_macro/);

// Panel: the target first, the own popup for a missing one (logged once);
// screensaver tiles and other types keep their own popup. The press ends
// before the target is queued: finish_press_before_popup runs
// viewNavigationSource, which cancels a pending navigation, and after the
// queuing it cancelled the tap's own target (on the panel 2026-11-24 a tap
// did nothing at all).
const renderer = read('src/types/sensor/renderer.cpp');
assert.match(renderer, /if \(data->tap_target\.length\(\)\) \{\s*finish_press_before_popup\(e\);\s*if \(viewNavigationOpenTapTarget\(data->tap_target\.c_str\(\), data->view_id\)\) return;\s*if \(!data->tap_target_logged\) \{\s*data->tap_target_logged = true;\s*Serial\.printf\("\[Sensor\] Tap target %s unavailable; opening the tile's own popup\\n"/);
assert.ok(renderer.indexOf('viewNavigationOpenTapTarget(') < renderer.indexOf('show_sensor_popup(init);'), 'the target before the own popup');
assert.match(renderer, /if \(tile\.type == TILE_SENSOR && grid_type != GridType::SCREENSAVER\) \{\s*data->tap_target = tile\.key_macro;\s*data->view_id = tile\.view_id;/);
assert.match(renderer, /data->editable \|\| data->tap_target\.length\(\) \|\|/, 'no own history prefetch for a target');

// Navigation: the same path as the View command, no Bridge needed, no chain.
const navigation = read('src/ui/navigation/view_navigation.cpp');
assert.match(navigation, /bool viewNavigationOpenTapTarget\(const char\* text, uint16_t source_view_id\) \{\s*(?:\/\/[^\n]*\n\s*)*if \(remote_opening\) return false;/);
assert.match(navigation, /\(!pending\.local && !networkManager\.isMqttConnected\(\)\)/);
assert.match(navigation, /if \(!connected && !pending\.local\) cancelPending\(\);/);
assert.match(navigation, /weather_popup_open_next_on_today\(pending\.hours\);\s*const bool opened = tiles_open_view_popup\(pending\.tile\);\s*camera_popup_open_next_in_full_screen\(false\);\s*weather_popup_open_next_on_today\(false\);/);
// The catalog for the Bridge keeps its two keys: hours stay out of it.
const catalog = navigation.slice(navigation.indexOf('void serviceCatalog('), navigation.indexOf('size_t firstRequiredFolderStep('));
assert.doesNotMatch(catalog, /hours:/);
const appendTargets = navigation.slice(navigation.indexOf('void viewNavigationAppendTapTargets('));
assert.match(appendTargets, /appendTapOption\(json, first, "tile:" \+ id, name \+ suffix\);/);
assert.match(appendTargets, /"full:" \+ id, name \+ " \(" \+ tr\.camera_view_full_screen \+ "\)" \+ suffix/);
assert.match(appendTargets, /"hours:" \+ id, name \+ " \(" \+ tr\.weather_view_by_hour \+ "\)" \+ suffix/);

// Weather: the next opening shows today's hours once its forecast is ready,
// like the Today button; every other opening keeps the week.
const weather = read('src/ui/popups/weather/weather_popup.cpp');
assert.match(read('src/ui/popups/weather/weather_popup.h'), /void weather_popup_open_next_on_today\(bool on\);/);
assert.match(weather, /const bool on_today = g_open_next_on_today;\s*g_open_next_on_today = false;\s*g_today_view_pending = false;[\s\S]*?if \(!init\.entity_id\.length\(\)\) return;\s*g_today_view_pending = on_today;/);
assert.match(weather, /void hide_weather_popup\(\) \{\s*g_weather_open_pending = false;\s*g_today_view_pending = false;/);
assert.match(weather, /if \(g_today_view_pending && is_popup_visible\(g_weather_popup_ctx\) &&\s*g_weather_popup_ctx->has_rendered_data &&\s*g_weather_popup_ctx->rendered_entity_id\.equalsIgnoreCase\(g_weather_popup_ctx->entity_id\) &&\s*!weather_refresh_in_progress\(g_weather_popup_ctx\)\) \{\s*g_today_view_pending = false;\s*show_today_view\(g_weather_popup_ctx\);/);
assert.match(weather, /static void show_today_view\(WeatherPopupContext\* ctx\) \{[\s\S]*?find_active_day_index\(ctx, today_date\);\s*if \(day < 0\) day = get_default_day_index\(ctx\);\s*if \(day >= 0\) show_day_view\(ctx, day\);/);

// Web Admin: the field, its strings in every language, draft/save/import.
const html = read('src/types/sensor/web_html.cpp');
assert.match(html, /_sensor_tap_target">\)html";\s*appendHtmlEscaped\(html, tr\.sensor_tap_opens\);/);
assert.match(html, /_sensor_tap_target"><option value="">\)html";\s*appendHtmlEscaped\(html, tr\.sensor_tap_own_popup\);/);
assert.match(html, /appendHtmlEscaped\(html, tr\.sensor_tap_opens_hint\);/);
assert.match(read('src/web/admin/tiles/editor.js'),
  /bindLive\(document\.getElementById\(prefix \+ '_sensor_tap_target'\), 'change', 'sensorTapTarget', \(\) => \{\s*updateDraft\(tab\); scheduleAutoSave\(tab\);/);
assert.match(read('src/web/admin/tiles/import-export.js'), /if \(typeof tile\.tap_target === 'string'\) fd\.append\('tap_target', tile\.tap_target\);/);
const i18nHeader = read('src/core/i18n/i18n.h');
for (const field of ['sensor_tap_opens', 'sensor_tap_own_popup', 'sensor_tap_opens_hint', 'weather_view_by_hour']) {
  assert.match(i18nHeader, new RegExp('const char\\* ' + field + ';'));
}
const i18n = read('src/core/i18n/i18n.cpp');
const tables = ['De', 'En', 'Fr', 'Pl', 'Cs', 'Es', 'Sk', 'Ru'].map(name => {
  const start = i18n.indexOf('static const Strings kStrings' + name + ' = {');
  return i18n.slice(start, i18n.indexOf('\n};', start));
});
const expected = {
  De: ['Tippen öffnet', 'Eigenes Popup', 'Stündlich'], En: ['Tap opens', 'Own popup', 'By hour'],
  Fr: ['Un appui ouvre', 'Popup propre', 'Par heure'], Pl: ['Dotknięcie otwiera', 'Własny popup', 'Godzinowo'],
  Cs: ['Klepnutí otevře', 'Vlastní vyskakovací okno', 'Po hodinách'], Es: ['Al tocar abre', 'Ventana emergente propia', 'Por horas'],
  Sk: ['Ťuknutie otvorí', 'Vlastné vyskakovacie okno', 'Po hodinách'], Ru: ['Нажатие открывает', 'Своё всплывающее окно', 'По часам'],
};
Object.values(expected).forEach((texts, i) => {
  for (const text of texts) assert.ok(tables[i].includes('"' + text + '"'), text);
});

// The real editor code: load fills the list from /api/view_targets and keeps
// a target it does not hold; save and reset use the server field.
const elements = new Map();
const makeOption = () => ({value: '', textContent: ''});
const element = id => {
  if (!elements.has(id)) {
    const el = {id, value: '', dataset: {}, options: [], classList: {toggle() {}, add() {}, remove() {}}};
    el.replaceChildren = (...children) => { el.options = children; };
    Object.defineProperty(el, 'value', {
      get() { return el._value ?? ''; },
      set(v) { el._value = (el.options.length && !el.options.some(o => o.value === v)) ? (el.options[0]?.value ?? '') : v; },
    });
    elements.set(id, el);
  }
  return elements.get(id);
};
const select = element('t_sensor_tap_target');
select.options = [{value: '', textContent: 'Own popup'}];
let fetched = 0;
const context = vm.createContext({
  Promise, Set, Array, Object, String, Number, JSON, console,
  document: {getElementById: element, createElement: makeOption},
  fetch: url => {
    assert.equal(url, '/api/view_targets');
    ++fetched;
    return Promise.resolve({ok: true, json: () => Promise.resolve({targets: [
      {id: 'tile:12', label: 'Weather / Rain radar [t:12]'},
      {id: 'full:12', label: 'Weather / Rain radar (Full screen) [t:12]'},
      {id: 'hours:7', label: 'Home / Forecast (By hour) [t:7]'},
      {id: 'bogus', label: 'dropped'}]})});
  },
  saveIconColorFields() {}, resetIconColorFields() {}, loadIconColorFields() {},
  setSensorLayoutChoices() {}, syncGaugeUi() {}, syncIconColorFields() {},
});
const editor = read('src/types/sensor/admin-editor.js');
vm.runInContext(editor + '\nthis.setSensorTapTarget = setSensorTapTarget; this.saveSensorFields = saveSensorFields;' +
  ' this.resetSensorFields = resetSensorFields; this.loadSensorFields = loadSensorFields;', context);
context.loadSensorFields('t', {tap_target: 'full:12'});
await new Promise(resolve => setTimeout(resolve, 0));
await new Promise(resolve => setTimeout(resolve, 0));
assert.deepEqual(select.options.map(o => o.value), ['', 'tile:12', 'full:12', 'hours:7']);
assert.equal(select.options[2].textContent, 'Weather / Rain radar (Full screen) [t:12]');
assert.equal(select.value, 'full:12');
const form = new Map();
context.saveSensorFields('t', {append: (key, value) => form.set(key, value)});
assert.equal(form.get('tap_target'), 'full:12');
// A target the panel no longer lists stays until it is changed; one list load.
context.loadSensorFields('t', {tap_target: 'tile:99'});
await new Promise(resolve => setTimeout(resolve, 0));
assert.equal(select.value, 'tile:99');
assert.ok(select.options.some(o => o.value === 'tile:99'));
context.loadSensorFields('t', {});
await new Promise(resolve => setTimeout(resolve, 0));
assert.equal(select.value, '');
assert.equal(fetched, 1);
context.resetSensorFields('t');
assert.equal(select.value, '');

// Native: the stored text.
const compiler = [process.env.CXX, 'clang++', 'g++'].filter(Boolean)
  .find(candidate => spawnSync(candidate, ['--version']).status === 0);
if (!compiler) {
  console.log('SKIP: Sensor tap target native checks need a C++ compiler');
} else {
  const cpp = String.raw`
#include "src/tiles/config/tile_tap_target.h"
#include <cassert>
#include <string>
using namespace tile_tap_target;
std::string norm(const char* in) { char out[kMaxBytes]; normalize(in, out, sizeof(out)); return out; }
int main() {
  assert(parse("tile:12").kind == Kind::Popup && parse("tile:12").view_id == 12);
  assert(parse("full:7").kind == Kind::FullScreen && parse("hours:65535").kind == Kind::Hours);
  assert(parse("hours:65535").view_id == 65535);
  for (const char* bad : {"", "tile:", "tile:0", "tile:65536", "tile:123456", "tile:1x", "tile: 1", "Tile:1", "scene:1",
                          "full:-1", "hours:1 "}) {
    assert(parse(bad).kind == Kind::None);
    assert(norm(bad).empty());
  }
  assert(parse(nullptr).kind == Kind::None);
  assert(norm("tile:00012") == "tile:12" && norm("hours:65535") == "hours:65535" && norm("full:3") == "full:3");
  char tiny[4];
  assert(format(parse("hours:65535"), tiny, sizeof(tiny)) == 0 && tiny[0] == 0);
  return 0;
}
`;
  const dir = path.join(root, 'build/tests/sensor-tap-target');
  fs.mkdirSync(dir, {recursive: true});
  const cppPath = path.join(dir, 'test.cpp');
  const binary = path.join(dir, process.platform === 'win32' ? 'test.exe' : 'test');
  fs.writeFileSync(cppPath, cpp);
  let result = spawnSync(compiler, ['-std=c++17', '-I', root, cppPath, '-o', binary], {encoding: 'utf8'});
  assert.equal(result.status, 0, result.stdout + result.stderr);
  result = spawnSync(binary, [], {encoding: 'utf8'});
  assert.equal(result.status, 0, result.stdout + result.stderr);
}
console.log('Sensor tap target: storage, panel path, Weather hours, Web Admin field and list, every language');
