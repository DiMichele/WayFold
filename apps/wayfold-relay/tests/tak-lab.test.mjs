import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { DEFAULT_ALLOW, isHostileType, normalizeAllow } from "../tak/allowlist.ts";
import { packEnvelope, parseEnvelope } from "../shared/envelope.ts";
import { packCotEnvelope, readCotEnvelope } from "../tak/diode-adapter.ts";
import { LAB_UID, serializeEvent, syntheticXml } from "../tak/event.ts";
import { CotDeframer, packFrame, unpackFrame } from "../tak/frame.ts";
import { admitHost, opensIpSocket } from "../tak/gate.ts";
import { acceptLabXml, createLabState, latestByUid } from "../tak/lab.ts";
import { MAX_EVENTS_PER_SECOND } from "../tak/policy.ts";
import { validateCot, validateCotBytes, MAX_COT_BYTES } from "../tak/validate.ts";

const NOW = Date.parse("2026-11-28T18:00:00Z");
const fixtures = JSON.parse(readFileSync(new URL("../tak/fixtures/synthetic-events.json", import.meta.url), "utf8"));

test("synthetic laboratory event passes and hostile or malformed events do not", () => {
  const state = createLabState();
  const xml = syntheticXml(NOW);
  assert.match(xml, /hae="0" ce="9999999" le="9999999"/);
  const ok = acceptLabXml(xml, "out", NOW, state);
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.event.uid, LAB_UID);
  assert.equal(state.acceptedOut, 1);

  for (const fixture of fixtures.cases) {
    const verdict = validateCot(fixture.xml, { now: NOW, allow: DEFAULT_ALLOW });
    assert.equal(verdict.ok, fixture.expect === "accept", fixture.name);
    if (!verdict.ok) assert.equal(verdict.reason, fixture.expect, fixture.name);
  }
});

test("protobuf magic, oversize payload and rate limit are rejected", () => {
  const proto = validateCotBytes(Uint8Array.of(0xbf, 0x01, 0xbf), { now: NOW, allow: DEFAULT_ALLOW });
  assert.equal(proto.ok, false);
  if (!proto.ok) assert.equal(proto.reason, "protobuf");

  const huge = validateCot("x".repeat(MAX_COT_BYTES + 1), { now: NOW, allow: DEFAULT_ALLOW });
  assert.equal(huge.ok, false);
  if (!huge.ok) assert.equal(huge.reason, "size");

  const state = createLabState();
  for (let i = 0; i < MAX_EVENTS_PER_SECOND; i++) {
    assert.equal(acceptLabXml(syntheticXml(NOW, `lab-marker-0${i}`), "in", NOW, state).ok, true);
  }
  const limited = acceptLabXml(syntheticXml(NOW, "lab-marker-99"), "in", NOW, state);
  assert.equal(limited.ok, false);
  if (!limited.ok) assert.equal(limited.reason, "rate");
});

test("the receive list keeps the newest position of each marker", () => {
  const state = createLabState();
  assert.equal(acceptLabXml(syntheticXml(NOW, "lab-marker-01"), "in", NOW, state).ok, true);
  assert.equal(acceptLabXml(syntheticXml(NOW + 1000, "lab-marker-01"), "in", NOW + 1000, state).ok, true);
  const latest = latestByUid(state.received);
  assert.equal(latest.length, 1);
  assert.equal(latest[0]?.time, new Date(NOW + 1000).toISOString().replace(/\.\d{3}Z$/, "Z"));
});

test("frame round trip stays inside one optical payload and drops a bad magic", () => {
  const frame = packFrame(syntheticXml(NOW));
  assert.ok(frame.length <= 1536 + 8);
  const unpacked = unpackFrame(frame);
  assert.equal(unpacked.ok, true);
  const stream = new CotDeframer();
  const parts = stream.push(frame.subarray(0, 4)).concat(stream.push(frame.subarray(4)));
  assert.equal(parts.length, 1);
  assert.equal(parts[0].ok, true);
  const bad = new CotDeframer();
  const rejected = bad.push(Uint8Array.of(0xbf, 0x00));
  assert.equal(rejected[0].reason, "protobuf");
});

test("diode envelope carries the event one way and the receiver checks it again", async () => {
  const tx = createLabState();
  const rx = createLabState();
  const bytes = await packCotEnvelope(syntheticXml(NOW), NOW, tx);
  const back = await readCotEnvelope(bytes, NOW, rx);
  assert.equal(back.ok, true);
  const broken = bytes.slice();
  broken[30] ^= 0xff;
  const dropped = await readCotEnvelope(broken, NOW, rx);
  assert.equal(dropped.ok, false);
});

test("expired, duplicate and invalid events are rejected", () => {
  const state = createLabState();
  const fresh = syntheticXml(NOW, "lab-marker-01");
  assert.equal(acceptLabXml(fresh, "in", NOW, state).ok, true);
  const again = acceptLabXml(fresh, "in", NOW, state);
  assert.equal(again.ok, false);
  if (!again.ok) assert.equal(again.reason, "duplicate");

  const expiredAt = NOW + 60_000;
  const expired = syntheticXml(NOW, "lab-marker-09").replace(
    "stale=\"2026-11-28T18:05:00Z\"",
    "stale=\"2026-11-28T18:00:30Z\"",
  );
  const stale = acceptLabXml(expired, "in", expiredAt, state);
  assert.equal(stale.ok, false);
  if (!stale.ok) assert.equal(stale.reason, "stale");

  const invalid = acceptLabXml("<event/>", "in", NOW, state);
  assert.equal(invalid.ok, false);
  if (!invalid.ok) assert.notEqual(invalid.reason, "accepted");
});

test("a later timestamp for the same uid is a new point, an older one still in window is kept", () => {
  const state = createLabState();
  const newer = syntheticXml(NOW, "lab-marker-04");
  const older = syntheticXml(NOW - 60_000, "lab-marker-04");
  assert.equal(acceptLabXml(newer, "in", NOW, state).ok, true);
  const back = acceptLabXml(older, "in", NOW, state);
  assert.equal(back.ok, true);
  if (back.ok) assert.equal(back.event.time, "2026-11-28T17:59:00Z");
  assert.equal(state.reconstructed, 2);
  const replay = acceptLabXml(older, "in", NOW, state);
  assert.equal(replay.ok, false);
  if (!replay.ok) assert.equal(replay.reason, "duplicate");
});

test("the bridge admits only cot while the gateway is on and never opens a socket for it", () => {
  assert.equal(admitHost("cot", true), "cot");
  assert.equal(admitHost("wisp", true), "deny");
  assert.equal(admitHost("desk", true), "deny");
  assert.equal(admitHost("cot", false), "cot");
  assert.equal(admitHost("wisp", false), "wisp");
  assert.equal(opensIpSocket("cot", true), false);
  assert.equal(opensIpSocket("wisp", true), false);
  assert.equal(opensIpSocket("wisp", false), true);
  assert.equal(isHostileType("a-h-G"), true);
  assert.deepEqual(normalizeAllow(["a-h-G", "b-m-p"]), ["b-m-p"]);
  assert.deepEqual([...DEFAULT_ALLOW], ["b-m-p", "a-f-G", "a-n-G"]);
});

test("authorized hae, ce and le survive validation and the diode envelope", async () => {
  const xml = syntheticXml(NOW)
    .replace('hae="0"', 'hae="12.5"')
    .replace('ce="9999999"', 'ce="3.25"')
    .replace('le="9999999"', 'le="4"');
  const verdict = validateCot(xml, { now: NOW, allow: DEFAULT_ALLOW });
  assert.equal(verdict.ok, true);
  if (!verdict.ok) return;
  assert.equal(verdict.event.hae, 12.5);
  assert.equal(verdict.event.ce, 3.25);
  assert.equal(verdict.event.le, 4);
  assert.equal(verdict.event.lat, 0.1);
  assert.equal(verdict.event.lon, 0.1);
  const again = serializeEvent(verdict.event);
  assert.match(again, /hae="12.5"/);
  assert.match(again, /ce="3.25"/);
  assert.match(again, /le="4"/);
  const bytes = await packCotEnvelope(xml, NOW, createLabState());
  const parsed = await parseEnvelope(bytes);
  assert.ok(parsed);
  assert.match(new TextDecoder().decode(parsed.file), /hae="12.5" ce="3.25" le="4"/);
  const back = await readCotEnvelope(bytes, NOW, createLabState());
  assert.equal(back.ok, true);
  if (!back.ok) return;
  assert.equal(back.event.hae, 12.5);
  assert.equal(back.event.ce, 3.25);
  assert.equal(back.event.le, 4);
});

test("a real registered event, including a hostile symbol, crosses the envelope", async () => {
  const hostile = fixtures.cases.find((item) => item.name === "hostile");
  assert.ok(hostile);
  const packed = await packEnvelope(new TextEncoder().encode(hostile.xml), "lab-event.cot", "application/x-wf-cot");
  const rx = createLabState();
  const verdict = await readCotEnvelope(packed.bytes, NOW, rx);
  assert.equal(verdict.ok, true);
  if (verdict.ok) assert.equal(verdict.event.type, "a-h-G");
  assert.equal(rx.acceptedIn, 1);
});

test("a marker valid for a year is accepted, including a start far from time", () => {
  const year = syntheticXml(NOW, "lab-year-01").replace(
    'stale="2026-11-28T18:05:00Z"',
    'stale="2027-11-28T18:00:00Z"',
  );
  const verdict = validateCot(year, { now: NOW, allow: DEFAULT_ALLOW });
  assert.equal(verdict.ok, true);
  if (verdict.ok) assert.equal(verdict.event.stale, "2027-11-28T18:00:00Z");

  const started = year.replace('start="2026-11-28T18:00:00Z"', 'start="2025-11-28T18:00:00Z"');
  assert.equal(validateCot(started, { now: NOW, allow: DEFAULT_ALLOW }).ok, true);
});

test("a WinTAK spot marker is accepted along with the position report", () => {
  const xml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<event version="2.0" uid="b0e673c3-d1c5-4b8a-9f3e-1c0a0a0a0a01" type="b-m-p-s-m" time="2026-11-28T18:00:00.000Z" start="2026-11-28T18:00:00.000Z" stale="2027-11-28T18:00:00.000Z" how="h-g-i-g-o" access="Undefined">' +
    '<point lat="39.170470" lon="1.271530" hae="9999999.0" ce="9999999.0" le="9999999.0"/>' +
    "<detail>" +
    '<status readiness="true"/>' +
    "<archive/>" +
    '<link uid="S-1-5-21-1907904576-4092494601-3722122608-1001" production_time="2026-11-28T18:00:00.000Z" type="a-f-G-U-C" parent_callsign="VOTER" relation="p-p"/>' +
    '<link point="39.170470,1.271530"/>' +
    '<contact callsign="OP &amp; 1"/>' +
    '<remarks source="WinTAK-CIV" time="2026-11-28T18:00:00.000Z">punto</remarks>' +
    '<color argb="-35072"/>' +
    '<usericon iconsetpath="COT_MAPPING_SPOTMAP/b-m-p-s-m/-16711936"/>' +
    '<precisionlocation altsrc="???" geopointsrc="USER"/>' +
    '<_flow-tags_ WinTAK-VOTER="2026-11-28T18:00:00.000Z"/>' +
    "</detail></event>";
  const verdict = validateCot(xml, { now: NOW, allow: DEFAULT_ALLOW });
  assert.equal(verdict.ok, true, verdict.ok ? "" : verdict.reason);
  if (!verdict.ok) return;
  assert.equal(verdict.event.callsign, "OP & 1");
  assert.equal(verdict.event.type, "b-m-p-s-m");
  assert.equal(verdict.event.remarks, "punto");
  assert.equal(verdict.event.lat, 39.17047);
});

test("an ATAK position with its real uid, type and detail is accepted", () => {
  const xml =
    '<?xml version="1.0" encoding="utf-8" standalone="yes"?>' +
    '<event version="2.0" uid="ANDROID-16af67a0dee54b02" type="a-f-G-U-C" time="2026-12-05T17:40:58.863Z" start="2026-12-05T17:40:58.863Z" stale="2026-12-05T17:47:13.863Z" how="h-e" access="Undefined">' +
    '<point lat="42.092801" lon="11.800935" hae="134.382" ce="128.6" le="9999999.0"/>' +
    '<detail><takv os="37" version="5.6.0.12" device="GOOGLE PIXEL 9" platform="ATAK-CIV"/>' +
    '<contact endpoint="*:-1:stcp" callsign="LAB-ATAK-01"/>' +
    '<uid Droid="LAB-ATAK-01"/>' +
    '<precisionlocation altsrc="GPS" geopointsrc="GPS"/>' +
    '<__group role="Team Member" name="Cyan"/>' +
    '<status battery="29"/>' +
    '<track course="151.3" speed="0.0"/>' +
    "</detail></event>";
  const verdict = validateCot(xml, { now: Date.parse("2026-12-05T17:41:00Z"), allow: DEFAULT_ALLOW });
  assert.equal(verdict.ok, true);
  if (verdict.ok) {
    assert.equal(verdict.event.uid, "ANDROID-16af67a0dee54b02");
    assert.equal(verdict.event.callsign, "LAB-ATAK-01");
    assert.equal(verdict.event.lat, 42.092801);
  }
});

test("a point without altitude leaves those fields unset, and invalid utf-8 never parses", () => {
  const plain = fixtures.cases.find((item) => item.name === "friendly-ground");
  assert.ok(plain);
  const verdict = validateCot(plain.xml, { now: NOW, allow: DEFAULT_ALLOW });
  assert.equal(verdict.ok, true);
  if (verdict.ok) {
    assert.equal(verdict.event.hae, undefined);
    assert.equal(verdict.event.ce, undefined);
    assert.equal(verdict.event.le, undefined);
  }
  const broken = validateCotBytes(Uint8Array.of(0xff, 0xfe, 0xfd), { now: NOW, allow: DEFAULT_ALLOW });
  assert.equal(broken.ok, false);
  if (!broken.ok) assert.equal(broken.reason, "encoding");
});
