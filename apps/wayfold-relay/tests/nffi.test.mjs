import assert from "node:assert/strict";
import test from "node:test";
import { admitHost, opensIpSocket } from "../tak/gate.ts";
import { packNffiFrame, unpackNffiFrame } from "../tak/nffi-frame.ts";
import { acceptNffiXml, createNffiState } from "../tak/nffi-lab.ts";
import { splitNffiTracks, takeNffiDocuments, validateNffi } from "../tak/nffi.ts";

const NOW = Date.parse("2026-12-07T17:00:00Z");

function track(id = "UNIT-01", when = "20261207170000", extra = "") {
  return (
    `<track><positionalData><trackSource><sourceSystem><system>FFT</system></sourceSystem>` +
    `<transponderId>${id}</transponderId></trackSource><dateTime>${when}</dateTime><coordinates>` +
    `<latitude>41.9</latitude><longitude>12.5</longitude></coordinates></positionalData>${extra}</track>`
  );
}

function message(body = track(), xmlns = ` xmlns="urn:nato:fft:protocols:nffi14"`) {
  return `<?xml version="1.0" encoding="UTF-8"?><NFFIMessage${xmlns}>${body}</NFFIMessage>`;
}

test("a NFFI 1.4 track passes and a second copy is a duplicate", () => {
  const state = createNffiState();
  const xml = message(track("UNIT-01", "20261207170000", "<identificationData><unitSymbol>SFGPUCI--------</unitSymbol><unitShortName>ALFA</unitShortName></identificationData>"));
  const verdict = acceptNffiXml(xml, "in", NOW, state);
  assert.equal(verdict.ok, true);
  assert.equal(verdict.track.uid, "FFT/UNIT-01");
  assert.equal(verdict.track.callsign, "ALFA");
  assert.equal(verdict.track.lat, 41.9);
  assert.equal(acceptNffiXml(xml, "in", NOW, state).reason, "duplicate");
});

test("namespaced markup, entities, stale time and the dateline are gated", () => {
  const prefixed = message(track(), ` xmlns:n="urn:nato:fft:protocols:nffi14"`).replaceAll("<", "<n:").replaceAll("<n:/", "</n:").replace("<n:?xml", "<?xml");
  assert.equal(validateNffi(prefixed, NOW).ok, true);
  assert.equal(validateNffi(message().replace("41.9", "41.9&amp;"), NOW).reason, "entity");
  assert.equal(validateNffi(message(track("UNIT-01", "20200101000000")), NOW).reason, "time");
  assert.equal(validateNffi(message().replace("<longitude>12.5</longitude>", "<longitude>-180</longitude>"), NOW).reason, "point");
});

test("a multi-track push splits into one optical item per track", () => {
  const xml = message(track("UNIT-01") + track("UNIT-02"));
  const parts = splitNffiTracks(xml);
  assert.equal(parts.length, 2);
  assert.equal(validateNffi(parts[0], NOW).track.uid, "FFT/UNIT-01");
  assert.equal(validateNffi(parts[1], NOW).track.uid, "FFT/UNIT-02");
  const stream = `junk<?xml version="1.0" encoding="UTF-8"?>${xml}<NFFI`;
  const taken = takeNffiDocuments(stream);
  assert.equal(taken.docs.length, 1);
  assert.equal(taken.rest, "<NFFI");
});

test("the optical frame round-trips and the lane does not open an IP socket", () => {
  const frame = packNffiFrame(message());
  assert.equal(unpackNffiFrame(frame).xml, message());
  assert.equal(admitHost("nffi", true), "nffi");
  assert.equal(opensIpSocket("nffi", false), false);
});
