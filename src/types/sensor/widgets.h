#pragma once

#include <stdint.h>
#include <lvgl.h>

struct SensorTileWidgets {
  lv_obj_t* value_label = nullptr;
  // Icon for per-tile color rules; recolored only on state updates.
  lv_obj_t* icon_label = nullptr;
  lv_obj_t* unit_label = nullptr;
  lv_obj_t* gauge = nullptr;
  // The gauge's bounds with their decimals (gauge_range.h).
  float gauge_min = 0;
  float gauge_max = 100;
  lv_obj_t* chart = nullptr;
  lv_chart_series_t* series = nullptr;
  // millis() when the graph last got its day (apply_tile_graph_history), 0
  // before: a page shown from the cache knows its graphs' age by it.
  uint32_t graph_day_ms = 0;
  // A look below the header (sensor_look_view, display modes 3 and up).
  lv_obj_t* look = nullptr;
  // Number/Select/Date-Time: what the value label shows (refresh_editable_tile),
  // 0 before the first refresh.
  uint32_t editable_hash = 0;
};
