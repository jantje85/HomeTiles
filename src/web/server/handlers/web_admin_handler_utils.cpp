#include "src/web/server/handlers/web_admin_handler_utils.h"

#include "src/web/server/handlers/file_send.h"
#include "src/web/server/web_admin_utils.h"

namespace web_admin_handlers {

bool endsWithIgnoreCase(const String& value, const char* suffix) {
  if (!suffix) return false;
  String v = value;
  v.toLowerCase();
  String s = suffix;
  s.toLowerCase();
  return v.endsWith(s);
}

void appendJsonEscaped(String& out, const String& value) {
  EscapedText text(out);
  for (const char *c = value.c_str(), *end = c + value.length(); c < end; ++c) {
    switch (*c) {
      case '"': text.add("\\\"", 2); break;
      case '\\': text.add("\\\\", 2); break;
      case '\n': text.add("\\n", 2); break;
      case '\r': text.add("\\r", 2); break;
      case '\t': text.add("\\t", 2); break;
      default: text.add(*c); break;
    }
  }
}

void sendJsonError(WebServer& server, int code, const String& error) {
  String json = "{\"success\":false,\"error\":\"";
  appendJsonEscaped(json, error);
  json += "\"}";
  server.send(code, "application/json", json);
}

bool sendFile(WebServer& server, fs::File& file, const String& contentType) {
  uint8_t* buf = static_cast<uint8_t*>(malloc(file_send::kChunk));
  if (!buf) {
    server.send(500, "text/plain", "Out of memory");
    return false;
  }
  const size_t size = file.size();
  server.setContentLength(size);
  if (file_send::gzip_encoded(file.name(), contentType.c_str())) {
    server.sendHeader("Content-Encoding", "gzip");
  }
  server.send(200, contentType, "");
  NetworkClient client = server.client();
  const size_t sent = file_send::copy(file, client, size, buf, file_send::kChunk);
  free(buf);
  if (sent == size) return true;
  Serial.printf("[WebAdmin] File send stopped at %u of %u bytes (%s)\n",
                static_cast<unsigned>(sent), static_cast<unsigned>(size), file.name());
  // The browser sees an incomplete download instead of a stalled one.
  client.stop();
  return false;
}

}  // namespace web_admin_handlers
