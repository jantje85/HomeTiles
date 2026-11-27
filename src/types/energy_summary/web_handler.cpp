#include "src/types/energy_summary/web_handler.h"

// A partial request keeps what it does not name (copy/paste and import send
// all three fields, the live editor one at a time).
void apply_energy_summary_fields_from_request(WebServer& server, Tile& tile) {
  // A tile turned into an Energy summary drops what the former type kept.
  tile.sensor_unit = "";
  tile.key_code = 0;
  tile.key_modifier = 0;
  if (tile.sensor_display_mode > 1) tile.sensor_display_mode = 0;

  if (server.hasArg("energy_summary_entity")) {
    tile.sensor_entity = server.arg("energy_summary_entity");
  } else if (server.hasArg("sensor_entity")) {
    tile.sensor_entity = server.arg("sensor_entity");
  }
  tile.sensor_entity.trim();

  // The tap's Energy source (Tile::flow_entities, tile_config.h).
  if (server.hasArg("energy_summary_cost_source")) tile.flow_entities = server.arg("energy_summary_cost_source");
  normalizeFlowEntities(tile);

  // Show card: display mode 0 draws the card, 1 leaves it out.
  if (server.hasArg("energy_summary_show_card")) {
    const String value = server.arg("energy_summary_show_card");
    const bool on = value == "1" || value.equalsIgnoreCase("true") || value.equalsIgnoreCase("on");
    tile.sensor_display_mode = on ? 0 : 1;
  }
}
