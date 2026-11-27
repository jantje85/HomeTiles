// Energy popup start period (HA spec 2026-11-26-panel-energy-page-design.md):
// the Energy summary tile opens the stock Energy popup on Month, a bar per
// day of net cost. Stock Energy tiles leave start_period empty and keep
// opening on Today.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const read = (file) => readFileSync(join(repoRoot, file), "utf8");

const header = read("src/ui/popups/energy/energy_popup.h");
const popup = read("src/ui/popups/energy/energy_popup.cpp");
const energyTile = read("src/types/energy/renderer.cpp");

// The init carries the period to open on; "" (and "day") is Today.
assert.match(header, /struct EnergyPopupInit \{[^}]*String start_period;/s);

// The opening selects that period instead of always Today ...
const applyInit = popup.slice(popup.indexOf("void apply_init_to_context("), popup.indexOf("void on_close_click("));
assert.match(applyInit, /ctx->shown_period = period_from_name\(init\.start_period\);/);
assert.doesNotMatch(applyInit, /ctx->shown_period = EnergyPeriod::Day;/);

// ... asks the Bridge for that period first (both opening paths) ...
const finishOpen = popup.slice(popup.indexOf("void finish_energy_popup_open("), popup.indexOf("void show_energy_popup("));
assert.match(finishOpen, /energy_request_period\(period_name\(g_energy_popup_ctx->shown_period\), true\);/);
assert.doesNotMatch(finishOpen, /energy_request_period\("day", true\);/);
const queue = popup.slice(popup.indexOf("void process_energy_popup_queue()"));
const openBranch = queue.slice(0, queue.indexOf("prefetch_next_period(g_energy_popup_ctx);"));
assert.match(openBranch, /energy_request_period\(period_name\(g_energy_popup_ctx->shown_period\), true\);/);
assert.doesNotMatch(openBranch, /energy_request_period\("day", true\);/);

// ... and reuses an open body only when it shows the requested period.
const show = popup.slice(popup.indexOf("void show_energy_popup("), popup.indexOf("void preload_energy_popup()"));
assert.match(show, /ctx->period != period_from_name\(init\.start_period\)/);
assert.doesNotMatch(show, /ctx->period != EnergyPeriod::Day/);

// Stock Energy tiles keep opening on Today.
assert.doesNotMatch(energyTile, /start_period/);

console.log("Energy popup start period passed");
