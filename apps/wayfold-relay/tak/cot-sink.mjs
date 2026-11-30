// Replays one laboratory CoT to WinTAK/ATAK on this machine.
// Listens only on 127.0.0.1 and sends UDP only to 127.0.0.1:4242.
// The page reaches it with the WebSocket the published CSP already allows.

import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { createSocket } from "node:dgram";
import { pathToFileURL } from "node:url";
import { DEFAULT_ALLOW } from "./allowlist.ts";
import { validateCot } from "./validate.ts";

const PORT = 8787;
const TARGET_PORT = 4242;
const TARGET_HOST = "127.0.0.1";
const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const ALLOWED_ORIGIN = new Set([
  "https://transfer.wayfold.xyz",
  "http://127.0.0.1:4173",
  "https://127.0.0.1:4173",
  "http://localhost:4173",
  "https://localhost:4173",
]);

/** Same laboratory gate as the optical receiver. One symbol, 1536 bytes, synthetic only. */
export function reviewLabCot(xml, now = Date.now()) {
  return validateCot(xml, { now, allow: DEFAULT_ALLOW });
}

function acceptKey(key) {
  return createHash("sha1").update(key + WS_GUID).digest("base64");
}

/** One masked client text frame. Returns the text, or null when more bytes are needed. */
export function readClientText(buffer) {
  if (buffer.length < 2) return null;
  const opcode = buffer[0] & 0x0f;
  const masked = (buffer[1] & 0x80) !== 0;
  let length = buffer[1] & 0x7f;
  let offset = 2;
  if (length === 126) {
    if (buffer.length < 4) return null;
    length = buffer.readUInt16BE(2);
    offset = 4;
  } else if (length === 127) {
    return { error: "oversize" };
  }
  const maskLen = masked ? 4 : 0;
  if (buffer.length < offset + maskLen + length) return null;
  const payload = Buffer.from(buffer.subarray(offset + maskLen, offset + maskLen + length));
  if (masked) {
    const mask = buffer.subarray(offset, offset + 4);
    for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
  }
  if (opcode !== 0x1) return { error: "opcode" };
  return { text: payload.toString("utf8") };
}

function serverFrame(text) {
  const payload = Buffer.from(text);
  const header = Buffer.alloc(2);
  header[0] = 0x81;
  header[1] = payload.length;
  return Buffer.concat([header, payload]);
}

export function listenCotSink() {
  const udp = createSocket("udp4");
  const server = createServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });
  server.on("upgrade", (req, socket) => {
    const origin = req.headers.origin || "";
    const key = req.headers["sec-websocket-key"];
    if (req.url !== "/cot" || !key || !ALLOWED_ORIGIN.has(origin)) {
      socket.destroy();
      return;
    }
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\n" +
        "Upgrade: websocket\r\n" +
        "Connection: Upgrade\r\n" +
        `Sec-WebSocket-Accept: ${acceptKey(key)}\r\n` +
        "\r\n",
    );
    let buffer = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      const frame = readClientText(buffer);
      if (!frame) return;
      const verdict = frame.error ? { ok: false } : reviewLabCot(frame.text);
      const answer = verdict.ok ? "ok" : "no";
      if (!verdict.ok) {
        socket.write(serverFrame(answer));
        socket.end();
        return;
      }
      udp.send(Buffer.from(frame.text), TARGET_PORT, TARGET_HOST, () => {
        socket.write(serverFrame(answer));
        socket.end();
      });
    });
  });
  server.listen(PORT, TARGET_HOST, () => {
    console.log(`CoT sink on ws://${TARGET_HOST}:${PORT}/cot -> udp://${TARGET_HOST}:${TARGET_PORT}`);
  });
  return server;
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invoked) listenCotSink();
