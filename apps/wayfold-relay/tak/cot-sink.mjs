// Replays one laboratory CoT to WinTAK/ATAK on this machine.
// The browser and local feeder use loopback; the separate multicast sockets receive TAK broadcasts.
// The page reaches it with the WebSocket the published CSP already allows.

import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { createSocket } from "node:dgram";
import { pathToFileURL } from "node:url";
import { DEFAULT_ALLOW } from "./allowlist.ts";
import { decodeMeshCot, isMeshCot } from "./mesh-cot.mjs";
import { validateCot, validateCotBytes } from "./validate.ts";

const PORT = 8787;
const LOCAL_INPUT_PORT = 4246;
const TARGET_PORT = 4242;
const TARGET_HOST = "127.0.0.1";
const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const ALLOWED_ORIGIN = new Set([
  "https://transfer.wayfold.xyz",
  "http://127.0.0.1:4173",
  "https://127.0.0.1:4173",
  "http://localhost:4173",
  "https://localhost:4173",
  "http://127.0.0.1:5173",
  "https://127.0.0.1:5173",
  "http://localhost:5173",
  "https://localhost:5173",
]);

/** Same CoT validation as the optical receiver. */
export function reviewLabCot(xml, now = Date.now()) {
  return validateCot(xml, { now, allow: DEFAULT_ALLOW });
}

/** Preserve the binary header until validation; multicast XML may have trailing NUL padding. */
export function reviewCotDatagram(bytes, now = Date.now()) {
  if (isMeshCot(bytes)) {
    const decoded = decodeMeshCot(bytes);
    return decoded.ok ? reviewLabCot(decoded.xml, now) : decoded;
  }
  let end = bytes.length;
  while (end > 0 && bytes[end - 1] === 0) end--;
  return validateCotBytes(bytes.subarray(0, end), { now, allow: DEFAULT_ALLOW });
}

export function createCotIntake(publish, logger = console) {
  let noticedProtobuf = false;
  return (msg, now = Date.now()) => {
    const verdict = reviewCotDatagram(msg, now);
    if (verdict.ok) {
      publish(verdict.xml.trim());
    } else if (verdict.reason === "protobuf") {
      if (!noticedProtobuf) {
        noticedProtobuf = true;
        logger.info("CoT: ignorato formato TAK Protobuf diverso da Mesh v1.");
      }
    } else if (verdict.reason !== "empty" && verdict.reason !== "control") {
      const hint = verdict.detail ? `: ${verdict.detail}` : "";
      const uid = isMeshCot(msg) || verdict.reason === "encoding" || verdict.reason === "size"
        ? undefined
        : /\buid\s*=\s*(["'])([A-Za-z0-9_.:-]{1,128})\1/.exec(msg.toString("utf8"))?.[2];
      logger.error(`CoT rifiutato (${verdict.reason}${hint})${uid ? ` uid=${uid}` : ""}; ${msg.length} byte`);
    }
  };
}

/** An optional local source, such as a bridge already receiving ATAK over VPN. */
export function listenLocalCot(intake, port = LOCAL_INPUT_PORT) {
  const inbound = createSocket("udp4");
  inbound.on("message", (msg) => intake(msg));
  inbound.on("error", (error) => console.error(`CoT locale ${TARGET_HOST}:${port}: ${error.message}`));
  inbound.bind(port, TARGET_HOST, () => {
    console.log(`CoT locale in ascolto su udp://${TARGET_HOST}:${inbound.address().port}`);
  });
  return inbound;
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

export function serverFrame(text) {
  const payload = Buffer.from(text);
  if (payload.length > 0xffff) throw new RangeError("CoT WebSocket frame too large");
  const header = Buffer.alloc(payload.length < 126 ? 2 : 4);
  header[0] = 0x81;
  if (header.length === 2) {
    header[1] = payload.length;
  } else {
    header[1] = 126;
    header.writeUInt16BE(payload.length, 2);
  }
  return Buffer.concat([header, payload]);
}

/** A replay connection accepts exactly one request, including bytes in the HTTP upgrade head. */
export function handleReplay(socket, head, deliver) {
  let buffer = Buffer.alloc(0);
  const receive = (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    const frame = readClientText(buffer);
    if (!frame) return;
    socket.off("data", receive);
    buffer = null;
    const reply = (ok) => {
      if (socket.writable && !socket.destroyed) socket.end(serverFrame(ok ? "ok" : "no"));
    };
    if (frame.error) {
      reply(false);
      return;
    }
    Promise.resolve().then(() => deliver(frame.text)).then(reply, () => reply(false));
  };
  socket.on("data", receive);
  if (head.length) receive(head);
}

export function listenCotSink({ allowedOrigins = ALLOWED_ORIGIN } = {}) {
  const udp = createSocket("udp4");
  const live = new Set();
  const intake = createCotIntake((xml) => {
    const frame = serverFrame(xml);
    for (const client of live) {
      try {
        client.write(frame);
      } catch {
        live.delete(client);
      }
    }
  });
  const server = createServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });
  server.on("upgrade", (req, socket, head) => {
    socket.on("error", () => socket.destroy());
    const origin = req.headers.origin || "";
    const key = req.headers["sec-websocket-key"];
    const path = req.url || "";
    if ((path !== "/cot" && path !== "/live") || !key || !allowedOrigins.has(origin)) {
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
    if (path === "/live") {
      live.add(socket);
      const drop = () => live.delete(socket);
      socket.on("close", drop);
      return;
    }
    handleReplay(socket, head, (text) => {
      const verdict = reviewLabCot(text);
      if (!verdict.ok) return false;
      return new Promise((resolve) => {
        udp.send(Buffer.from(verdict.xml), TARGET_PORT, TARGET_HOST, (error) => resolve(!error));
      });
    });
  });
  server.listen(PORT, TARGET_HOST, () => {
    console.log(`CoT sink on ws://${TARGET_HOST}:${PORT}/cot -> udp://${TARGET_HOST}:${TARGET_PORT}`);
    console.log(`CoT live on ws://${TARGET_HOST}:${PORT}/live`);
  });
  const local = listenLocalCot(intake);
  server.once("close", () => local.close());
  for (const source of [
    ["239.2.3.1", 6969],
    ["224.10.10.1", 17012],
  ]) {
    const group = source[0];
    const port = source[1];
    const inbound = createSocket({ type: "udp4", reuseAddr: true });
    inbound.on("message", (msg) => intake(msg));
    inbound.on("error", (error) => {
      console.error(`multicast ${group}:${port} ${error.message}`);
    });
    inbound.bind(port, () => {
      try {
        inbound.addMembership(group);
      } catch (error) {
        console.error(`join ${group} ${error.message}`);
      }
    });
  }
  return server;
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invoked) listenCotSink();
