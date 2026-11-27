// Energy sources in MWh or Wh (user 2026-11-27: the Sigen plant's PV
// generation is a MWh counter, so an Energy tile on it showed "0.0001" and
// its bars stayed flat). The Energy answer's totals and hourly values are
// turned into kWh as they are parsed, so the tile, its bars and the Energy
// popup all show kWh. Costs and other units stay as they are; "mWh" (milli)
// is not "MWh".
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {compileAndRun} from '../../lib/cpp-host.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

const out = compileAndRun({label: 'Energy kWh units', harness: String.raw`
#include <cassert>
#include <cstdio>
#include "src/types/energy/energy_units.h"
int main() {
  assert(energy_units::kwh_factor("MWh") == 1000.0f);
  assert(energy_units::kwh_factor("GWh") == 1000000.0f);
  assert(energy_units::kwh_factor("Wh") == 0.001f);
  assert(energy_units::kwh_factor("kWh") == 1.0f);
  assert(energy_units::kwh_factor("mWh") == 1.0f);
  assert(energy_units::kwh_factor("EUR") == 1.0f);
  assert(energy_units::kwh_factor("") == 1.0f);
  assert(energy_units::kwh_factor(nullptr) == 1.0f);
  std::puts("ok");
  return 0;
}
`});
if (out !== null) assert.equal(out.trim(), 'ok');

const data = read('src/types/energy/energy_data.cpp');
assert.match(data, /#include "src\/types\/energy\/energy_units\.h"/);
const parse = data.slice(data.indexOf('void parse_energy_response('));
// After the unit is known (the answer's, the sensor's or the cache's), and
// before the total and the values are read.
const unitAt = parse.indexOf('entry.unit = cached_unit_for_entry(entry.id);');
const factorAt = parse.indexOf('const float to_kwh = energy_units::kwh_factor(entry.unit.c_str());');
const totalAt = parse.indexOf('JsonVariant total = obj["total"];');
assert.ok(unitAt > 0 && factorAt > unitAt && totalAt > factorAt, 'the factor between the unit and the total');
assert.match(parse, /if \(to_kwh != 1\.0f\) entry\.unit = "kWh";/, 'the unit becomes kWh');
assert.match(parse, /entry\.total = total\.isNull\(\) \? 0\.0f : apply_energy_sign\(total\.as<float>\(\) \* to_kwh, entry\.sign\);/,
  'the total in kWh');
assert.match(parse, /float f = apply_energy_sign\(v\.as<float>\(\) \* to_kwh, entry\.sign\);/, 'every value in kWh');
assert.doesNotMatch(parse, /cost\.as<float>\(\) \* to_kwh/, 'a cost stays a cost');

console.log('Energy sources in MWh and Wh show kWh');
