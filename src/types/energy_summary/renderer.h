#pragma once

#include <lvgl.h>
#include "src/tiles/config/tile_config.h"
#include "src/tiles/runtime/tile_renderer.h"
#include "src/types/energy_summary/summary_updates.h"

// Today's energy and costs in three columns (came from, went to, cost today)
// from one entity's packed state (summary_model.h). A tap opens the Energy
// popup of the tile's cost source on Month, a bar per day.
lv_obj_t* render_energy_summary_tile(lv_obj_t* parent,
                                     int col,
                                     int row,
                                     const Tile& tile,
                                     uint8_t index,
                                     GridType grid_type);
