import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

const configPath = `${process.env.APPDATA}\\WinTAK\\Config.xml`;
const config = readFileSync(configPath, "utf8");

function tags(kind) {
  return [...config.matchAll(new RegExp(`<${kind} ([^>]+)/>`, "g"))].map((match) => {
    const body = match[1];
    const attr = (name) => (body.match(new RegExp(`${name}="([^"]*)"`)) || [])[1] ?? "";
    return { enabled: attr("enabled") === "true", uri: attr("uri"), desc: attr("desc") };
  });
}

function listeners() {
  let pid = "";
  try {
    pid = execSync('powershell -NoProfile -Command "(Get-Process WinTAK -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Id)"', {
      encoding: "utf8",
    }).trim();
  } catch {
    pid = "";
  }
  if (!pid) return [];
  const table = execSync("netstat -ano", { encoding: "utf8" });
  return table
    .split(/\r?\n/)
    .filter((line) => line.trim().endsWith(pid))
    .map((line) => line.trim().replace(/\s+/g, " "));
}

const inputs = tags("Input");
const outputs = tags("Output");
const enabledInputs = inputs.filter((item) => item.enabled);
const enabledOutputs = outputs.filter((item) => item.enabled);
const defaultInputsOnly =
  enabledInputs.length === 2 &&
  enabledInputs.every((item) => item.uri === "udp://0:4242" || item.uri === "tcp://0:4242");
const report = {
  memory: {
    diodeReplyFrames: 0,
    note: "Il decodificatore del Diodo non costruisce frame di ritorno. L'assenza di ACK del fountain non certifica da sola l'isolamento del PC.",
  },
  local: {
    callsign: (config.match(/<callsign>([^<]+)<\/callsign>/) || [])[1] ?? "",
    enabledInputs,
    enabledOutputs,
    defaultInputsOnly,
    listeners: listeners(),
  },
};
report.local.anyInterface4242 = report.local.listeners.some((line) => /0\.0\.0\.0:4242|\[::\]:4242/.test(line));
console.log(JSON.stringify(report, null, 2));
if (report.local.callsign !== "LAB-WIN-01") process.exit(1);
if (!report.local.defaultInputsOnly) process.exit(2);
if (enabledOutputs.length !== 0) process.exit(3);
const multicast = report.local.listeners.filter((line) =>
  /:6969\b|:17012\b|:18999\b|:18200\b|:18000\b|:18740\b|\b224\.|\b239\.|\b227\./.test(line),
);
if (multicast.length) {
  console.log(JSON.stringify({ multicast }, null, 2));
  process.exit(4);
}
