#pragma once

// Web Admin file downloads. WebServer::streamFile sends through
// NetworkClient::write(Stream&), which asks the file for the same bytes again
// for as long as it reports bytes available; a read that fails never
// advances, so that loop never ends, and on the main loop task the screen
// freezes with it (2026-11-27: a microSD read timeout during a screenshot
// download froze a CrowPanel P4 until a reset). copy() stops instead.

#include <cstddef>
#include <cstdint>
#include <cstring>

namespace file_send {

// One TCP segment's worth, as NetworkClient::write(Stream&) uses.
constexpr size_t kChunk = 1360;

// Sends up to `size` bytes of `file` to `client` through `buf` (`chunk`
// bytes). Stops at a read that returns nothing or a send that takes less than
// it was given. Returns the bytes sent; fewer than `size` means the response
// is incomplete.
template <class File, class Client>
size_t copy(File& file, Client& client, size_t size, uint8_t* buf, size_t chunk) {
  size_t sent = 0;
  while (sent < size) {
    const size_t want = size - sent < chunk ? size - sent : chunk;
    const size_t got = file.read(buf, want);
    if (got == 0) break;
    const size_t out = client.write(buf, got);
    sent += out;
    if (out != got) break;
  }
  return sent;
}

// WebServer::streamFile's rule: a ".gz" file not sent as a gzip or generic
// binary file is sent gzip-encoded.
inline bool gzip_encoded(const char* name, const char* content_type) {
  const size_t len = name ? std::strlen(name) : 0;
  if (len < 3 || std::strcmp(name + len - 3, ".gz") != 0) return false;
  return std::strcmp(content_type, "application/x-gzip") != 0 &&
         std::strcmp(content_type, "application/octet-stream") != 0;
}

}  // namespace file_send
