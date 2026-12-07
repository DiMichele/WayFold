// Replays one NFFI 1.4 track on this machine.
// Listens only on 127.0.0.1:5527 (TCP and UDP) and pushes TCP only to 127.0.0.1:5528.
// The page reaches it with the WebSocket the published CSP already allows.

import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { createSocket } from "node:dgram";
import { connect as connectTcp, createServer as createTcp } from "node:net";
import { pathToFileURL } from "node:url";
import { readClientText, serverFrame } from "./cot-sink.mjs";
import { splitNffiTracks, takeNffiDocuments, validateNffi } from "./nffi.ts";

const PORT = 8788;
const LISTEN_PORT = 5527;
const TARGET_PORT = 5528;
const TARGET_HOST = "127.0.0.1";
const STREAM_CAP = 256 * 1024;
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

export function reviewNffi(xml, now = Date.now()) {
  return validateNffi(xml, now);
}

function tracksOf(xml, now) {
  return splitNffiTracks(xml).filter((track) => reviewNffi(track, now).ok);
}

export function listenNffiSink({ allowedOrigins = ALLOWED_ORIGIN } = {}) {
  const live = new Set();

  const publish = (xml, now = Date.now()) => {
    let frame;
    try {
      frame = serverFrame(xml);
    } catch {
      return;
    }
    if (!reviewNffi(xml, now).ok) return;
    for (const client of live) {
      try {
        client.write(frame);
      } catch {
        live.delete(client);
      }
    }
  };

  const publishAll = (xml, now = Date.now()) => {
    for (const track of tracksOf(xml, now)) publish(track, now);
  };

  const pushLocal = (xml) =>
    new Promise((resolve) => {
      const socket = connectTcp({ host: TARGET_HOST, port: TARGET_PORT });
      const fail = () => {
        socket.destroy();
        resolve(false);
      };
      socket.once("error", fail);
      socket.once("connect", () => {
        socket.end(xml, "utf8", () => resolve(true));
      });
    });

  const server = createServer((_req, res) => {
    res.writeHead(404);
    res.end();
  });
  server.on("upgrade", (req, socket) => {
    const origin = req.headers.origin || "";
    const key = req.headers["sec-websocket-key"];
    const path = req.url || "";
    if ((path !== "/nffi" && path !== "/live") || !key || !allowedOrigins.has(origin)) {
      socket.destroy();
      return;
    }
    socket.write(
      "HTTP/1.1 101 Switching Protocols\r\n" +
        "Upgrade: websocket\r\n" +
        "Connection: Upgrade\r\n" +
        `Sec-WebSocket-Accept: ${createHash("sha1").update(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64")}\r\n` +
        "\r\n",
    );
    if (path === "/live") {
      live.add(socket);
      const drop = () => live.delete(socket);
      socket.on("close", drop);
      socket.on("error", drop);
      return;
    }
    let buffer = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      const frame = readClientText(buffer);
      if (!frame) return;
      const verdict = frame.error ? { ok: false } : reviewNffi(frame.text);
      if (!verdict.ok) {
        socket.write(serverFrame("no"));
        socket.end();
        return;
      }
      void pushLocal(frame.text).then((ok) => {
        socket.write(serverFrame(ok ? "ok" : "no"));
        socket.end();
      });
    });
  });

  const tcp = createTcp((socket) => {
    socket.on("error", () => socket.destroy());
    let pending = "";
    socket.on("data", (chunk) => {
      pending += chunk.toString("utf8");
      if (pending.length > STREAM_CAP) {
        pending = pending.slice(-STREAM_CAP);
      }
      const taken = takeNffiDocuments(pending);
      pending = taken.rest;
      for (const doc of taken.docs) publishAll(doc);
    });
  });

  const udp = createSocket("udp4");
  udp.on("message", (msg) => {
    const text = msg.toString("utf8").replace(/\0+$/g, "").trim();
    if (text) publishAll(text);
  });
  udp.on("error", (error) => console.error(`nffi udp ${error.message}`));

  server.listen(PORT, TARGET_HOST, () => {
    console.log(`NFFI sink on ws://${TARGET_HOST}:${PORT}/nffi -> tcp://${TARGET_HOST}:${TARGET_PORT}`);
    console.log(`NFFI live on ws://${TARGET_HOST}:${PORT}/live`);
  });
  tcp.listen(LISTEN_PORT, TARGET_HOST, () => {
    console.log(`NFFI intake on tcp://${TARGET_HOST}:${LISTEN_PORT}`);
  });
  udp.bind(LISTEN_PORT, TARGET_HOST, () => {
    console.log(`NFFI intake on udp://${TARGET_HOST}:${LISTEN_PORT}`);
  });
  return server;
}

const invoked = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invoked) listenNffiSink();
