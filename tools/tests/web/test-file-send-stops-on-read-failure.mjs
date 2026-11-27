// Web Admin file downloads (user 2026-11-27, CrowPanel P4): a microSD read
// that timed out during a screenshot download froze the panel until a reset.
// WebServer::streamFile sends through NetworkClient::write(Stream&), which
// asks the file for the same bytes again for as long as it reports bytes
// available; a failed read never advances, so the loop never ends, and on the
// main loop task the screen stops with it. Downloads now go through
// file_send::copy, which stops at a read that returns nothing (or a send that
// sends nothing); the handler then closes the connection, so the browser sees
// an incomplete download instead of the panel freezing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {compileAndRun} from '../../lib/cpp-host.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');

const harness = String.raw`
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <vector>
#include "src/web/server/handlers/file_send.h"

// A file whose reads fail from byte fail_at on (0 bytes, every time again).
struct FakeFile {
  size_t size = 0, pos = 0, fail_at = SIZE_MAX, reads = 0;
  size_t read(uint8_t* buf, size_t len) {
    ++reads;
    if (pos >= fail_at || pos >= size) return 0;
    size_t n = len;
    if (n > size - pos) n = size - pos;
    if (n > fail_at - pos) n = fail_at - pos;
    for (size_t i = 0; i < n; ++i) buf[i] = static_cast<uint8_t>((pos + i) & 0xFF);
    pos += n;
    return n;
  }
};
// A client that accepts accept_limit bytes in total, then nothing.
struct FakeClient {
  size_t accept_limit = SIZE_MAX, got = 0, writes = 0;
  bool in_order = true;
  size_t write(const uint8_t* buf, size_t len) {
    ++writes;
    size_t n = len;
    if (got >= accept_limit) return 0;
    if (n > accept_limit - got) n = accept_limit - got;
    for (size_t i = 0; i < n; ++i) if (buf[i] != static_cast<uint8_t>((got + i) & 0xFF)) in_order = false;
    got += n;
    return n;
  }
};

int main() {
  std::vector<uint8_t> buf(file_send::kChunk);
  {
    FakeFile f; f.size = 89257; FakeClient c;
    const size_t sent = file_send::copy(f, c, f.size, buf.data(), buf.size());
    std::printf("whole %zu %zu %d\n", sent, c.got, c.in_order ? 1 : 0);
  }
  {
    FakeFile f; f.size = 89257; f.fail_at = 20480; FakeClient c;
    const size_t sent = file_send::copy(f, c, f.size, buf.data(), buf.size());
    std::printf("readfail %zu %zu %zu\n", sent, c.got, f.reads);
  }
  {
    FakeFile f; f.size = 89257; FakeClient c; c.accept_limit = 5000;
    const size_t sent = file_send::copy(f, c, f.size, buf.data(), buf.size());
    std::printf("sendfail %zu %zu\n", sent, c.writes);
  }
  {
    FakeFile f; f.size = 0; FakeClient c;
    const size_t sent = file_send::copy(f, c, 0, buf.data(), buf.size());
    std::printf("empty %zu %zu\n", sent, f.reads);
  }
  std::printf("gzip %d %d %d %d\n",
              file_send::gzip_encoded("app.js.gz", "application/javascript") ? 1 : 0,
              file_send::gzip_encoded("app.js.gz", "application/x-gzip") ? 1 : 0,
              file_send::gzip_encoded("app.js.gz", "application/octet-stream") ? 1 : 0,
              file_send::gzip_encoded("shot.jpg", "image/jpeg") ? 1 : 0);
  return 0;
}
`;
const out = compileAndRun({label: 'File send stops on a failed read', harness});
if (out !== null) {
  const rows = Object.fromEntries(out.trim().split('\n').map((l) => {
    const [k, ...v] = l.trim().split(' ');
    return [k, v.map(Number)];
  }));
  assert.deepEqual(rows.whole, [89257, 89257, 1], 'a good file is sent whole and in order');
  const chunksBefore = Math.ceil(20480 / 1360);
  assert.equal(rows.readfail[0], 20480, 'sending stops where the read failed');
  assert.equal(rows.readfail[1], 20480);
  assert.equal(rows.readfail[2], chunksBefore + 1, 'the failed read is asked once, not again and again');
  assert.equal(rows.sendfail[0], 5000, 'sending stops when the client takes nothing more');
  assert.equal(rows.sendfail[1], Math.ceil(5000 / 1360), 'the short send is the last one');
  assert.deepEqual(rows.empty, [0, 0], 'an empty file reads nothing');
  assert.deepEqual(rows.gzip, [1, 0, 0, 0], 'a .gz file is sent gzip-encoded, as WebServer::streamFile does');
}

// Every Web Admin download uses it; none uses WebServer::streamFile any more.
const handlers = path.join(root, 'src/web/server/handlers');
for (const name of fs.readdirSync(handlers).filter((f) => f.endsWith('.cpp'))) {
  assert.doesNotMatch(read(`src/web/server/handlers/${name}`), /\.streamFile\(/, `${name} uses sendFile`);
}
const uses = {
  'src/web/server/handlers/web_admin_diagnostics.cpp': 2,  // screenshot, crash log
  'src/web/server/handlers/web_admin_files.cpp': 1,        // file manager
  'src/web/server/handlers/web_admin_screensaver.cpp': 1,  // wallpaper
};
for (const [file, count] of Object.entries(uses)) {
  assert.equal((read(file).match(/\bsendFile\(server, file, /g) || []).length, count, file);
}

// The handler side: an incomplete send closes the connection and is logged.
const utils = read('src/web/server/handlers/web_admin_handler_utils.cpp');
const send = utils.slice(utils.indexOf('bool sendFile('), utils.indexOf('\n}\n', utils.indexOf('bool sendFile(')));
assert.match(send, /file_send::copy\(/);
assert.match(send, /client\.stop\(\);/, 'an incomplete download is cut off');
assert.match(send, /Serial\.printf\("\[WebAdmin\] File send stopped/);
assert.ok(send.indexOf('malloc(') < send.indexOf('server.send(200'), 'the buffer exists before the 200 goes out');
assert.match(read('src/web/server/handlers/web_admin_handler_utils.h'),
  /bool sendFile\(WebServer& server, fs::File& file, const String& contentType\);/);

console.log('File downloads stop at a failed read instead of retrying it forever');
