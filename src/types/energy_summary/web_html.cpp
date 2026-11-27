#include "src/types/energy_summary/web_html.h"

#include "src/core/config/config_manager.h"
#include "src/core/i18n/i18n.h"
#include "src/web/server/web_admin_utils.h"

namespace {
// Shown in the Cost history picker while it is empty (normalizeFlowEntities
// stores this default).
const char* const kDefaultCostSource = "grid_total_cost";
}  // namespace

// The Energy summary's settings: the entity whose state holds today's
// figures (summary_model.h), the Energy source its tap opens (Cost history,
// default grid_total_cost) and the card (in Color, like the Power flow's).
void append_energy_summary_fields_html(String& html, const String& tab_id) {
  const char* language = configManager.getConfig().language;
  const auto& tr = i18n::strings(language);
  html += R"html(
            <!-- Energy Summary Fields -->
            <div id=")html";
  html += tab_id;
  html += R"html(_energy_summary_fields" class="type-fields" data-auto-title=")html";
  appendHtmlEscaped(html, tr.tile_type_energy_summary);
  html += R"html(" data-auto-icon="lightning-bolt">
              <div class="tile-place" data-tile-place="top">
                )html";
  appendEntityPickerField(html, tab_id, "energy_summary_entity", tr.sensor_entity, "sensors");
  html += R"html(
                <p class="hint">)html";
  appendHtmlEscaped(html, tr.energy_summary_entity_hint);
  html += R"html(</p>
                )html";
  appendEntityPickerField(html, tab_id, "energy_summary_cost_source", tr.energy_summary_cost_source, "energy",
                          kDefaultCostSource);
  html += R"html(
              </div>
              <div class="tile-place" data-tile-place="color">
                <label class="inline-checkbox"><input type="checkbox" id=")html";
  html += tab_id;
  html += R"html(_energy_summary_show_card" checked> )html";
  appendHtmlEscaped(html, i18n::power_flow_label(language, i18n::PowerFlowLabel::ShowCard));
  html += R"html(</label>
              </div>
            </div>
)html";
}
