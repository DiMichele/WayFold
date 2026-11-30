import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { syntheticXml } from "../tak/event.ts";
import { MAX_COT_BYTES } from "../tak/validate.ts";
import { readClientText, reviewLabCot } from "../tak/cot-sink.mjs";

const NOW = Date.parse("2026-11-28T18:00:00Z");

test("the local sink uses the same 1536-byte laboratory gate", () => {
  assert.equal(reviewLabCot(syntheticXml(NOW), NOW).ok, true);
  const hostile = syntheticXml(NOW).replace('type="b-m-p"', 'type="a-h-G"');
  const rejected = reviewLabCot(hostile, NOW);
  assert.equal(rejected.ok, false);
  assert.equal(reviewLabCot("x".repeat(MAX_COT_BYTES + 1), NOW).reason, "size");
  const source = readFileSync(new URL("../tak/cot-sink.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(source, /8192/);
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
