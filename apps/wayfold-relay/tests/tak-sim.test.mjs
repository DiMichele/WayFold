import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { acceptLabXml, createLabState } from "../tak/lab.ts";
import { MAX_EVENTS_PER_SECOND } from "../tak/policy.ts";
import { advanceMarker, defaultMarkers, markerXml } from "../tak/sim.ts";

const NOW = Date.parse("2026-11-28T18:00:00Z");

test("moving markers keep distinct times and the authorized altitude fields", () => {
  const state = createLabState();
  let marker = defaultMarkers()[0];
  const first = markerXml(marker, NOW);
  assert.match(first, /hae="0" ce="9999999" le="9999999"/);
  assert.equal(acceptLabXml(first, "out", NOW, state).ok, true);
  marker = advanceMarker(marker, 2);
  const second = markerXml(marker, NOW + 2000);
  const moved = acceptLabXml(second, "out", NOW + 2000, state);
  assert.equal(moved.ok, true);
  if (!moved.ok) return;
  assert.ok(moved.event.lat > 0.1);
  assert.equal(moved.event.uid, "lab-sim-01");
  assert.equal(moved.event.callsign, "LAB-SIM-01");
  assert.equal(moved.event.hae, 0);
  assert.equal(moved.event.ce, 9999999);
  assert.equal(moved.event.le, 9999999);
  const duplicate = acceptLabXml(second, "out", NOW + 2000, state);
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.equal(duplicate.reason, "duplicate");
  assert.equal(state.validated, 2);
  assert.equal(state.reasons.duplicate, 1);
});

test("one marker past the per-second limit is rejected for rate, not stored as a duplicate", () => {
  const state = createLabState();
  const markers = Array.from({ length: MAX_EVENTS_PER_SECOND + 1 }, (_, index) => ({
    uid: `lab-sim-${index}`,
    callsign: `LAB-SIM-${index}`,
    lat: 0.1 + index / 1000,
    lon: 0.1,
    courseDeg: 0,
    speedMps: 1,
  }));
  const verdicts = markers.map((marker) => acceptLabXml(markerXml(marker, NOW), "out", NOW, state));
  assert.equal(verdicts[0].ok, true);
  assert.equal(verdicts[MAX_EVENTS_PER_SECOND - 1].ok, true);
  assert.equal(verdicts[MAX_EVENTS_PER_SECOND].ok, false);
  if (!verdicts[MAX_EVENTS_PER_SECOND].ok) assert.equal(verdicts[MAX_EVENTS_PER_SECOND].reason, "rate");
  assert.equal(state.validated, MAX_EVENTS_PER_SECOND);
});

test("the simulator does not read a device location", () => {
  const source = readFileSync(new URL("../tak/sim.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /geolocation|navigator|getCurrentPosition/);
});
