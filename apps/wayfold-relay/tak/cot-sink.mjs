// Replays a reconstructed laboratory CoT to the local TAK input.
// WinTAK and ATAK listen for one XML event per UDP datagram on port 4242.
// The browser cannot open that socket, so the receive page posts here.

import { createServer } from "node:http";
import { createSocket } from "node:dgram";

const PORT = 8787;
const TARGET_PORT = Number(process.env.COT_UDP_PORT) || 4242;
const TARGET_HOST = process.env.COT_UDP_HOST || "127.0.0.1";
const ALLOWED = new Set([
  "https://transfer.wayfold.xyz",
  "http://127.0.0.1:4173",
  "https://127.0.0.1:4173",
  "http://localhost:4173",
  "https://localhost:4173",
]);

function corsOrigin(req) {
  const origin = req.headers.origin || "";
  return ALLOWED.has(origin) ? origin : "https://transfer.wayfold.xyz";
}

const udp = createSocket("udp4");

function allowed(xml) {
  if (xml.length < 40 || xml.length > 8192) return false;
  if (!xml.includes("<event") || !xml.includes("</event>")) return false;
  if (!xml.includes("FICTIONAL")) return false;
  if (/type="a-h/.test(xml)) return false;
  const type = xml.match(/type="([^"]+)"/);
  return !!type && ["b-m-p", "a-f-G", "a-n-G"].includes(type[1]);
}

const server = createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", corsOrigin(req));
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type");
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }
  if (req.method !== "POST" || req.url !== "/cot") {
    res.writeHead(404);
    res.end();
    return;
  }
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    const xml = Buffer.concat(chunks).toString("utf8");
    if (!allowed(xml)) {
      res.writeHead(422);
      res.end();
      return;
    }
    const packet = Buffer.from(xml);
    udp.send(packet, TARGET_PORT, TARGET_HOST, (error) => {
      if (error) {
        res.writeHead(502);
        res.end();
        return;
      }
      res.writeHead(204);
      res.end();
    });
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`CoT sink on http://127.0.0.1:${PORT}/cot -> udp://${TARGET_HOST}:${TARGET_PORT}`);
});
