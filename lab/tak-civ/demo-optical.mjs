import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import "../../apps/wayfold-relay/tests/imagedata-polyfill.mjs";
import { serializeEvent, syntheticEvent } from "../../apps/wayfold-relay/tak/event.ts";
import { crossCotOnMonoQr } from "../../apps/wayfold-relay/tak/optical-lab.ts";

const now = Date.parse("2026-11-29T10:00:00Z");
const markers = [
  { uid: "lab-marker-01", type: "b-m-p", lat: 0.1, lon: 0.1, hae: 0, ce: 9999999, le: 9999999, callsign: "LAB-MARKER-01" },
  { uid: "lab-marker-02", type: "b-m-p", lat: 0.101, lon: 0.1, hae: 12.5, ce: 3.25, le: 4, callsign: "LAB-MARKER-02" },
  { uid: "lab-marker-03", type: "a-n-G", lat: 0.1, lon: 0.101, hae: -5.5, ce: 8, le: 1.5, callsign: "LAB-MARKER-03" },
];

const outDir = join(process.env.LOCALAPPDATA ?? ".", "WayFold", "tak-civ-lab", "optical-demo");
mkdirSync(outDir, { recursive: true });

const rows = [];
for (const [index, marker] of markers.entries()) {
  const event = syntheticEvent(now + index * 1500, marker.uid);
  event.type = marker.type;
  event.lat = marker.lat;
  event.lon = marker.lon;
  event.hae = marker.hae;
  event.ce = marker.ce;
  event.le = marker.le;
  event.callsign = marker.callsign;
  const crossed = await crossCotOnMonoQr(serializeEvent(event), now + index * 1500, join(outDir, `${marker.uid}.png`));
  rows.push({
    class: "local-qr-decode",
    physicalCamera: false,
    uid: crossed.event.uid,
    type: crossed.event.type,
    lat: crossed.event.lat,
    lon: crossed.event.lon,
    hae: crossed.event.hae,
    ce: crossed.event.ce,
    le: crossed.event.le,
    callsign: crossed.event.callsign,
    profile: crossed.profile,
    ecc: crossed.ecc,
    mask: crossed.mask,
    blocks: crossed.blocks,
    modules: crossed.modules,
    frameBytes: crossed.frameBytes,
    replyFrames: crossed.replyFrames,
  });
}

const report = {
  transport: "optical-diode",
  profile: "mono",
  secondDeviceRequiredForCamera: true,
  markers: rows,
};
writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
