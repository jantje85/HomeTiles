// A Sensor value with line breaks (Home Assistant text such as "14:00  6°\n
// 15:00  5°") stands on its lines in the Web Admin preview like on the panel
// (user 2026-12-26: the Next hours and Rain tiles ran together in one line).
// Only such a value gets the extra element: a value on one line keeps its
// markup and place.
import assert from 'node:assert/strict';
import vm from 'node:vm';

import {extractFunction, readRepoFile} from '../../lib/admin-source.mjs';

const format = readRepoFile('src/types/sensor/admin-format.js');
const context = {String, escapeHtml: (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;')};
vm.createContext(context);
vm.runInContext(`${extractFunction('sensorValueHtml', format)}\nthis.html = sensorValueHtml;`, context);

assert.equal(context.html('21.5'), '21.5', 'one line: the markup stays as it was');
assert.equal(context.html('a <b>'), 'a &lt;b>', 'one line is escaped');
assert.equal(context.html('From 22:00\n0.4 mm'), '<span class="tile-value-lines">From 22:00\n0.4 mm</span>',
  'two lines keep their break');
assert.equal(context.html('<i>\n&'), '<span class="tile-value-lines">&lt;i>\n&amp;</span>', 'lines are escaped');

// The cached grid and the edited tile both use it.
assert.match(readRepoFile('src/web/admin/tiles/grid-preview.js'),
  /-value">' \+\s*sensorValueHtml\(value\) \+/, 'the grid');
assert.match(readRepoFile('src/types/sensor/admin-editor.js'),
  /valueElem\.innerHTML = sensorValueHtml\(value\) \+/, 'the edited tile');

// The panel: the font's line height and 8 px (renderer.cpp
// lv_obj_set_style_text_line_space(v, 8, 0)); compact headers stay one line.
const css = readRepoFile('src/web/assets/admin.css');
assert.match(readRepoFile('src/types/sensor/renderer.cpp'), /lv_obj_set_style_text_line_space\(v, 8, 0\);/);
assert.match(css, /\.tile:not\(\.sensor-compact\):not\(\.sensor-graph\) > \.tile-value > \.tile-value-lines \{\s*white-space:pre-line; line-height:calc\(1\.32em \+ 8px \* var\(--radius-preview-scale, 0\.5\)\);\s*\}/);

console.log('Preview value lines passed');
