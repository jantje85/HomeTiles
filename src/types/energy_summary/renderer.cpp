#include "src/types/energy_summary/renderer.h"

#include <Arduino.h>
#include <stdio.h>

#include "src/core/config/config_manager.h"
#include "src/core/i18n/i18n.h"
#include "src/fonts/ui_fonts.h"
#include "src/network/bridge/ha_bridge_config.h"
#include "src/tiles/config/tile_geometry.h"
#include "src/tiles/runtime/tile_icon_source.h"
#include "src/tiles/runtime/tile_renderer_fonts.h"
#include "src/tiles/runtime/tile_renderer_shared.h"
#include "src/types/energy_summary/summary_model.h"
#include "src/ui/popups/energy/energy_popup.h"
#include "src/ui/shared/tone_color.h"
#include "src/ui/shared/ui_surface_style.h"
#include "src/ui/shared/ui_theme.h"

// Today's energy and costs (HA spec 2026-11-26-panel-energy-page-design.md),
// laid out like the HA "Energy and costs" card: Came from, Went to, Cost
// today. Home Assistant packs the figures into one state
// (summary_model.h); the tile redraws from the entity cache in the loop
// (process_energy_summary_updates), like the Power flow.

namespace {

using energy_summary::Summary;
using energy_summary::Value;

// The HA card's colors (cards/energy-summary-card.js in the HA workspace).
constexpr uint32_t kSolar = 0xEF9F27;
constexpr uint32_t kBattery = 0x1D9E75;
constexpr uint32_t kGrid = 0x378ADD;
constexpr uint32_t kHouse = 0x7F77DD;
constexpr uint32_t kHeatPump = 0xD85A30;
constexpr uint32_t kGood = 0x43A047;
constexpr const char* kMissing = "\xE2\x80\x93";  // en dash, in the panel fonts

constexpr uint8_t kMaxTiles = 8;

struct FlowRow {
  lv_obj_t* name = nullptr;
  lv_obj_t* value = nullptr;
  lv_obj_t* pct = nullptr;  // the share of the column, like the HA card's
  lv_obj_t* fill = nullptr;
  int bar_width = 0;
};

struct SummaryState {
  lv_obj_t* card = nullptr;
  String entity;
  String cost_source;
  String shown_text;
  bool has_shown = false;
  bool dirty = false;
  FlowRow came[3];
  FlowRow went[4];
  lv_obj_t* came_total = nullptr;
  lv_obj_t* went_total = nullptr;
  lv_obj_t* cost = nullptr;
  lv_obj_t* money_value[4] = {};
  // The market average, grey, beside the paid price (user 2026-11-27: the
  // two looked like the same value twice).
  lv_obj_t* market = nullptr;
};

SummaryState* g_tiles[kMaxTiles] = {};
bool g_any_dirty = false;

const i18n::Strings& tr() { return i18n::strings(configManager.getConfig().language); }

// A clearly dimmer grey for the market average: the dark theme's
// text_secondary (#D8DEE9) is almost white beside the paid price.
uint32_t muted_text() { return ui_theme::light() ? 0x6E6E6E : 0x8C8C8C; }

lv_obj_t* make_label(lv_obj_t* parent, const lv_font_t* font, uint32_t color, int x, int y, int width,
                     lv_text_align_t align, const char* text) {
  lv_obj_t* label = lv_label_create(parent);
  set_label_style(label, lv_color_hex(color), font);
  lv_label_set_long_mode(label, LV_LABEL_LONG_DOT);
  lv_obj_set_width(label, width > 1 ? width : 1);
  // One line high: LVGL shortens a text with "…" only at a fixed height; at
  // its content height it wraps onto the bar below (final review 2026-11-27).
  lv_obj_set_height(label, lv_font_get_line_height(font));
  lv_obj_set_style_text_align(label, align, 0);
  lv_obj_set_pos(label, x, y);
  lv_label_set_text(label, text);
  lv_obj_remove_flag(label, LV_OBJ_FLAG_CLICKABLE);
  return label;
}

lv_obj_t* make_box(lv_obj_t* parent, int x, int y, int w, int h, uint32_t color, lv_opa_t opa) {
  lv_obj_t* box = lv_obj_create(parent);
  lv_obj_remove_style_all(box);
  lv_obj_set_pos(box, x, y);
  lv_obj_set_size(box, w > 0 ? w : 0, h);
  lv_obj_set_style_radius(box, h / 2, 0);
  lv_obj_set_style_bg_color(box, lv_color_hex(color), 0);
  lv_obj_set_style_bg_opa(box, opa, 0);
  lv_obj_remove_flag(box, LV_OBJ_FLAG_CLICKABLE);
  lv_obj_remove_flag(box, LV_OBJ_FLAG_SCROLLABLE);
  return box;
}

// One column of rows (name, kWh, share in percent, a bar with the share).
int build_rows(lv_obj_t* card, FlowRow* rows, const char* const* names, const uint32_t* colors, int count, int x,
               int y, int width, int row_h, const lv_font_t* font) {
  const lv_font_t* pct_font = &ui_font_16;
  const int pct_w = width / 6 > 40 ? width / 6 : 40;
  const int value_w = width * 3 / 10;
  const int name_w = width - value_w - pct_w - 6;
  const int line_h = lv_font_get_line_height(font);
  const int pct_dy = (line_h - lv_font_get_line_height(pct_font)) / 2;
  const int bar_h = tile_layout::scale_480(4) > 3 ? tile_layout::scale_480(4) : 3;
  for (int i = 0; i < count; ++i) {
    const int top = y + i * row_h;
    rows[i].name = make_label(card, font, ui_theme::text(), x, top, name_w, LV_TEXT_ALIGN_LEFT, names[i]);
    rows[i].value = make_label(card, font, ui_theme::text(), x + width - pct_w - value_w, top, value_w,
                               LV_TEXT_ALIGN_RIGHT, kMissing);
    rows[i].pct = make_label(card, pct_font, ui_theme::text_secondary(), x + width - pct_w, top + pct_dy, pct_w,
                             LV_TEXT_ALIGN_RIGHT, "");
    make_box(card, x, top + line_h + 2, width, bar_h, ui_theme::text_secondary(), LV_OPA_20);
    rows[i].fill = make_box(card, x, top + line_h + 2, 0, bar_h, colors[i], LV_OPA_COVER);
    rows[i].bar_width = width;
  }
  return y + count * row_h;
}

void format_kwh(const Value& v, char* out, size_t n) {
  if (!v.has) {
    snprintf(out, n, "%s", kMissing);
    return;
  }
  snprintf(out, n, "%.1f", static_cast<double>(v.v));
}

void show_rows(FlowRow* rows, const Value* values, int count, lv_obj_t* total_label) {
  const float column_total = energy_summary::total(values, count);
  char text[32];
  bool any = false;
  for (int i = 0; i < count; ++i) {
    format_kwh(values[i], text, sizeof(text));
    lv_label_set_text(rows[i].value, text);
    const int pct = energy_summary::share_pct(values[i], column_total);
    lv_obj_set_width(rows[i].fill, rows[i].bar_width * pct / 100);
    snprintf(text, sizeof(text), "%d%%", pct);
    lv_label_set_text(rows[i].pct, values[i].has ? text : "");
    any = any || values[i].has;
  }
  const auto& t = tr();
  if (any) {
    snprintf(text, sizeof(text), "%.1f kWh", static_cast<double>(column_total));
  } else {
    snprintf(text, sizeof(text), "%s", kMissing);
  }
  String line = String(t.energy_summary_total) + "  " + text;
  lv_label_set_text(total_label, line.c_str());
}

void set_eur(lv_obj_t* label, const Value& v, bool plus, uint32_t positive_color) {
  char text[24];
  if (!v.has || energy_summary::format_eur(v.v, 2, plus, text, sizeof(text)) < 0) {
    lv_label_set_text(label, kMissing);
    lv_obj_set_style_text_color(label, lv_color_hex(ui_theme::text()), 0);
    return;
  }
  lv_label_set_text(label, text);
  lv_obj_set_style_text_color(label, lv_color_hex(v.v > 0.004f ? positive_color : ui_theme::text()), 0);
}

void show(SummaryState& st, const String& text) {
  Summary s;
  if (!energy_summary::parse(text.c_str(), s)) s = Summary();  // unavailable: every value "–"
  show_rows(st.came, s.came, 3, st.came_total);
  show_rows(st.went, s.went, 4, st.went_total);

  char buf[64];
  char eur[24];
  float net = 0.0f;
  if (energy_summary::net_cost(s, net) && energy_summary::format_eur(net, 2, false, eur, sizeof(eur)) >= 0) {
    lv_label_set_text(st.cost, eur);
  } else {
    lv_label_set_text(st.cost, kMissing);
  }

  // Bought: kWh and EUR.
  char kwh[16];
  format_kwh(s.came[2], kwh, sizeof(kwh));
  if (s.bought_eur.has && energy_summary::format_eur(s.bought_eur.v, 2, false, eur, sizeof(eur)) >= 0) {
    snprintf(buf, sizeof(buf), "%s kWh  %s", kwh, eur);
  } else {
    snprintf(buf, sizeof(buf), "%s kWh  %s", kwh, kMissing);
  }
  lv_label_set_text(st.money_value[0], buf);

  // Sold: kWh and +EUR (green).
  format_kwh(s.went[3], kwh, sizeof(kwh));
  const bool sold_ok = s.sold_eur.has && energy_summary::format_eur(s.sold_eur.v, 2, true, eur, sizeof(eur)) >= 0;
  snprintf(buf, sizeof(buf), "%s kWh  %s", kwh, sold_ok ? eur : kMissing);
  lv_label_set_text(st.money_value[1], buf);
  lv_obj_set_style_text_color(st.money_value[1],
                              lv_color_hex(sold_ok && s.sold_eur.v > 0.004f ? kGood : ui_theme::text()), 0);

  // Paid per kWh (3 decimals) and the market average.
  float paid = 0.0f;
  char paid_text[24];
  char market_text[24];
  if (!energy_summary::paid_per_kwh(s, paid) || energy_summary::format_eur(paid, 3, false, paid_text, sizeof(paid_text)) < 0) {
    snprintf(paid_text, sizeof(paid_text), "%s", kMissing);
  }
  // 3 decimals, like the paid price on the line above.
  if (!s.market.has || energy_summary::format_eur(s.market.v, 3, false, market_text, sizeof(market_text)) < 0) {
    snprintf(market_text, sizeof(market_text), "%s", kMissing);
  }
  lv_label_set_text(st.money_value[2], paid_text);
  snprintf(buf, sizeof(buf), "%s %s", tr().energy_summary_market, market_text);
  lv_label_set_text(st.market, buf);

  // Saved by solar + battery (green when positive).
  set_eur(st.money_value[3], s.saved, false, kGood);
}

void refresh(SummaryState& st) {
  st.dirty = false;
  String payload;
  if (!tile_icon_source::cached_payload(st.entity, payload)) payload = haBridgeConfig.findSensorInitialValue(st.entity);
  payload.trim();
  if (st.has_shown && payload == st.shown_text) return;
  st.shown_text = payload;
  st.has_shown = true;
  show(st, payload);
}

void card_delete_cb(lv_event_t* e) {
  if (lv_event_get_code(e) != LV_EVENT_DELETE) return;
  SummaryState* st = static_cast<SummaryState*>(lv_event_get_user_data(e));
  if (!st) return;
  for (SummaryState*& slot : g_tiles) {
    if (slot == st) slot = nullptr;
  }
  delete st;
}

// A tap: the cost source's Energy popup, net cost per day (Month).
void card_click_cb(lv_event_t* e) {
  if (lv_event_get_code(e) != LV_EVENT_SHORT_CLICKED) return;
  SummaryState* st = static_cast<SummaryState*>(lv_event_get_user_data(e));
  if (!st || !st->cost_source.length()) return;
  EnergyPopupInit init;
  init.entity_id = st->cost_source;
  init.title = tr().energy_summary_net_cost;
  init.icon_name = "";
  init.unit = "\xE2\x82\xAC";
  init.decimals = 2;
  init.start_period = "month";
  lv_obj_t* card = static_cast<lv_obj_t*>(lv_event_get_current_target(e));
  init.bg_color = tile_icon_source::popup_background(card, lv_color_to_u32(lv_obj_get_style_bg_color(card, LV_PART_MAIN)) & 0xFFFFFF);
  finish_press_before_popup(e);
  show_energy_popup(init);
}

}  // namespace

lv_obj_t* render_energy_summary_tile(lv_obj_t* parent, int col, int row, const Tile& tile, uint8_t index,
                                     GridType grid_type) {
  (void)index;
  (void)grid_type;
  if (!parent) {
    Serial.println("[TileRenderer] ERROR: parent NULL for energy summary tile");
    return nullptr;
  }
  lv_obj_t* card = lv_button_create(parent);
  if (!card) return nullptr;
  const bool show_card = tile.sensor_display_mode != 1;
  const uint32_t card_color = tileBgColorOrDefault(tile, tileDefaultBgColor());
  lv_obj_set_style_bg_color(card, lv_color_hex(card_color), LV_PART_MAIN | LV_STATE_DEFAULT);
  lv_obj_set_style_bg_grad_dir(card, LV_GRAD_DIR_NONE, LV_PART_MAIN | LV_STATE_DEFAULT);
  const uint32_t pressed_color = tone_color::pressed_card(card_color);
  lv_obj_set_style_bg_color(card, lv_color_hex(pressed_color), LV_PART_MAIN | LV_STATE_PRESSED);
  lv_obj_set_style_bg_grad_dir(card, LV_GRAD_DIR_NONE, LV_PART_MAIN | LV_STATE_PRESSED);
  lv_obj_set_style_bg_opa(card, show_card ? LV_OPA_COVER : LV_OPA_TRANSP, 0);
  ui_surface_style::apply_radius(card, tile_layout::scale_480(22), 0);
  lv_obj_set_style_border_width(card, 0, 0);
  lv_obj_set_style_shadow_width(card, 0, 0);
  const int pad_hor = tile_layout::scale_480(20);
  const int pad_ver = tile_layout::scale_480(16);
  lv_obj_set_style_pad_hor(card, pad_hor, 0);
  lv_obj_set_style_pad_ver(card, pad_ver, 0);
  lv_obj_remove_flag(card, LV_OBJ_FLAG_SCROLLABLE);
  disable_pressed_button_animation(card);
  place_tile_card(card, col, row, tile);

  SummaryState* st = new SummaryState();
  st->card = card;
  st->entity = tile.sensor_entity;
  st->cost_source = tile.flow_entities.length() ? tile.flow_entities : String("grid_total_cost");

  // The inner box: three columns, Cost today a little wider.
  const int width = tile_geometry::extent(tile.col, tile.span_w, GRID_CELL_W, GRID_GAP) - 2 * pad_hor;
  const int height = tile_geometry::extent(tile.row, tile.span_h, GRID_CELL_H, GRID_GAP) - 2 * pad_ver;
  const int gap = tile_layout::scale_480(24);
  const int col_w = (width - 2 * gap) * 10 / 32;
  const int money_w = width - 2 * gap - 2 * col_w;
  const int x0 = 0;
  const int x1 = col_w + gap;
  const int x2 = 2 * (col_w + gap);

  const lv_font_t* head_font = &ui_font_16;
  const lv_font_t* row_font = &ui_font_20;
  const int head_h = lv_font_get_line_height(head_font) + tile_layout::scale_480(8);
  const int total_h = lv_font_get_line_height(head_font) + tile_layout::scale_480(8);
  int row_h = (height - head_h - total_h) / 4;
  if (row_h < lv_font_get_line_height(row_font) + 8) row_h = lv_font_get_line_height(row_font) + 8;

  const auto& t = tr();
  make_label(card, head_font, ui_theme::text_secondary(), x0, 0, col_w, LV_TEXT_ALIGN_LEFT, t.energy_summary_came_from);
  make_label(card, head_font, ui_theme::text_secondary(), x1, 0, col_w, LV_TEXT_ALIGN_LEFT, t.energy_summary_went_to);
  make_label(card, head_font, ui_theme::text_secondary(), x2, 0, money_w, LV_TEXT_ALIGN_LEFT, t.energy_summary_cost_today);

  const char* came_names[3] = {t.energy_summary_solar, t.energy_summary_battery, t.energy_summary_grid};
  const uint32_t came_colors[3] = {kSolar, kBattery, kGrid};
  const char* went_names[4] = {t.energy_summary_house, t.energy_summary_heat_pump, t.energy_summary_battery,
                               t.energy_summary_grid_sold};
  const uint32_t went_colors[4] = {kHouse, kHeatPump, kBattery, kGrid};
  build_rows(card, st->came, came_names, came_colors, 3, x0, head_h, col_w, row_h, row_font);
  build_rows(card, st->went, went_names, went_colors, 4, x1, head_h, col_w, row_h, row_font);
  const int total_y = height - lv_font_get_line_height(head_font);
  st->came_total = make_label(card, head_font, ui_theme::text_secondary(), x0, total_y, col_w, LV_TEXT_ALIGN_LEFT, "");
  st->went_total = make_label(card, head_font, ui_theme::text_secondary(), x1, total_y, col_w, LV_TEXT_ALIGN_LEFT, "");

  // Cost today: the net cost large, then bought, sold, paid and saved.
  const lv_font_t* big_font = &ui_font_40;
  st->cost = make_label(card, big_font, ui_theme::text(), x2, head_h - tile_layout::scale_480(4), money_w,
                        LV_TEXT_ALIGN_LEFT, kMissing);
  const char* money_names[4] = {t.energy_summary_bought, t.energy_summary_sold, t.energy_summary_paid_per_kwh,
                                t.energy_summary_saved};
  const int money_top = head_h + lv_font_get_line_height(big_font) + tile_layout::scale_480(6);
  const int money_line = (height - money_top) / 4;
  const lv_font_t* money_font = &ui_font_16;
  for (int i = 0; i < 4; ++i) {
    const int y = money_top + i * money_line;
    // Bought, sold and paid have short labels and long values; Saved the
    // other way round.
    const int value_w = i == 3 ? money_w * 2 / 5 : money_w * 3 / 5;
    make_label(card, money_font, ui_theme::text_secondary(), x2, y, money_w - value_w, LV_TEXT_ALIGN_LEFT,
               money_names[i]);
    st->money_value[i] = make_label(card, money_font, ui_theme::text(), x2 + money_w - value_w, y, value_w,
                                    LV_TEXT_ALIGN_RIGHT, kMissing);
    // The grey market average on its own line under the paid price (a money
    // line has room for two text lines; beside it, it was cut short).
    if (i == 2) {
      st->market = make_label(card, money_font, muted_text(), x2 + money_w - value_w,
                              y + lv_font_get_line_height(money_font), value_w, LV_TEXT_ALIGN_RIGHT, "");
    }
  }

  lv_obj_add_event_cb(card, card_delete_cb, LV_EVENT_DELETE, st);
  lv_obj_add_event_cb(card, card_click_cb, LV_EVENT_SHORT_CLICKED, st);

  bool registered = false;
  for (SummaryState*& slot : g_tiles) {
    if (slot) continue;
    slot = st;
    registered = true;
    break;
  }
  if (!registered) {
    Serial.printf("[EnergySummary] More than %u tiles; this one does not follow states\n",
                  static_cast<unsigned>(kMaxTiles));
  }
  refresh(*st);
  return card;
}

bool energy_summary_entity_changed(const char* entity_id) {
  if (!entity_id || !*entity_id) return false;
  bool used = false;
  for (SummaryState* st : g_tiles) {
    if (!st || !st->entity.equalsIgnoreCase(entity_id)) continue;
    st->dirty = true;
    used = true;
  }
  if (used) g_any_dirty = true;
  return used;
}

void process_energy_summary_updates() {
  if (!g_any_dirty) return;
  g_any_dirty = false;
  for (SummaryState* st : g_tiles) {
    if (st && st->dirty) refresh(*st);
  }
}
