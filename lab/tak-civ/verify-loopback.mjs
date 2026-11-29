import dgram from "node:dgram";
import { writeFileSync } from "node:fs";
import { syntheticXml } from "../../apps/wayfold-relay/tak/event.ts";
import { validateCot } from "../../apps/wayfold-relay/tak/validate.ts";

const host = "127.0.0.1";
const port = 17496;
const now = Date.now();
const xml = syntheticXml(now);
const socket = dgram.createSocket({ type: "udp4", reuseAddr: false });

const result = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("timeout")), 3000);
  socket.on("message", (msg, rinfo) => {
    clearTimeout(timer);
    let text = "";
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(msg);
    } catch {
      resolve({ ok: false, reason: "encoding", from: rinfo.address });
      return;
    }
    const verdict = validateCot(text, { now, allow: ["b-m-p", "a-f-G", "a-n-G"] });
    resolve({
      ok: verdict.ok,
      reason: verdict.ok ? "accepted" : verdict.reason,
      uid: verdict.ok ? verdict.event.uid : "",
      from: rinfo.address,
      bytes: msg.length,
    });
  });
  socket.on("error", reject);
  socket.bind(port, host, () => {
    const sent = Buffer.from(xml);
    socket.send(sent, port, host);
  });
});

socket.close();
const out = {
  at: new Date(now).toISOString(),
  sink: `${host}:${port}`,
  ...result,
  note: "Ricevitore locale di laboratorio. WinTAK non è il destinatario finché non è installato.",
};
const target = process.argv[2];
if (target) writeFileSync(target, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out));
if (!result.ok || result.from !== host) process.exit(1);
