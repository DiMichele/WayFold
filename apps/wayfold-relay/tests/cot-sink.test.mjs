import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { syntheticXml } from "../tak/event.ts";
import { MAX_COT_BYTES } from "../tak/validate.ts";
import { readClientText, reviewLabCot, serverFrame } from "../tak/cot-sink.mjs";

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

test("a masked websocket text frame round-trips", () => {
  const payload = Buffer.from("lab");
  const mask = Buffer.from([9, 8, 7, 6]);
  const masked = Buffer.from(payload);
  for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
  const frame = Buffer.concat([Buffer.from([0x81, 0x80 | masked.length]), mask, masked]);
  assert.equal(readClientText(frame).text, "lab");
  assert.equal(readClientText(frame.subarray(0, 3)), null);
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
