import dgram from "node:dgram";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { serializeEvent, formatCotTime } from "../../apps/wayfold-relay/tak/event.ts";

const now = Date.now();

function event(uid, callsign, lat, lon) {
  const time = formatCotTime(now);
  return serializeEvent({
    uid,
    type: "b-m-p",
    how: "h-e",
    time,
    start: time,
    stale: formatCotTime(now + 5 * 60 * 1000),
    lat,
    lon,
    hae: 1,
    ce: 6,
    le: 2,
    callsign,
    remarks: "FICTIONAL LAB MARKER",
  });
}

function send(xml, host) {
  const buf = Buffer.from(xml);
  return new Promise((resolve, reject) => {
    const socket = dgram.createSocket("udp4");
    socket.bind(0, "0.0.0.0", () => {
      socket.send(buf, 4242, host, (error) => {
        socket.close();
        if (error) reject(error);
        else resolve(buf.length);
      });
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const lan = execSync("powershell -NoProfile -Command \"(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.PrefixOrigin -ne 'WellKnown' }).IPAddress\"", {
  encoding: "utf8",
})
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter(Boolean);

const loopXml = event("lab-loopback-01", "LAB-LOOP-01", 0.102, 0.102);
const inboundXml = event("lab-inbound-01", "LAB-IN-01", 0.103, 0.103);
await send(loopXml, "127.0.0.1");
for (const host of lan) await send(inboundXml, host);
await sleep(1500);

const logPath = `${process.env.APPDATA}\\WinTAK\\NotificationLog.xml`;
const log = readFileSync(logPath, "utf8");
const result = {
  class: "local",
  lan,
  loopbackLogged: log.includes("<Uid>lab-loopback-01</Uid>"),
  inboundLogged: log.includes("<Uid>lab-inbound-01</Uid>"),
};
console.log(JSON.stringify(result, null, 2));
if (!result.loopbackLogged) process.exit(1);
