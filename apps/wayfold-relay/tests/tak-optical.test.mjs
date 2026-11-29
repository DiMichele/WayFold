import "./imagedata-polyfill.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import { serializeEvent, syntheticEvent } from "../tak/event.ts";
import { crossCotOnMonoQr } from "../tak/optical-lab.ts";

const NOW = Date.parse("2026-11-28T18:00:00Z");

test("a fictional marker crosses a mono QR and comes back without a reply frame", async () => {
  const event = syntheticEvent(NOW, "lab-marker-02");
  event.type = "b-m-p";
  event.lat = 0.101;
  event.lon = 0.1;
  event.hae = 12.5;
  event.ce = 3.25;
  event.le = 4;
  event.callsign = "LAB-MARKER-02";
  const crossed = await crossCotOnMonoQr(serializeEvent(event), NOW);
  assert.equal(crossed.profile, "mono");
  assert.equal(crossed.ecc, "L");
  assert.equal(crossed.mask, 4);
  assert.equal(crossed.replyFrames, 0);
  assert.equal(crossed.blocks, 1);
  assert.ok(crossed.modules > 17);
  assert.equal(crossed.event.uid, "lab-marker-02");
  assert.equal(crossed.event.type, "b-m-p");
  assert.equal(crossed.event.lat, 0.101);
  assert.equal(crossed.event.lon, 0.1);
  assert.equal(crossed.event.hae, 12.5);
  assert.equal(crossed.event.ce, 3.25);
  assert.equal(crossed.event.le, 4);
  assert.equal(crossed.event.callsign, "LAB-MARKER-02");
  assert.match(crossed.event.remarks, /FICTIONAL/);
});
