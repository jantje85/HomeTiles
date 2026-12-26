// A sensor state with line breaks (user 2026-11-27: Home's "Next hours" tile,
// sensor.panel_next_hours_lines = "11h -1°\n12h 0°\n13h 1°", showed only
// "11h -1°" after a boot). The panel keeps the Bridge's starting values in a
// text list of "entity=value" lines; a line break inside a value ended its
// entry there. A value's line breaks are now kept in that list as
// map_value::kLineBreak (U+001F) and become line breaks again when the list
// is read: the index the tiles draw from and the Web Admin's JSON.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {cppFunctionDefinitions} from '../../lib/cpp-source.mjs';
import {compileAndRun} from '../../lib/cpp-host.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const bridge = read('src/network/bridge/ha_bridge_config.cpp');
const adminTiles = read('src/web/server/handlers/web_admin_tiles.cpp');
const utils = read('src/web/server/handlers/web_admin_handler_utils.cpp');
const fn = (source, name) => {
  const found = cppFunctionDefinitions(source).find((f) => f.name === name);
  assert.ok(found, name);
  return found.source;
};

const adminUtils = read('src/web/server/web_admin_utils.h').replace(/\r\n/g, '\n');
const escapedText = adminUtils.slice(adminUtils.indexOf('class EscapedText {'),
  adminUtils.indexOf('\n};\n', adminUtils.indexOf('class EscapedText {')) + 4);

const harness = String.raw`
#include <algorithm>
#include <cassert>
#include <cctype>
#include <cstdio>
#include <map>
#include <string>
#include "src/core/json_scan.h"
#include "src/network/bridge/map_value.h"

class String : public std::string {
 public:
  using std::string::string;
  using std::string::operator=;
  String() = default;
  String(const std::string& value) : std::string(value) {}
  int indexOf(char c, int start = 0) const { auto p = find(c, std::max(0, start)); return p == npos ? -1 : (int)p; }
  int indexOf(const String& s, int start = 0) const { auto p = find(s, std::max(0, start)); return p == npos ? -1 : (int)p; }
  String substring(int a, int b) const { return substr(a, b - a); }
  String substring(int a) const { return substr(a); }
  char charAt(int i) const { return at(i); }
  void trim() {
    auto a = find_first_not_of(" \t\r\n");
    if (a == npos) { clear(); return; }
    *this = substr(a, find_last_not_of(" \t\r\n") - a + 1);
  }
  void concat(const char* text, unsigned int length) { append(text, length); }
  void toLowerCase() { for (auto& c : *this) c = (char)std::tolower((unsigned char)c); }
};
// The fixture's only escape is \n; full escape decoding is tested elsewhere.
static String decodeJsonEscapes(const String& value) {
  String out;
  for (size_t i = 0; i < value.size(); ++i) {
    if (value[i] == '\\' && i + 1 < value.size() && value[i + 1] == 'n') { out += '\n'; ++i; }
    else out += value[i];
  }
  return out;
}
using PsString = std::string;
using HaEntityKeyMap = std::map<std::string, std::string>;

${fn(bridge, 'extractStringField')}
${fn(bridge, 'parseSensorMetaSection')}
${fn(bridge, 'rebuildIndexFromBlob')}
${escapedText}
${fn(utils, 'appendJsonEscaped')}
${fn(adminTiles, 'appendKeyValueMapJson')}

int main() {
  const String payload = R"({"sensor_meta":[{"entity_id":"sensor.panel_next_hours_lines","name":"Next","value":"11h -1\n12h 0\n13h 1"},{"entity_id":"sensor.temp","value":"4.2"}]})";
  String units, names, values, kinds;
  parseSensorMetaSection(payload, units, names, values, kinds);
  HaEntityKeyMap index;
  rebuildIndexFromBlob(values, index);
  std::printf("lines %d\n", index["sensor.panel_next_hours_lines"] == "11h -1\n12h 0\n13h 1" ? 1 : 0);
  std::printf("next %d\n", index["sensor.temp"] == "4.2" ? 1 : 0);
  std::printf("count %zu\n", index.size());
  String json;
  appendKeyValueMapJson(json, values);
  std::printf("json %d\n", json.find(R"("sensor.panel_next_hours_lines":"11h -1\n12h 0\n13h 1")") != String::npos ? 1 : 0);
  // Encode and decode in place, both ways.
  std::string v = "a\nb\nc";
  map_value::encode(v);
  assert(v.find('\n') == std::string::npos && v[1] == map_value::kLineBreak);
  map_value::decode(v);
  assert(v == "a\nb\nc");
  return 0;
}
`;
const out = compileAndRun({label: 'Bridge multi-line values', harness});
if (out !== null) {
  const rows = Object.fromEntries(out.trim().split('\n').map((l) => l.trim().split(' ')));
  assert.equal(rows.lines, '1', 'all three lines reach the index');
  assert.equal(rows.next, '1', 'the next entity is still read');
  assert.equal(rows.count, '2', 'no stray entries from the later lines');
  assert.equal(rows.json, '1', 'the Web Admin gets the line breaks');
}

// The live values written back into the list keep their line breaks too.
assert.match(bridge.slice(bridge.indexOf('void HaBridgeConfig::materializeValuesBlob()'), bridge.indexOf('String HaBridgeConfig::findEditableValue')), /map_value::encode\(value\);/);
assert.match(bridge, /#include "src\/network\/bridge\/map_value\.h"/);
assert.match(adminTiles, /#include "src\/network\/bridge\/map_value\.h"/);

console.log('Bridge values with line breaks keep every line');
