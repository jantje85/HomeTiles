// Energy summary tile type (HA spec 2026-11-26-panel-energy-page-design.md):
// one entity (sensor_entity) whose state holds today's figures, and the
// Energy source its tap opens (Cost history, in the flow_entities sidecar,
// default grid_total_cost). The cost source is a Bridge energy id, not a
// Home Assistant entity, so it is never subscribed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const read = (file) => readFileSync(join(repoRoot, file), "utf8");

const tileType = read("src/types/tile_type.h");
const policy = read("src/types/tile_type_policy.h");
const config = read("src/tiles/config/tile_config.h");
const registry = read("src/types/types_registry.cpp");
const search = read("src/network/bridge/entity_search.cpp");
const configCpp = read("src/tiles/config/tile_config.cpp");
const tilesJson = read("src/web/server/handlers/web_admin_tiles.cpp");
const handler = read("src/types/energy_summary/web_handler.cpp");
const html = read("src/types/energy_summary/web_html.cpp");
const admin = read("src/types/energy_summary/admin.js");
const bundle = read("src/web/admin/bundle.json");
const editor = read("src/web/admin/tiles/editor.js");
const importExport = read("src/web/admin/tiles/import-export.js");
const layout = read("src/web/admin/tiles/layout.js");
const i18nH = read("src/core/i18n/i18n.h");
const i18nCpp = read("src/core/i18n/i18n.cpp");
const tabs = read("src/ui/tabs/tiles/tab_tiles_unified.cpp");
const updates = read("src/tiles/runtime/tile_update_service.h");

// A fork-only persisted id far above upstream's (the next upstream type
// would be 30 and must never read a stored Energy summary as its own).
assert.match(tileType, /TILE_VACUUM = 29,(?:\s*\/\/[^\n]*)*\s*TILE_ENERGY_SUMMARY = 200\s*\};/);

// It stores its entity and subscribes to its state like a Sensor.
for (const fn of ["entityTileStoresSensorEntity", "tileTypeSubscribesDynamicState", "tileTypeHasDynamicMqttRoute"]) {
  const body = policy.slice(policy.indexOf(fn), policy.indexOf("}", policy.indexOf(fn)));
  assert.match(body, /TILE_ENERGY_SUMMARY/, `${fn} includes the Energy summary`);
}
// Its entity is declared to the Bridge as a sensor.
assert.match(search, /if \(type == TILE_ENERGY_SUMMARY\) return "sensors";/);

// The cost source rides in the flow_entities sidecar but is never a route.
assert.match(config, /type == TILE_SENSOR \|\| type == TILE_ENERGY_SUMMARY;/);
assert.match(configCpp, /if \(!tileKeepsFlowEntities\(out\[i\]\.type\) \|\| out\[i\]\.type == TILE_ENERGY_SUMMARY\) continue;/);
assert.match(configCpp, /tileKeepsFlowEntities\(full\.tiles\[i\]\.type\) && full\.tiles\[i\]\.type != TILE_ENERGY_SUMMARY/);

// normalizeFlowEntities (first line, trimmed, no domain check, default
// grid_total_cost) runs on the host in tiles/test-power-flow-persistence.mjs.

// Registered with its renderer, form and scripts; translated name.
assert.match(registry, /#include "src\/types\/energy_summary\/renderer\.h"/);
assert.match(registry, /TILE_ENERGY_SUMMARY,\s*"Energy summary",\s*"energy-summary",\s*"energy_summary",\s*"energy_summary",/);
assert.match(registry, /case TILE_ENERGY_SUMMARY: return tr\.tile_type_energy_summary;/);

// Web form: the entity, the cost source and Show card; JSON emits them.
assert.match(html, /appendEntityPickerField\(html, tab_id, "energy_summary_entity", [^;]*"sensors"/);
assert.match(html, /appendEntityPickerField\(html, tab_id, "energy_summary_cost_source", [^;]*"energy"/);
assert.match(html, /energy_summary_show_card/);
assert.match(handler, /server\.arg\("energy_summary_entity"\)/);
assert.match(handler, /server\.arg\("energy_summary_cost_source"\)/);
assert.match(handler, /server\.arg\("energy_summary_show_card"\)/);
assert.match(tilesJson, /if \(tile\.type == TILE_ENERGY_SUMMARY\) \{[^}]*energy_summary_cost_source[^}]*energy_summary_show_card/s);

// Web Admin scripts: load/save/reset, live binding, import, minimum 4x2.
assert.match(bundle, /"src\/types\/energy_summary\/admin\.js"/);
for (const fn of ["loadEnergySummaryFields", "saveEnergySummaryFields", "resetEnergySummaryFields"]) {
  assert.match(admin, new RegExp(`function ${fn}\\(`));
}
assert.match(admin, /formData\.append\('energy_summary_cost_source'/);
assert.match(editor, /energy_summary_entity[\s\S]*energy_summary_cost_source[\s\S]*energy_summary_show_card/);
assert.match(importExport, /safeType === 200\) \{[^}]*energy_summary_cost_source/s);
// (Host tests extract these functions one by one, so they carry the numbers:
// 200 = the type, 4x2 the minimum.)
assert.match(layout, /if \(Number\(type\) === 200\) return \[Math\.min\(4, placeCols\(\)\), Math\.min\(2, placeRows\(\)\)\];/);
// Final review 2026-11-27, Important 2: no path offers less than 4x2 —
// dragging, the span inputs and the saved layout all hold the minimum.
const dragResize = read("src/web/admin/tiles/drag-resize.js");
const typeSelection = read("src/web/admin/tiles/type-selection.js");
const resize = dragResize.slice(dragResize.indexOf("function buildResizeCandidate("));
assert.match(resize.slice(0, 1600), /const isSummary = Number\(typeValue\) === 200;/);
assert.match(resize.slice(0, 1600), /isSummary \? Math\.min\(4, placeCols\(tab\)\)/);
assert.match(resize.slice(0, 1600), /isSummary \? Math\.min\(2, placeRows\(tab\)\)/);
const update = typeSelection.slice(typeSelection.indexOf("function updateTileType("));
assert.match(update.slice(0, 1600), /const summaryType = Number\(typeValue\) === 200;/);
assert.match(update.slice(0, 1600), /summaryType \? Math\.min\(4, placeCols\(tab\)\)/);
assert.match(update.slice(0, 1600), /summaryType \? Math\.min\(2, availableRows\)/);
const normalize = layout.slice(layout.indexOf("function normalizeLayoutForTileType("));
assert.match(normalize.slice(0, 2500), /\} else if \(Number\(typeValue\) === 200\) \{[\s\S]*?const minW = Math\.min\(4, cols\);\s*const minH = Math\.min\(2, rows\);/);

// The tile redraws from the cache in the loop, like the Power flow.
assert.match(tabs, /energy_summary_entity_changed\(entity_id\)/);
assert.match(updates, /process_energy_summary_updates\(\);/);

// Texts in all 8 locales, appended after the Sensor's forecast hint.
const FIELDS = ["tile_type_energy_summary", "energy_summary_entity_hint", "energy_summary_cost_source",
  "energy_summary_came_from", "energy_summary_went_to", "energy_summary_cost_today", "energy_summary_net_cost",
  "energy_summary_total", "energy_summary_solar", "energy_summary_battery", "energy_summary_grid",
  "energy_summary_house", "energy_summary_heat_pump", "energy_summary_grid_sold", "energy_summary_bought",
  "energy_summary_sold", "energy_summary_paid_per_kwh", "energy_summary_market", "energy_summary_saved"];
const fieldBlock = FIELDS.map((f) => `  const char\\* ${f};`).join("\\s*");
assert.match(i18nH, new RegExp(`const char\\* sensor_forecast_entity_hint;(?:\\s*//[^\\n]*)*\\s*${fieldBlock}`));
assert.equal((i18nCpp.match(/"Saved by solar \+ battery"|"Gespart durch Solar \+ Batterie"|"Économisé grâce au solaire \+ batterie"|"Zaoszczędzone dzięki słońcu \+ baterii"|"Ušetřeno díky soláru \+ baterii"|"Ahorrado con solar \+ batería"|"Ušetrené vďaka solárom \+ batérii"|"Сэкономлено солнцем \+ батареей"/g) || []).length, 8);

console.log("Energy summary tile type passed");
