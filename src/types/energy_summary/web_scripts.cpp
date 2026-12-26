#include "src/types/energy_summary/web_scripts.h"

#include "src/core/config/config_manager.h"
#include "src/core/i18n/i18n.h"
#include "src/fonts/ui_fonts.h"
#include "src/tiles/runtime/tile_renderer_fonts.h"

namespace {

void append_js_string(String& html, const char* value) {
  html += "'";
  for (const char* c = value ? value : ""; *c; ++c) {
    switch (*c) {
      case '\\': html += "\\\\"; break;
      case '\'': html += "\\'"; break;
      case '\r': break;
      case '\n': html += "\\n"; break;
      case '<': html += "\\x3c"; break;
      default: html += *c; break;
    }
  }
  html += "'";
}

}  // namespace

// The editable JavaScript lives in src/types/energy_summary/admin.js, bundled
// into src/web/assets/admin.js. The preview draws with the panel's texts and
// sizes (renderer.cpp), handed over here.
void append_energy_summary_scripts(String& html) {
  const auto& tr = i18n::strings(configManager.getConfig().language);
  const struct {
    const char* key;
    const char* text;
  } texts[] = {
      {"cameFrom", tr.energy_summary_came_from},
      {"wentTo", tr.energy_summary_went_to},
      {"costToday", tr.energy_summary_cost_today},
      {"total", tr.energy_summary_total},
      {"solar", tr.energy_summary_solar},
      {"battery", tr.energy_summary_battery},
      {"grid", tr.energy_summary_grid},
      {"house", tr.energy_summary_house},
      {"heatPump", tr.energy_summary_heat_pump},
      {"gridSold", tr.energy_summary_grid_sold},
      {"bought", tr.energy_summary_bought},
      {"sold", tr.energy_summary_sold},
      {"paid", tr.energy_summary_paid_per_kwh},
      {"market", tr.energy_summary_market},
      {"saved", tr.energy_summary_saved},
  };
  html += "  <script>\n  const ENERGY_SUMMARY_I18N = Object.freeze({\n";
  for (const auto& entry : texts) {
    html += "    ";
    html += entry.key;
    html += ": ";
    append_js_string(html, entry.text);
    html += ",\n";
  }
  char layout[240];
  snprintf(layout, sizeof(layout),
           "  });\n  const ENERGY_SUMMARY_LAYOUT = Object.freeze({padH: %d, padV: %d, gap: %d, space8: %d, space6: %d, "
           "space4: %d, line16: %d, line20: %d, line40: %d});\n  </script>\n",
           static_cast<int>(tile_layout::scale_480(20)), static_cast<int>(tile_layout::scale_480(16)),
           static_cast<int>(tile_layout::scale_480(24)), static_cast<int>(tile_layout::scale_480(8)),
           static_cast<int>(tile_layout::scale_480(6)), static_cast<int>(tile_layout::scale_480(4)),
           static_cast<int>(lv_font_get_line_height(&ui_font_16)), static_cast<int>(lv_font_get_line_height(&ui_font_20)),
           static_cast<int>(lv_font_get_line_height(&ui_font_40)));
  html += layout;
}
