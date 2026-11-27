// Energy summary tile (HA spec 2026-11-26-panel-energy-page-design.md): Home
// Assistant packs today's figures into one state text,
// "v1|solar,battery_out,grid_in|house,heat_pump,battery_in,grid_out|bought,sold,market,saved",
// and the tile parses it here. An empty field is a missing value; anything
// else that does not fit the format makes the whole tile unavailable.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const tempRoot = mkdtempSync(join(tmpdir(), "hometiles-energy-summary-"));
const sourcePath = join(tempRoot, "energy_summary_test.cpp");
const outputPath = join(tempRoot, process.platform === "win32" ? "energy_summary_test.exe" : "energy_summary_test");

const source = String.raw`
#include "src/types/energy_summary/summary_model.h"

#include <assert.h>
#include <math.h>
#include <string.h>

using namespace energy_summary;

static bool near(float a, float b) { return fabsf(a - b) < 0.0005f; }

static bool eur_is(float v, bool plus, const char* expect) {
  char out[32];
  const int n = format_eur(v, 2, plus, out, sizeof(out));
  return n == static_cast<int>(strlen(expect)) && strcmp(out, expect) == 0;
}

int main() {
  Summary s;
  // The Home Assistant example.
  assert(parse("v1|17.67,15.76,19.94|14.01,18.00,15.90,5.45|6.88,1.01,0.3301,5.40", s));
  assert(near(s.came[0].v, 17.67f) && near(s.came[1].v, 15.76f) && near(s.came[2].v, 19.94f));
  assert(near(s.went[0].v, 14.01f) && near(s.went[1].v, 18.0f) && near(s.went[2].v, 15.9f) && near(s.went[3].v, 5.45f));
  assert(near(s.bought_eur.v, 6.88f) && near(s.sold_eur.v, 1.01f) && near(s.market.v, 0.3301f) && near(s.saved.v, 5.40f));
  for (int i = 0; i < 3; ++i) assert(s.came[i].has);
  for (int i = 0; i < 4; ++i) assert(s.went[i].has);
  const float came_total = total(s.came, 3);
  assert(near(came_total, 53.37f));
  assert(share_pct(s.came[0], came_total) == 33);

  // Any number of decimals (the heat pump counter is whole kWh).
  assert(parse("v1|1,2.5,3|4,18,5,6|7,8,0.3,9", s));
  assert(near(s.went[1].v, 18.0f));

  // An empty field is a missing value: left out of totals and shares.
  assert(parse("v1|17.67,,19.94|14.01,18.00,15.90,5.45|6.88,1.01,0.3301,5.40", s));
  assert(!s.came[1].has);
  assert(near(total(s.came, 3), 37.61f));
  assert(share_pct(s.came[1], 37.61f) == 0);
  assert(parse("v1|,,|,,,|,,,", s));
  assert(near(total(s.went, 4), 0.0f));
  assert(share_pct(s.went[0], 0.0f) == 0);

  // Anything else: the whole tile is unavailable.
  char long_text[300];
  memset(long_text, '1', sizeof(long_text) - 1);
  long_text[sizeof(long_text) - 1] = '\0';
  memcpy(long_text, "v1|", 3);
  const char* const bads[] = {"", "unknown", "unavailable", "v2|1,2,3|4,5,6,7|8,9,0.3,1",
                              "v1|1,2|3,4,5,6|7,8,9,10", "v1|1,2,3|4,5,6|7,8,9,10", "v1|1,2,3|4,5,6,7|8,9,10",
                              "v1|a,2,3|4,5,6,7|8,9,0.3,1", "v1|1,2,3|4,5,6,7|8,9,0.3,1|5", "v1|1,2,3|4,5,6,7",
                              "v1|1x,2,3|4,5,6,7|8,9,0.3,1", long_text};
  for (const char* bad : bads) assert(!parse(bad, s));
  assert(!parse(nullptr, s));

  // Net cost: bought minus sold, negative when more was sold.
  float v = 0;
  assert(parse("v1|1,1,1|1,1,1,1|0.50,0.90,0.3,1", s));
  assert(net_cost(s, v) && near(v, -0.40f));
  assert(parse("v1|1,1,1|1,1,1,1|0.50,,0.3,1", s));
  assert(!net_cost(s, v));

  // Paid per kWh: bought EUR over bought kWh; none while nothing was bought.
  assert(parse("v1|17.67,15.76,19.94|14.01,18.00,15.90,5.45|6.88,1.01,0.3301,5.40", s));
  assert(paid_per_kwh(s, v) && near(v, 0.3450f));
  assert(parse("v1|1,1,0|1,1,1,1|0.00,0,0.3,1", s));
  assert(!paid_per_kwh(s, v));
  assert(parse("v1|1,1,|1,1,1,1|0.10,0,0.3,1", s));
  assert(!paid_per_kwh(s, v));

  // Euro amounts: an ASCII minus (the panel fonts have no U+2212), a plus
  // only when asked, no "-0.00".
  assert(eur_is(5.79f, false, "\xE2\x82\xAC" "5.79"));
  assert(eur_is(-0.40f, false, "-\xE2\x82\xAC" "0.40"));
  assert(eur_is(1.01f, true, "+\xE2\x82\xAC" "1.01"));
  assert(eur_is(-0.12f, false, "-\xE2\x82\xAC" "0.12"));
  assert(eur_is(-0.004f, false, "\xE2\x82\xAC" "0.00"));
  assert(eur_is(0.0f, true, "\xE2\x82\xAC" "0.00"));
  char small[4];
  assert(format_eur(5.79f, 2, false, small, sizeof(small)) < 0 || strlen(small) < sizeof(small));
  return 0;
}
`;

function findCompiler() {
  for (const candidate of [process.env.CXX, "clang++", "g++", "c++"].filter(Boolean)) {
    const check = spawnSync(candidate, ["--version"], { encoding: "utf8" });
    if (!check.error && check.status === 0) return candidate;
  }
  throw new Error("No C++ compiler found for the energy summary test");
}

try {
  writeFileSync(sourcePath, source, "utf8");
  const compile = spawnSync(findCompiler(),
    ["-std=c++17", "-Wall", "-Wextra", "-Werror", "-I", repoRoot, sourcePath, "-o", outputPath],
    { encoding: "utf8" });
  assert.equal(compile.status, 0, `energy summary test did not compile:\n${compile.stdout}${compile.stderr}`);
  const run = spawnSync(outputPath, [], { encoding: "utf8" });
  assert.equal(run.status, 0, `energy summary model regression failed:\n${run.stdout}${run.stderr}`);
} finally {
  rmSync(tempRoot, { recursive: true, force: true });
}

console.log("Energy summary model passed");
