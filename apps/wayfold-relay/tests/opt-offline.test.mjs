import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const files = [
  "../receive/worker-plan.ts",
  "../receive/worker.ts",
  "../receive/roi.ts",
  "../receive/decode-core.ts",
  "../receive/frame-grab.ts",
  "../receive/optics-metrics.ts",
  "../receive/sharpness.ts",
  "../shared/opt-trace.ts",
  "../shared/opt-ui.ts",
  "../shared/opt-flags.ts",
  "../diode/rx-controller.ts",
  "../diode/tx-controller.ts",
  "../color/profile.ts",
  "../color/palette.ts",
  "../color/matrices.ts",
  "../color/composite.ts",
  "../color/fit.ts",
  "../color/schedule.ts",
  "../color/quad.ts",
  "../color/direct.ts",
  "../color/engine.ts",
  "../color/live.ts",
  "../color/video-plan.ts",
  "../color/arq-observe.ts",
];

test("optical flags and the diode path do not open a network channel", () => {
  for (const file of files) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.equal(source.includes("fetch("), false, file);
    assert.equal(source.includes("new WebSocket"), false, file);
    assert.equal(source.includes("XMLHttpRequest"), false, file);
    assert.equal(source.includes("8787"), false, file);
  }
});

test("the TAK replay is outside the optical decoder and uses only the loopback socket", () => {
  const replay = readFileSync(new URL("../tak/replay.ts", import.meta.url), "utf8");
  const rx = readFileSync(new URL("../diode/rx-controller.ts", import.meta.url), "utf8");
  assert.match(replay, /const SINK = "ws:\/\/127\.0\.0\.1:8787\/cot"/);
  assert.match(replay, /new WebSocket\(SINK\)/);
  assert.doesNotMatch(replay, /ws:\/\/(?!127\.0\.0\.1:8787)/);
  assert.doesNotMatch(replay, /from ["'][^"']*rx-controller|decode-core|\/net\//);
  assert.doesNotMatch(rx, /replay\.ts|8787|new WebSocket|fetch\(/);
  assert.match(rx, /new CustomEvent\("wf-lab-cot"/);
});

test("the published CSP allows that loopback socket and still blocks http to it", () => {
  for (const file of ["../deploy/nginx-transfer.conf", "../deploy/nginx-transfer.live.conf"]) {
    const conf = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.match(conf, /connect-src 'self' wss:\/\/transfer\.wayfold\.xyz ws:\/\/127\.0\.0\.1:\* ws:\/\/localhost:\*/);
    assert.doesNotMatch(conf, /http:\/\/127\.0\.0\.1/);
    assert.doesNotMatch(conf, /script-src[^;]*unsafe-inline/);
  }
});
