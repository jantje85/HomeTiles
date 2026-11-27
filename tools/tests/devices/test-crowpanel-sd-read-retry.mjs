// CrowPanel P4 microSD reads right after a write (user 2026-11-27): a card
// can take longer than ESP-IDF's fixed 100 ms read timeout to start a read
// shortly after a write. The read then fails with ESP_ERR_TIMEOUT, and the
// card stays in its data state, refusing commands, until it is done. Traced
// on the panel: a Philips 8 GB card failed 3 of 60 write-then-read rounds at
// start-up with no C6 traffic, reads after writes took up to 99 ms, and the
// card then rejected commands with status 0x400b00 (illegal command, data
// state). A timed-out or corrupted read now waits for the card to be back in
// its transfer state (stopping a read it is still in) and is then tried once
// more. Only the CrowPanel links this (--wrap=sdmmc_read_sectors).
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
#include <vector>
typedef int esp_err_t;
#define ESP_OK 0
#define ESP_FAIL -1
#define ESP_ERR_INVALID_ARG 0x102
#define ESP_ERR_TIMEOUT 0x107
#define ESP_ERR_INVALID_CRC 0x109
#include "src/devices/waveshare_touch_lcd_7b/sd_read_retry.h"

// R1 card status words: state in bits 12:9, READY_FOR_DATA bit 8.
constexpr uint32_t kTranReady = (4u << 9) | (1u << 8);
constexpr uint32_t kData = (5u << 9) | (1u << 8);
constexpr uint32_t kDataIllegal = kData | (1u << 22);
constexpr uint32_t kPrg = (7u << 9);

struct FakeCard {
  std::vector<esp_err_t> reads;      // results of successive reads
  std::vector<uint32_t> statuses;    // successive CMD13 answers; the last repeats
  size_t read_calls = 0, status_calls = 0, stops = 0;
  uint32_t now = 0, slept = 0;
  esp_err_t read() {
    const esp_err_t r = read_calls < reads.size() ? reads[read_calls] : reads.back();
    ++read_calls;
    return r;
  }
  esp_err_t status(uint32_t& r1) {
    r1 = status_calls < statuses.size() ? statuses[status_calls] : statuses.back();
    ++status_calls;
    return ESP_OK;
  }
  esp_err_t stop() { ++stops; return ESP_OK; }
  void delay_ms(uint32_t ms) { now += ms; slept += ms; }
  uint32_t now_ms() const { return now; }
};

static void run(const char* name, FakeCard c) {
  bool retried = false;
  const esp_err_t err = sd_read_retry::read(c, 1000, retried);
  std::printf("%s %d %zu %zu %d %u\n", name, err, c.read_calls, c.stops, retried ? 1 : 0, c.slept);
}

int main() {
  { FakeCard c; c.reads = {ESP_OK}; c.statuses = {kTranReady}; run("ok", c); }
  // Times out, the card is still in the read: stopped, back to transfer, read again.
  { FakeCard c; c.reads = {ESP_ERR_TIMEOUT, ESP_OK}; c.statuses = {kData, kDataIllegal, kPrg, kTranReady}; run("recovers", c); }
  // A corrupted block is read again once the card is ready.
  { FakeCard c; c.reads = {ESP_ERR_INVALID_CRC, ESP_OK}; c.statuses = {kTranReady}; run("crc", c); }
  // The card never comes back within the wait: no second read, the timeout stays.
  { FakeCard c; c.reads = {ESP_ERR_TIMEOUT, ESP_OK}; c.statuses = {kData}; run("stuck", c); }
  // The second read fails as well: exactly two reads, its error is returned.
  { FakeCard c; c.reads = {ESP_ERR_TIMEOUT, ESP_ERR_TIMEOUT}; c.statuses = {kTranReady}; run("twice", c); }
  // Other errors are not the card being slow: no retry.
  { FakeCard c; c.reads = {ESP_ERR_INVALID_ARG}; c.statuses = {kTranReady}; run("other", c); }
  return 0;
}
`;
const out = compileAndRun({label: 'CrowPanel SD read retry', harness});
if (out !== null) {
  const rows = Object.fromEntries(out.trim().split('\n').map((l) => {
    const [k, ...v] = l.trim().split(' ');
    return [k, v.map(Number)];
  }));
  // [error, reads, stops, retried, slept ms]
  assert.deepEqual(rows.ok, [0, 1, 0, 0, 0], 'a good read is not touched');
  assert.equal(rows.recovers[0], 0, 'the second read succeeds');
  assert.equal(rows.recovers[1], 2);
  assert.ok(rows.recovers[2] >= 1, 'a card left in its data state is stopped');
  assert.equal(rows.recovers[3], 1);
  assert.ok(rows.recovers[4] < 100, 'it reads again as soon as the card is ready');
  assert.deepEqual(rows.crc.slice(0, 4), [0, 2, 0, 1], 'a CRC error is read again');
  assert.equal(rows.stuck[0], 0x107, 'a card that stays busy keeps the timeout');
  assert.equal(rows.stuck[1], 1, 'no second read while the card is busy');
  assert.ok(rows.stuck[4] >= 1000 && rows.stuck[4] <= 1020, 'it waits about the given time');
  assert.ok(rows.stuck[2] <= 11, 'the stop is not sent on every status poll');
  assert.deepEqual(rows.twice.slice(0, 2), [0x107, 2], 'one retry only');
  assert.deepEqual(rows.other, [0x102, 1, 0, 0, 0], 'other errors are returned at once');
}

// Linked for the CrowPanel only, and the wrapper exists only in its build.
const profiles = JSON.parse(read('tools/device-profiles.json'));
const all = Object.values(profiles).flatMap((v) => (Array.isArray(v) ? v : Object.values(v)))
  .filter((p) => p && typeof p === 'object' && 'elfFlags' in p);
const crow = all.filter((p) => p.define === 'DEVICE_ELECROW_CROWPANEL_P4_10_1');
assert.ok(crow.length >= 1, 'the CrowPanel profile exists');
for (const p of crow) assert.match(p.elfFlags, /-Wl,--wrap=sdmmc_read_sectors\b/, 'the CrowPanel wraps the card reads');
for (const p of all.filter((p) => p.define !== 'DEVICE_ELECROW_CROWPANEL_P4_10_1')) {
  assert.doesNotMatch(p.elfFlags, /sdmmc_read_sectors/, `${p.define} keeps the stock reads`);
}
const wrap = read('src/devices/waveshare_touch_lcd_7b/sd_read_retry.cpp');
assert.match(wrap, /#if defined\(DEVICE_ELECROW_CROWPANEL_P4_10_1\)/);
assert.match(wrap, /__wrap_sdmmc_read_sectors\(/);
assert.match(wrap, /__real_sdmmc_read_sectors\(/);
assert.match(wrap, /sd_read_retry::read\(/);
// It only talks to the card; it never mounts, unmounts or resets the host
// that the C6 shares (issue #55).
assert.doesNotMatch(wrap, /sdmmc_host_(deinit|init|reset)|esp_vfs_fat|\.end\(\)|\.begin\(/);

console.log('CrowPanel: a timed-out card read waits for the card and is read once more');
