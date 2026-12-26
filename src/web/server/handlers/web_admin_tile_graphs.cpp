#include "src/web/server/web_admin.h"

#include <time.h>

#include <vector>

#include "src/tiles/runtime/tile_graph_days.h"
#include "src/types/energy/bar_hours.h"
#include "src/types/energy/energy_data.h"
#include "src/types/sensor/graph_today.h"
#include "src/ui/shared/theme_schedule.h"
#include "src/web/server/handlers/tile_graph_payload.h"
#include "src/web/server/handlers/web_admin_handler_utils.h"
#include "src/web/server/web_admin_utils.h"

using namespace web_admin_handlers;

namespace {

void append_key(String& json, const char* key, bool& first) {
  if (!first) json += ',';
  first = false;
  json += '"';
  appendJsonEscaped(json, key);
  json += "\":";
}

}  // namespace

// GET /api/tile_graphs: what the preview needs to draw the Sensor graphs and
// the Energy bars like the panel (web/admin/tiles/graph-preview.js): the day
// of every graph the panel keeps, today's hours of every Energy source it
// has, the panel's own day and the daylight hours. Only what is in memory;
// nothing is asked from the Bridge. Apart from /api/sensor_values, which the
// page reads far more often.
void WebAdminServer::handleGetTileGraphs() {
  webAdminMarkActivity();
  String json;
  json.reserve(16384);
  json += '{';

  const int64_t now = static_cast<int64_t>(time(nullptr));
  int64_t day_start = 0, day_end = 0;
  if (graph_today::local_day(now, day_start, day_end)) {
    char text[96];
    snprintf(text, sizeof(text), "\"now\":%lld,\"day_start\":%lld,\"day_end\":%lld,", static_cast<long long>(now),
             static_cast<long long>(day_start), static_cast<long long>(day_end));
    json += text;
  }

  // The hours of the bars "daylight only" (types/energy/renderer.cpp
  // bar_hours_for).
  int16_t rise = -1, set = -1;
  int8_t up = -1;
  const energy_bar_hours::Range hours = theme_schedule::sun_today(rise, set, up)
                                            ? energy_bar_hours::daylight(rise, set, up)
                                            : energy_bar_hours::fallback();
  json += "\"daylight\":[";
  json += hours.first;
  json += ',';
  json += hours.last;
  json += "],\"graphs\":{";

  bool first = true;
  tile_graph_days::each_day(millis(), [&](const char* entity, const char* payload, uint32_t age_ms) {
    String day;
    day.reserve(strlen(payload) + 32);
    if (!tile_graph_payload::append_day(day, payload, age_ms / 1000)) return;
    append_key(json, entity, first);
    json += day;
  });

  json += "},\"energy\":{";
  first = true;
  std::vector<String> ids;
  energy_append_cached_entity_ids(ids);
  for (const String& id : ids) {
    EnergyEntryData entry;
    if (!energy_find_entry(id, "day", entry)) continue;
    append_key(json, id.c_str(), first);
    json += '[';
    for (uint8_t i = 0; i < 24; ++i) {
      if (i) json += ',';
      if (i < entry.value_count && entry.value_valid[i] && isfinite(entry.values[i])) {
        char value[24];
        snprintf(value, sizeof(value), "%g", static_cast<double>(entry.values[i]));
        json += value;
      } else {
        json += "null";
      }
    }
    json += ']';
  }
  json += "}}";
  sendBesideDisplay(server, 200, "application/json", std::move(json));
}
