// Sensor popup forecast (user 2026-11-26): the Grid price popup showed only
// the recorded past, while the Weather popup's hourly graph reaches into the
// future. A Sensor tile can now name a "Forecast entity" whose state is a
// short text "<epoch>|<step minutes>|<v>,<v>,..." (values in thousandths of
// the unit; Home Assistant builds it from the price quarters). The 24H and
// 6H graphs then show the last half of their range measured and the next
// half from the forecast, the future dotted; the readout rests on now.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const read = (file) => readFileSync(join(repoRoot, file), "utf8");

// ---- The helpers: parse, value at a time, past + future series -------------
const tempRoot = mkdtempSync(join(tmpdir(), "hometiles-sensor-forecast-"));
const sourcePath = join(tempRoot, "sensor_forecast_test.cpp");
const outputPath = join(tempRoot, process.platform === "win32" ? "sensor_forecast_test.exe" : "sensor_forecast_test");

const source = String.raw`
#include "src/ui/popups/sensor/sensor_forecast.h"
#include "src/ui/shared/area_graph_dots.h"

#include <assert.h>
#include <math.h>
#include <stdint.h>
#include <string.h>

using namespace sensor_forecast;

static bool near(float a, float b) { return fabsf(a - b) < 0.0001f; }

int main() {
  const int64_t t0 = 1795707000;  // 2026-11-26 16:30 local
  Series s;

  // The Home Assistant text: start, step, thousandths (negatives too).
  assert(parse("1795707000|15|554,559,-50", s));
  assert(s.start == t0 && s.step_s == 900 && s.count == 3);
  assert(near(s.values[0], 0.554f) && near(s.values[1], 0.559f) && near(s.values[2], -0.05f));

  // Anything else is no forecast: HA's unknown/unavailable, an empty or
  // broken text, a zero step, more values than the buffer holds.
  const char* const bads[] = {"", "unknown", "unavailable", "1795707000|15|", "1795707000|0|1",
                              "1795707000|15|1,,2", "1795707000|15|1,x", "1795707000|15|1,", "x|15|1",
                              "1795707000|-15|1", "1795707000|15"};
  for (const char* bad : bads) {
    assert(!parse(bad, s));
    assert(s.count == 0);
  }
  assert(!parse(nullptr, s));
  char many[1200] = "1795707000|15|1";
  for (int i = 1; i <= kMaxValues; ++i) strcat(many, ",1");
  assert(!parse(many, s));

  // The value of the step that holds a time; nothing outside the steps.
  assert(parse("1795707000|15|554,559,-50", s));
  assert(near(value_at(s, t0), 0.554f));
  assert(near(value_at(s, t0 + 899), 0.554f));
  assert(near(value_at(s, t0 + 900), 0.559f));
  assert(near(value_at(s, t0 + 2699), -0.05f));
  assert(isnan(value_at(s, t0 - 1)));
  assert(isnan(value_at(s, t0 + 2700)));

  // 24 h of 5-min history ending at 16:40: the last 144 buckets stay, now is
  // index 143, and the next 144 points come from the forecast, NAN after it.
  const int count = 288;
  float history[count];
  for (int i = 0; i < count; ++i) history[i] = (float)i;
  float out[count];
  const int64_t end = t0 + 600;
  int64_t range_start = 0, range_end = 0;
  const int now = compose(history, count, end, 300, s, out, range_start, range_end);
  assert(now == 143);
  for (int i = 0; i <= now; ++i) assert(out[i] == history[144 + i]);
  assert(near(out[144], 0.559f));   // 16:45
  assert(near(out[146], 0.559f));   // 16:55
  assert(near(out[147], -0.05f));   // 17:00
  assert(near(out[149], -0.05f));   // 17:10
  for (int i = 150; i < count; ++i) assert(isnan(out[i]));  // 17:15 on
  assert(range_start == end - 143 * 300);
  assert(range_end == end + 144 * 300);

  // An odd count keeps one more measured point than it adds.
  float odd_out[5];
  assert(compose(history, 5, end, 300, s, odd_out, range_start, range_end) == 2);

  // A forecast that holds nothing after now, or bad input: no forecast.
  Series old;
  assert(parse("1795700000|15|300", old));
  assert(compose(history, count, end, 300, old, out, range_start, range_end) == -1);
  assert(compose(history, 1, end, 300, s, out, range_start, range_end) == -1);
  assert(compose(history, count, end, 0, s, out, range_start, range_end) == -1);
  assert(compose(nullptr, count, end, 300, s, out, range_start, range_end) == -1);
  Series none;
  assert(compose(history, count, end, 300, none, out, range_start, range_end) == -1);

  // Dots along the future: centres every spacing px of the polyline from
  // its first point, gaps skipped; a horizontal 0..40 line with spacing 10
  // gets dots at 0, 10, 20, 30, 40.
  const area_graph::Point line[3] = {{0, 5}, {20, 5}, {40, 5}};
  float xs[16], ys[16];
  int n = area_graph::dot_centres(line, 3, 10.0f, xs, ys, 16);
  assert(n == 5);
  for (int i = 0; i < n; ++i) assert(near(xs[i], 10.0f * i) && near(ys[i], 5.0f));
  // The spacing carries over a corner and a gap ends the dots.
  const area_graph::Point bent[4] = {{0, 0}, {6, 0}, {6, 8}, {9, area_graph::kGap}};
  n = area_graph::dot_centres(bent, 4, 10.0f, xs, ys, 16);
  assert(n == 2 && near(xs[1], 6.0f) && near(ys[1], 4.0f));
  // The output never overflows.
  assert(area_graph::dot_centres(line, 3, 1.0f, xs, ys, 16) == 16);
  return 0;
}
`;

function findCompiler() {
  for (const candidate of [process.env.CXX, "clang++", "g++", "c++"].filter(Boolean)) {
    const check = spawnSync(candidate, ["--version"], { encoding: "utf8" });
    if (!check.error && check.status === 0) return candidate;
  }
  throw new Error("No C++ compiler found for the sensor forecast test");
}

try {
  writeFileSync(sourcePath, source, "utf8");
  const compile = spawnSync(findCompiler(),
    ["-std=c++17", "-Wall", "-Wextra", "-Werror", "-I", repoRoot, sourcePath, "-o", outputPath],
    { encoding: "utf8" });
  assert.equal(compile.status, 0, `sensor forecast test did not compile:\n${compile.stdout}${compile.stderr}`);
  const run = spawnSync(outputPath, [], { encoding: "utf8" });
  assert.equal(run.status, 0, `sensor forecast regression failed:\n${run.stdout}${run.stderr}`);
} finally {
  rmSync(tempRoot, { recursive: true, force: true });
}

// ---- Wiring ----------------------------------------------------------------
const config = read("src/tiles/config/tile_config.h");
const handler = read("src/types/sensor/web_handler.cpp");
const html = read("src/types/sensor/web_html.cpp");
const editor = read("src/types/sensor/admin-editor.js");
const editorBindings = read("src/web/admin/tiles/editor.js");
const importExport = read("src/web/admin/tiles/import-export.js");
const tilesJson = read("src/web/server/handlers/web_admin_tiles.cpp");
const renderer = read("src/types/sensor/renderer.cpp");
const popupHeader = read("src/ui/popups/sensor/sensor_popup.h");
const popup = read("src/ui/popups/sensor/sensor_popup.cpp");
const i18nHeader = read("src/core/i18n/i18n.h");
const i18n = read("src/core/i18n/i18n.cpp");

// The forecast entity lives in the tile's entity record (Tile::flow_entities),
// which the dynamic routes already subscribe; one entity line for Sensors.
assert.match(config, /tileKeepsFlowEntities\(int type\) \{\s*return [^;]*type == TILE_SENSOR/);
assert.match(config, /if \(tile\.type == TILE_SENSOR\) \{[\s\S]*?normalizeWeatherSensorEntity\(line\)/);
assert.match(handler, /tile\.flow_entities = server\.hasArg\("sensor_forecast_entity"\)/);
assert.match(html, /"sensor_forecast_entity"/);
assert.match(html, /tr\.sensor_forecast_entity/);
assert.match(editor, /_sensor_forecast_entity/);
assert.match(editor, /formData\.append\('sensor_forecast_entity'/);
assert.match(editorBindings, /_sensor_forecast_entity'\), 'change', 'sensorForecastEntity'/);
assert.match(importExport, /fd\.append\('sensor_forecast_entity'/);
assert.match(tilesJson, /\\"sensor_forecast_entity\\":/);

// Texts in all 8 languages (positional, after the "By hour" text): the
// field, its empty choice and its hint.
assert.match(i18nHeader, /const char\* weather_view_by_hour;\s*(\/\/[^\n]*\n\s*)*const char\* sensor_forecast_entity;\s*const char\* sensor_forecast_none;\s*const char\* sensor_forecast_entity_hint;\s*\};/);
for (const [byHour, label] of [["Stündlich", "Prognose-Entität"], ["By hour", "Forecast entity"],
                               ["Par heure", "Entité de prévision"], ["Godzinowo", "Encja prognozy"],
                               ["Po hodinách", "Entita předpovědi"], ["Por horas", "Entidad de previsión"],
                               ["Po hodinách", "Entita predpovede"], ["По часам", "Сущность прогноза"]]) {
  assert.ok(i18n.includes(`    "${byHour}",\n    "${label}",\n`) || i18n.includes(`    "${byHour}",\r\n    "${label}",\r\n`),
    `${label} follows ${byHour}`);
}

// The tile hands its forecast entity to the popup.
assert.match(popupHeader, /String forecast_entity;/);
assert.match(renderer, /init\.forecast_entity = data->forecast_entity;/);

// The popup composes the series for 24H and 6H only, from the cached state,
// and draws the future dotted, the readout resting on now.
assert.match(popup, /sensor_forecast::parse\(/);
assert.match(popup, /sensor_forecast::compose\(/);
assert.match(popup, /tile_icon_source::cached_payload\(ctx->forecast_entity/);
assert.match(popup, /forecast_range\(ctx->history_range\)/);
assert.match(popup, /area_graph::draw_dots\(/);
assert.match(popup, /ctx->forecast_now/);
