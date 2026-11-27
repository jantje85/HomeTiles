#pragma once

// Loop service of the Energy summary tiles (renderer.cpp), without LVGL for
// the callers that only route states.
//
// A cached entity state changed (tiles_update_sensor_by_entity): every
// Energy summary tile showing it redraws from the cache on the next
// process_energy_summary_updates(). True when one shows it.
bool energy_summary_entity_changed(const char* entity_id);
// Main loop (process_tile_update_queues): applies the marked tiles.
void process_energy_summary_updates();
