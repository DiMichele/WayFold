import dgram from "node:dgram";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { formatCotTime, serializeEvent } from "../../apps/wayfold-relay/tak/event.ts";

function show(name) {
  try {
    return execSync(`netsh advfirewall firewall show rule name="${name}"`, { encoding: "utf8" });
  } catch {
    return "";
  }
}

if (!/WayFold-TAK-Lab-Block-Inbound/.test(show("WayFold-TAK-Lab-Block-Inbound"))) {
  console.log(JSON.stringify({ skipped: "inbound-rule-absent" }));
  process.exit(2);
}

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
    hae: 2,
    ce: 5,
    le: 3,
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

const lan = execSync(
  "powershell -NoProfile -Command \"(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.PrefixOrigin -ne 'WellKnown' }).IPAddress\"",
  { encoding: "utf8" },
)
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter(Boolean);

await send(event("lab-fw-loop-01", "LAB-FW-LOOP", 0.104, 0.104), "127.0.0.1");
for (const host of lan) await send(event("lab-fw-lan-01", "LAB-FW-LAN", 0.105, 0.105), host);
await new Promise((resolve) => setTimeout(resolve, 1500));

const log = readFileSync(`${process.env.APPDATA}\\WinTAK\\NotificationLog.xml`, "utf8");
const listeners = execSync("netstat -ano", { encoding: "utf8" })
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => /:4242\b|:8443\b|:6969\b|:17012\b/.test(line));
const result = {
  class: "local",
  limit: "same-host delivery is not an off-host firewall proof",
  lan,
  loopbackLogged: log.includes("<Uid>lab-fw-loop-01</Uid>"),
  lanLogged: log.includes("<Uid>lab-fw-lan-01</Uid>"),
  ipv6Listener4242: listeners.some((line) => /\[::\]:4242|\[::1\]:4242/.test(line)),
  listeners,
};
console.log(JSON.stringify(result, null, 2));
if (!result.loopbackLogged) process.exit(1);
