import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { setImmediate } from "node:timers/promises";
import { syntheticXml } from "../tak/event.ts";
import { MAX_COT_BYTES } from "../tak/validate.ts";
import { createCotIntake, handleReplay, readClientText, reviewCotDatagram, reviewLabCot, serverFrame } from "../tak/cot-sink.mjs";

const NOW = Date.parse("2026-11-28T18:00:00Z");

test("the local sink accepts a real CoT event and still rejects an oversized payload", () => {
  assert.equal(reviewLabCot(syntheticXml(NOW), NOW).ok, true);
  const friendly = syntheticXml(NOW).replace('type="b-m-p"', 'type="a-f-G-U-C"').replace('uid="lab-marker-01"', 'uid="ANDROID-16af67a0dee54b02"');
  assert.equal(reviewLabCot(friendly, NOW).ok, true);
  const hostile = syntheticXml(NOW).replace('type="b-m-p"', 'type="a-h-G"');
  assert.equal(reviewLabCot(hostile, NOW).ok, true);
  assert.equal(reviewLabCot("x".repeat(MAX_COT_BYTES + 1), NOW).reason, "size");
  const source = readFileSync(new URL("../tak/cot-sink.mjs", import.meta.url), "utf8");
  assert.match(source, /validateCot/);
  assert.match(source, /127\.0\.0\.1:4242|TARGET_HOST = "127\.0\.0\.1"/);
});

test("multicast validates the datagram before text decoding", () => {
  const marker = syntheticXml(NOW);
  const packet = Buffer.from(`\ufeff${marker}\0\0`, "utf8");
  assert.deepEqual(reviewCotDatagram(packet, NOW), reviewLabCot(marker, NOW));

  const protobuf = Buffer.concat([Buffer.from([0xbf, 0x01, 0xbf, 0x0a]), Buffer.from('<link uid="from-detail"/>')]);
  assert.deepEqual(reviewCotDatagram(protobuf, NOW), { ok: false, reason: "protobuf" });
  assert.deepEqual(reviewCotDatagram(Buffer.from([0xff, 0xfe, 0x3c, 0x00]), NOW), { ok: false, reason: "encoding" });
  assert.deepEqual(reviewCotDatagram(Buffer.alloc(2), NOW), { ok: false, reason: "empty" });
  assert.equal(reviewCotDatagram(Buffer.from("<event/>"), NOW).reason, "event");
});

test("mixed multicast publishes XML, logs protobuf once and still reports malformed XML", () => {
  const info = [];
  const errors = [];
  const xml = [];
  const intake = createCotIntake((message) => xml.push(message), {
    info: (message) => info.push(message),
    error: (message) => errors.push(message),
  });
  const protobuf = Buffer.from([0xbf, 0x01, 0xbf, 0x0a]);
  const marker = syntheticXml(NOW);
  intake(protobuf, NOW);
  intake(Buffer.from(marker), NOW);
  intake(protobuf, NOW);
  intake(Buffer.from("<event/>"), NOW);
  assert.deepEqual(xml, [marker]);
  assert.equal(info.length, 1);
  assert.match(info[0], /TAK Protobuf/);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /apertura <event> non valida/);
});

function clientText(text) {
  const payload = Buffer.from(text);
  const mask = Buffer.from([9, 8, 7, 6]);
  const masked = Buffer.from(payload);
  for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
  return Buffer.concat([Buffer.from([0x81, 0x80 | masked.length]), mask, masked]);
}

test("a masked websocket text frame round-trips", () => {
  const frame = clientText("lab");
  assert.equal(readClientText(frame).text, "lab");
  assert.equal(readClientText(frame.subarray(0, 3)), null);
});

class ReplaySocket extends EventEmitter {
  writable = true;
  destroyed = false;
  replies = [];

  end(frame) {
    assert.ok(this.writable && !this.destroyed);
    this.replies.push(frame);
    this.writable = false;
  }
}

test("replay reads the upgrade head and delivers only once while a reply is pending", async () => {
  const socket = new ReplaySocket();
  const request = clientText("first");
  const delivered = [];
  const result = Promise.withResolvers();
  handleReplay(socket, request.subarray(0, 3), (text) => {
    delivered.push(text);
    return result.promise;
  });
  socket.emit("data", request.subarray(3));
  await setImmediate();
  socket.emit("data", clientText("second"));
  result.resolve(true);
  await setImmediate();
  assert.deepEqual(delivered, ["first"]);
  assert.deepEqual(socket.replies, [serverFrame("ok")]);
});

test("replay does not write after a disconnect during delivery", async () => {
  const socket = new ReplaySocket();
  const result = Promise.withResolvers();
  handleReplay(socket, clientText("request"), () => result.promise);
  await setImmediate();
  socket.destroyed = true;
  result.resolve(true);
  await setImmediate();
  assert.deepEqual(socket.replies, []);
});

test("failed replay responds no once", async () => {
  const socket = new ReplaySocket();
  handleReplay(socket, clientText("request"), () => Promise.reject(new Error("delivery failed")));
  await setImmediate();
  assert.deepEqual(socket.replies, [serverFrame("no")]);
});

test("a marker can use a UTF-8 declaration with standalone no and single quotes", () => {
  const marker = syntheticXml(NOW)
    .replace(/^<\?xml[^?]*\?>/, `<?xml\tversion = '1.0' encoding='utf-8' standalone="no" ?>`)
    .replace('uid="lab-marker-01"', `uid = 'lab-marker-01'`)
    .replace('callsign="LAB-MARKER-01"', `callsign = 'LAB-MARKER-01'`);
  const verdict = reviewLabCot(marker, NOW);
  assert.equal(verdict.ok, true);
  assert.equal(verdict.event.uid, "lab-marker-01");
  assert.equal(verdict.event.callsign, "LAB-MARKER-01");
  assert.deepEqual(reviewLabCot(marker.replace("utf-8", "utf-16"), NOW), {
    ok: false,
    reason: "xml",
    detail: "dichiarazione non compatibile con XML 1.0 UTF-8",
  });
  assert.deepEqual(reviewLabCot(marker.replace("uid = 'lab-marker-01'", ""), NOW), {
    ok: false,
    reason: "event",
    detail: "attributo uid mancante o vuoto",
  });
});

test("the live and replay bridge can forward a marker without XML processing instructions", () => {
  const marker = syntheticXml(NOW).replace(
    '<event version="2.0"',
    '<event xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="CoT.xsd" version="2.0"',
  );
  const xml = marker
    .replace("?><event", '?><?xml-stylesheet type="text/xsl" href="style.xsl?a=1&b=2"?><event')
    .replace("<detail>", "<detail><?WinTAK metadata?>")
    .replace("</event>", "</event><?WinTAK end?>");
  const verdict = reviewLabCot(xml, NOW);
  assert.equal(verdict.ok, true, verdict.ok ? "" : verdict.detail);
  assert.equal(verdict.event.uid, "lab-marker-01");
  assert.equal(verdict.xml.replace("?>\n", "?>"), marker);
  const forwarded = reviewLabCot(verdict.xml, NOW);
  assert.deepEqual(forwarded, verdict);

  const withoutDeclaration = marker.replace(/^<\?xml[^?]*\?>/, "");
  const prefixed = reviewLabCot(`<?xml-stylesheet href="style.xsl"?>${withoutDeclaration}`, NOW);
  assert.equal(prefixed.ok, true);
  assert.equal(prefixed.xml, withoutDeclaration);

  assert.equal(reviewLabCot(`${marker}${marker}`, NOW).detail, "dichiarazione XML fuori posto");
  assert.equal(reviewLabCot(`${marker}<?WinTAK unclosed`, NOW).reason, "xml");
  assert.equal(reviewLabCot(marker.replace('version="2.0"', 'version="2.<?ignore?>0"'), NOW).reason, "xml");
  assert.equal(reviewLabCot(marker.replace("<event", "<!DOCTYPE event><event"), NOW).reason, "entity");
});

test("root diagnostics distinguish non-XML payloads and XML other than CoT", () => {
  assert.equal(reviewLabCot("payload", NOW).detail, "il payload non inizia con un tag XML");
  assert.equal(reviewLabCot("<other></other>", NOW).detail, "radice inattesa: <other>");
});

test("the live outlet frames full CoT events and measures UTF-8 bytes", () => {
  for (const text of ["x".repeat(125), "x".repeat(126), "\u00e8".repeat(64), syntheticXml(NOW)]) {
    const bytes = Buffer.from(text);
    const frame = serverFrame(text);
    const extended = bytes.length >= 126;
    assert.equal(frame[0], 0x81);
    assert.equal(frame[1], extended ? 126 : bytes.length);
    if (extended) assert.equal(frame.readUInt16BE(2), bytes.length);
    assert.deepEqual(frame.subarray(extended ? 4 : 2), bytes);
  }
});
