// Energy summary tile renderer (HA spec 2026-11-26-panel-energy-page-design.md):
// three columns from the packed state, redrawn from the entity cache in the
// loop only when the text changed; a tap opens the cost source's Energy
// popup on Month. LVGL itself is not built here, so these are wiring checks.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const renderer = readFileSync(join(repoRoot, "src/types/energy_summary/renderer.cpp"), "utf8");

assert.match(renderer, /#include "src\/types\/energy_summary\/summary_model\.h"/);

// Redraw only when the state text differs from the one shown.
assert.match(renderer, /if \(st\.has_shown && payload == st\.shown_text\) return;/);
assert.match(renderer, /tile_icon_source::cached_payload\(st\.entity, payload\)/);

// A text that does not parse shows every value as missing (unavailable).
assert.match(renderer, /if \(!energy_summary::parse\(text\.c_str\(\), s\)\) s = Summary\(\);/);
assert.match(renderer, /kMissing = "\\xE2\\x80\\x93"/);

// The HA card's colors.
for (const color of ["0xEF9F27", "0x1D9E75", "0x378ADD", "0x7F77DD", "0xD85A30"]) {
  assert.ok(renderer.includes(color), `color ${color}`);
}

// The tap: net cost of the cost source, EUR with 2 decimals, on Month.
const click = renderer.slice(renderer.indexOf("void card_click_cb("), renderer.indexOf("}  // namespace"));
assert.match(click, /init\.entity_id = st->cost_source;/);
assert.match(click, /init\.title = tr\(\)\.energy_summary_net_cost;/);
assert.match(click, /init\.unit = "\\xE2\\x82\\xAC";/);
assert.match(click, /init\.decimals = 2;/);
assert.match(click, /init\.start_period = "month";/);
assert.match(click, /show_energy_popup\(init\);/);

// Missing pieces never print inf or "-0.00": paid needs bought kWh, money
// goes through format_eur.
assert.match(renderer, /energy_summary::paid_per_kwh\(s, paid\)/);
assert.doesNotMatch(renderer, /%\.2f", static_cast<double>\(s\./);

// Final review 2026-11-27, Important 1: a label cut short with "…" instead
// of wrapping onto the bar below (LV_LABEL_LONG_DOT needs a fixed height).
const makeLabel = renderer.slice(renderer.indexOf("lv_obj_t* make_label("), renderer.indexOf("lv_obj_t* make_box("));
assert.match(makeLabel, /lv_label_set_long_mode\(label, LV_LABEL_LONG_DOT\);/);
assert.match(makeLabel, /lv_obj_set_height\(label, lv_font_get_line_height\(font\)\);/);

// Final review, Important 3: every row prints its share, like the HA card.
assert.match(renderer, /struct FlowRow \{[^}]*lv_obj_t\* pct = nullptr;/s);
const showRows = renderer.slice(renderer.indexOf("void show_rows("), renderer.indexOf("void set_eur("));
assert.match(showRows, /snprintf\(text, sizeof\(text\), "%d%%", pct\);/);
assert.match(showRows, /lv_label_set_text\(rows\[i\]\.pct, values\[i\]\.has \? text : ""\);/);

// The market average is its own grey label with 2 decimals, so it does not
// read as a second "paid" price (user 2026-11-27: "it shows 2 values,
// almost identical").
assert.match(renderer, /lv_obj_t\* market = nullptr;/);
const show = renderer.slice(renderer.indexOf("void show(SummaryState& st"), renderer.indexOf("void refresh(SummaryState& st"));
// 3 decimals, aligned with the paid price on the line above (user 2026-11-27).
assert.match(show, /energy_summary::format_eur\(s\.market\.v, 3, false, market_text, sizeof\(market_text\)\)/);
assert.match(show, /lv_label_set_text\(st\.market, buf\);/);
assert.doesNotMatch(show, /paid_text, tr\(\)\.energy_summary_market/);
const build = renderer.slice(renderer.indexOf("lv_obj_t* render_energy_summary_tile("));
// ...on its own line under the paid price, the full value width (user
// 2026-11-27: beside it, it read "market avg €0..." and was cut short), in a
// clearly dimmer grey: the dark theme's text_secondary (#D8DEE9) is almost
// white (user 2026-11-27: "almost no color difference").
assert.match(renderer, /uint32_t muted_text\(\) \{ return ui_theme::light\(\) \? 0x6E6E6E : 0x8C8C8C; \}/);
assert.match(build, /st->market = make_label\(card, money_font, muted_text\(\), x2 \+ money_w - value_w,\s*y \+ lv_font_get_line_height\(money_font\), value_w,/);
assert.doesNotMatch(build, /shown_w/);
const i18n = readFileSync(join(repoRoot, "src/core/i18n/i18n.cpp"), "utf8");
assert.ok(i18n.includes('"market avg"'), "English names it the market average");

console.log("Energy summary renderer passed");
