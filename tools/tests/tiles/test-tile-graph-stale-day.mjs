// A page shown from the folder cache kept the graphs it had when it was last
// shown: only graphs without any day asked at once, the others waited for the
// next five-minute round, which asks one graph a minute, and the round's
// turns were lost when a view command passed another page or the display
// went to sleep (user 2026-11-28: the Climate page's Room, Outside, Hot water
// and Flow graphs stayed at 02:00 until each popup was opened; serial log
// 10:58-11:06 shows only the Power graph asking). Compiles the renderer's
// real service (tile_renderer.cpp) on the host: a graph whose day is older
// than a round catches up at once, 0.3 s apart, on showing its page and on
// the first round after display sleep; fresh graphs and graphs on a page
// that stays shown keep the spread round.
import assert from 'node:assert/strict';

import {cppFunctionDefinitions} from '../../lib/cpp-source.mjs';
import {readRepoFile} from '../../lib/admin-source.mjs';
import {compileAndRun} from '../../lib/cpp-host.mjs';

const renderer = readRepoFile('src/tiles/runtime/tile_renderer.cpp');
const fn = (name) => {
  const found = cppFunctionDefinitions(renderer).find((f) => f.name === name);
  assert.ok(found, name);
  return found.source;
};
const slice = (from, to) => {
  const start = renderer.indexOf(from);
  const end = renderer.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return renderer.slice(start, end + to.length);
};

const harness = String.raw`
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>
#include "src/types/sensor/sensor_look.h"

struct String {
  std::string text;
  String() = default;
  String(const char* value) : text(value ? value : "") {}
  const char* c_str() const { return text.c_str(); }
  size_t length() const { return text.size(); }
  bool equals(const char* other) const { return text == other; }
};
constexpr int TILE_SENSOR = 1;
constexpr int TILES_PER_GRID = 4;
struct Tile {
  int type = 0;
  uint8_t sensor_display_mode = 0;
  String sensor_entity;
};
struct TileGridConfig { Tile tiles[TILES_PER_GRID]; };
struct { TileGridConfig grid; const TileGridConfig& getActiveGrid() const { return grid; } } tileConfig;
struct SensorTileWidgets { void* chart = nullptr; bool day = false; uint32_t graph_day_ms = 0; };
SensorTileWidgets sensors[TILES_PER_GRID];
SensorTileWidgets* g_tab0_sensors = sensors;
SensorTileWidgets* g_screensaver_sensors = nullptr;
const TileGridConfig* image_screensaver_tile_grid() { return nullptr; }
bool online = true;
struct { bool isMqttConnected() const { return online; } } networkManager;
uint32_t now_ms = 1000;
uint32_t millis() { return now_ms; }
std::vector<std::string> requests;
std::vector<uint32_t> request_times;
// The Bridge answers at once: the asking graph has its day now.
void request_tile_graph_history(const char* entity) {
  requests.push_back(entity);
  request_times.push_back(now_ms);
  for (int i = 0; i < TILES_PER_GRID; ++i) {
    if (!tileConfig.grid.tiles[i].sensor_entity.equals(entity)) continue;
    sensors[i].day = true;
    sensors[i].graph_day_ms = now_ms;
  }
}
static bool tile_graph_has_day(const SensorTileWidgets& widgets) { return widgets.day; }

${slice('constexpr uint32_t kTileGraphRefreshMs', 'static bool g_tile_graph_page_shown = false;')}
${fn('tile_graph_slot')}
${fn('tile_graph_day_stale')}
${fn('tile_graph_request_soon')}
${fn('tile_graph_service_periodic')}

// Calls the service every 100 ms for the given time (the main loop).
static void run_for(uint32_t ms) {
  for (uint32_t t = 0; t < ms; t += 100) {
    tile_graph_service_periodic();
    now_ms += 100;
  }
}

static void print(const char* key) {
  std::printf("%s %zu", key, requests.size());
  for (const std::string& r : requests) std::printf(" %s", r.c_str());
  std::printf("\n");
  requests.clear();
}

int main() {
  int chart = 0;
  const char* entities[] = {"sensor.power", "sensor.room", "sensor.outside"};
  for (int i = 0; i < 3; ++i) {
    tileConfig.grid.tiles[i] = {TILE_SENSOR, sensor_look::kGraphToday, entities[i]};
    sensors[i].chart = &chart;
  }
  // Connected: every graph gets its day (0.3 s apart).
  run_for(2000);
  print("connected");

  // The page was hidden for 20 minutes while rounds ran on another page:
  // its graphs hold a day 20 minutes old, no round is due.
  run_for(300000);
  requests.clear();
  for (int i = 0; i < 3; ++i) sensors[i].graph_day_ms = now_ms - 20 * 60000;
  tile_graph_request_soon();
  run_for(1000);
  print("shown_stale");

  // Shown again a minute later: fresh days, nothing to ask.
  run_for(60000);
  requests.clear();
  tile_graph_request_soon();
  run_for(1000);
  print("shown_fresh");

  // On screen for 20 minutes: the rounds stay spread, every graph about
  // every five minutes and never two requests close together.
  request_times.clear();
  run_for(20 * 60000);
  uint32_t closest = UINT32_MAX;
  for (size_t i = 1; i < request_times.size(); ++i) {
    const uint32_t gap = request_times[i] - request_times[i - 1];
    if (gap < closest) closest = gap;
  }
  std::printf("steady %zu %u\n", requests.size(), closest);
  requests.clear();

  // Display sleep for six minutes (the service does not run), then wake:
  // every graph catches up at once.
  now_ms += 6 * 60000;
  run_for(1000);
  print("woke");
  return 0;
}
`;
const output = compileAndRun({label: 'Tile graph stale day', harness});
if (output !== null) {
  const rows = Object.fromEntries(output.trim().split('\n').map((line) => {
    const [key, ...rest] = line.trim().split(' ');
    return [key, rest];
  }));
  assert.deepEqual(rows.connected, ['3', 'sensor.power', 'sensor.room', 'sensor.outside'],
    'connected: every graph asks, 0.3 s apart');
  assert.deepEqual(rows.shown_stale, ['3', 'sensor.power', 'sensor.room', 'sensor.outside'],
    'a page shown with days older than a round: every graph asks within a second');
  assert.deepEqual(rows.shown_fresh, ['0'], 'a page shown with fresh days asks nothing');
  const [steadyCount, closestGap] = rows.steady.map(Number);
  assert.ok(steadyCount >= 10 && steadyCount <= 13, `20 minutes on screen: about 4 rounds of 3 graphs (${steadyCount})`);
  assert.ok(closestGap >= 90000, `a page that stays shown keeps the spread round (closest gap ${closestGap} ms)`);
  assert.deepEqual(rows.woke, ['3', 'sensor.power', 'sensor.room', 'sensor.outside'],
    'after six minutes of display sleep: every graph asks within a second');
}
// The answer marks its graph's day (the field the service reads).
assert.match(fn('apply_tile_graph_history'), /w\.graph_day_ms = /,
  'an applied history marks the time of the graph\'s day');
assert.match(readRepoFile('src/types/sensor/widgets.h'), /uint32_t graph_day_ms = 0;/,
  'the widgets keep the day\'s time (cached with their page)');
console.log('tile graph stale day: a shown page and a woken display catch stale graphs up at once');
