import { execSync } from "node:child_process";

const remoteRanges = [
  "0.0.0.0-126.255.255.255",
  "128.0.0.0-255.255.255.255",
  "::2-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff",
];

function show(name) {
  try {
    return execSync(`netsh advfirewall firewall show rule name="${name}" verbose`, { encoding: "utf8" });
  } catch {
    return "";
  }
}

function field(text, labels) {
  for (const label of labels) {
    const found = (text.match(new RegExp(`^${label}:\\s*(.+)`, "m")) || [])[1]?.trim();
    if (found) return found;
  }
  return "";
}

function v4n(ip) {
  return ip.split(".").reduce((acc, octet) => acc * 256 + Number(octet), 0);
}

function v4blocked(parts, ip) {
  const value = v4n(ip);
  return parts.some((part) => {
    const [start, end] = part.split("-");
    if (!start || !end || start.includes(":")) return false;
    return value >= v4n(start) && value <= v4n(end);
  });
}

function v6words(ip) {
  const [left, right] = ip.split("::");
  if (!ip.includes("::")) return ip.split(":").map((h) => parseInt(h || "0", 16));
  const head = left ? left.split(":") : [];
  const tail = right ? right.split(":") : [];
  const missing = 8 - head.length - tail.length;
  return [...head, ...Array(missing).fill("0"), ...tail].map((h) => parseInt(h || "0", 16));
}

function compare(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

function v6blocked(parts, ip) {
  const value = v6words(ip);
  return parts.some((part) => {
    const [start, end] = part.split("-");
    if (!start || !end || !start.includes(":")) return false;
    return compare(value, v6words(start)) >= 0 && compare(value, v6words(end)) <= 0;
  });
}

const cases = [
  ["127.0.0.1", false, 4],
  ["127.255.255.255", false, 4],
  ["8.8.8.8", true, 4],
  ["192.168.1.59", true, 4],
  ["10.1.2.3", true, 4],
  ["224.10.10.1", true, 4],
  ["239.2.3.1", true, 4],
  ["::1", false, 6],
  ["2001:4860:4860::8888", true, 6],
  ["fe80::1", true, 6],
];

function check(name, direction) {
  const text = show(name);
  const parts = field(text, ["RemoteIP"]).split(",").map((s) => s.trim()).filter(Boolean);
  const dir = field(text, ["Direzione", "Direction"]).toLowerCase();
  const action = field(text, ["Azione", "Action"]).toLowerCase();
  const enabled = field(text, ["Attivata", "Enabled"]).toLowerCase();
  const program = field(text, ["Programma", "Program"]);
  let bad = 0;
  const active = /^(yes|s[iì])/i.test(enabled);
  if (!text || dir !== direction || !/block|blocca/i.test(action) || !active) bad += 1;
  if (!program.toLowerCase().endsWith("wintak.exe")) bad += 1;
  for (const range of remoteRanges) if (!parts.includes(range)) bad += 1;
  for (const [ip, expect, version] of cases) {
    const got = version === 4 ? v4blocked(parts, ip) : v6blocked(parts, ip);
    if (got !== expect) bad += 1;
    console.log(`${name} ${ip} blocked=${got} expect=${expect} ${got === expect ? "ok" : "FAIL"}`);
  }
  console.log(`${name} direction=${dir || "absent"} program=${program || "absent"} bad=${bad}`);
  return bad === 0;
}

const outbound = check("WayFold-TAK-Lab-Block-Outbound", "out");
const inbound = check("WayFold-TAK-Lab-Block-Inbound", "in");
if (!outbound) process.exit(1);
if (!inbound) process.exit(3);
