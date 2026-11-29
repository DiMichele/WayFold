import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

function source(path) {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

const diodePath = [
  "../tak/allowlist.ts",
  "../tak/diode-adapter.ts",
  "../tak/event.ts",
  "../tak/frame.ts",
  "../tak/gate.ts",
  "../tak/lab.ts",
  "../tak/optical-lab.ts",
  "../tak/panel.ts",
  "../tak/policy.ts",
  "../tak/sim.ts",
  "../tak/validate.ts",
  "../diode/controller.ts",
  "../diode/rx-controller.ts",
  "../diode/tx-controller.ts",
];

test("the diode CoT files do not import or call the bidirectional mux", () => {
  for (const path of diodePath) {
    const text = source(path);
    assert.doesNotMatch(text, /sendCot/, path);
    assert.doesNotMatch(text, /from ["'][^"']*\/net\//, path);
  }
  const diode = source("../diode/controller.ts");
  assert.match(diode, /queueCotEvent/);
  assert.doesNotMatch(diode, /bindOpticalSender/);
  const panel = source("../tak/panel.ts");
  const branch = panel.slice(panel.indexOf('scope === "diode"'), panel.indexOf("sender?.("));
  assert.match(branch, /queue\?\.\(xml\)/);
  assert.match(branch, /return;/);
  const net = source("../net/controller.ts");
  assert.match(net, /bindOpticalSender\(\(frame\) => link\?\.sendCot\(frame\)/);
});

test("the diode receiver consumes a CoT envelope and does not answer it", () => {
  const rx = source("../diode/rx-controller.ts");
  const start = rx.indexOf("=== COT_MIME");
  const end = rx.indexOf("const policy = currentPolicy()", start);
  assert.ok(start > 0 && end > start);
  const branch = rx.slice(start, end);
  assert.match(branch, /acceptLabXml\(xml, "in"\)/);
  assert.doesNotMatch(branch, /acceptLabXml\([^)]*"out"/);
  assert.doesNotMatch(branch, /download\(|fetch\(|new WebSocket|dgram|sendCot|packCotEnvelope|queueCotEvent|bindOpticalSender/);
});

test("the diode adapter exports no reply builder", async () => {
  const adapter = await import("../tak/diode-adapter.ts");
  assert.deepEqual(Object.keys(adapter).sort(), ["COT_FILENAME", "COT_MIME", "packCotEnvelope", "readCotEnvelope"]);
});
