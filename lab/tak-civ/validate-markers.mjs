import dgram from "node:dgram";
import { acceptLabXml, createLabState } from "../../apps/wayfold-relay/tak/lab.ts";
import { formatCotTime, serializeEvent } from "../../apps/wayfold-relay/tak/event.ts";
import { packCotEnvelope, readCotEnvelope } from "../../apps/wayfold-relay/tak/diode-adapter.ts";

const now = Date.now();
const time = formatCotTime(now);
const stale = formatCotTime(now + 5 * 60 * 1000);

function marker(uid, type, lat, lon, callsign) {
  return serializeEvent({
    uid,
    type,
    how: "h-e",
    time,
    start: time,
    stale,
    lat,
    lon,
    callsign,
    remarks: "FICTIONAL LAB MARKER",
  });
}

const acceptedSpec = [
  ["lab-marker-01", "b-m-p", 0.1, 0.1, "LAB-MARKER-01"],
  ["lab-marker-02", "b-m-p", 0.101, 0.1, "LAB-MARKER-02"],
  ["lab-marker-03", "a-n-G", 0.1, 0.101, "LAB-MARKER-03"],
];

const accepted = [];
acceptedSpec.forEach((spec, index) => {
  const xml = marker(...spec);
  const verdict = acceptLabXml(xml, "out", now + index * 1500, createLabState());
  if (!verdict.ok) throw new Error(`${spec[0]} refused: ${verdict.reason}`);
  accepted.push({ xml, event: verdict.event });
});

const rejected = [];
function reject(name, xml, at = now) {
  const verdict = acceptLabXml(xml, "out", at, createLabState());
  rejected.push({ name, ok: verdict.ok, reason: verdict.ok ? "" : verdict.reason });
}

reject("hostile", marker("lab-hostile-01", "a-h-G", 0.1, 0.1, "LAB-HOSTILE-01"));
reject("child-type", marker("lab-child-01", "a-f-G-U-C", 0.102, 0.102, "LAB-CHILD-01"));
reject("protobuf", "\u00bf");
const dupState = createLabState();
acceptLabXml(accepted[0].xml, "out", now, dupState);
const dup = acceptLabXml(accepted[0].xml, "out", now, dupState);
rejected.push({ name: "duplicate", ok: dup.ok, reason: dup.ok ? "" : dup.reason });
const expired = serializeEvent({
  uid: "lab-stale-01",
  type: "b-m-p",
  how: "h-e",
  time,
  start: time,
  stale: formatCotTime(now + 30 * 1000),
  lat: 0.103,
  lon: 0.103,
  callsign: "LAB-STALE-01",
  remarks: "FICTIONAL LAB MARKER",
});
reject("stale", expired, now + 60 * 1000);
reject("doctype", `<!DOCTYPE event [<!ENTITY x "x">]>${accepted[0].xml}`);

const roundtrip = [];
for (const item of accepted) {
  const tx = createLabState();
  const rx = createLabState();
  const bytes = await packCotEnvelope(item.xml, now, tx);
  const back = await readCotEnvelope(bytes, now, rx);
  if (!back.ok) throw new Error(`envelope ${item.event.uid} ${back.reason}`);
  roundtrip.push({
    uid: back.event.uid,
    type: back.event.type,
    lat: back.event.lat,
    lon: back.event.lon,
    callsign: back.event.callsign,
    remarks: back.event.remarks,
  });
}

const socket = dgram.createSocket("udp4");
await new Promise((resolve, reject) => {
  socket.bind(0, "127.0.0.1", () => {
    let left = accepted.length;
    for (const item of accepted) {
      socket.send(Buffer.from(item.xml), 4242, "127.0.0.1", (error) => {
        if (error) reject(error);
        left -= 1;
        if (left === 0) {
          socket.close();
          resolve();
        }
      });
    }
  });
});

console.log(JSON.stringify({
  injected: accepted.map((item) => item.event.uid),
  rejected,
  roundtrip,
  note: "Only validator-accepted XML was sent to 127.0.0.1:4242. Envelope roundtrip is the diode payload, not a camera crossing.",
}, null, 2));
