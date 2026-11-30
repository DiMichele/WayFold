Object.defineProperty(globalThis, "document", {
  value: { documentElement: { lang: "" } },
  configurable: true,
});

import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const { takPanelHtml } = await import("../tak/panel.ts");

test("the laboratory panel is present on both optical profiles", () => {
  const net = takPanelHtml("net");
  assert.match(net, /id="net-tak-send"/);
  assert.match(net, /id="net-tak-start"/);
  assert.match(net, /id="net-tak-stop"/);
  assert.match(net, /id="net-tak-export"/);
  assert.match(net, /data-i18n="tak.lead"/);
  assert.match(net, /b-m-p, a-f-G, a-n-G/);
  assert.match(net, /readonly/);
  const diode = takPanelHtml("diode");
  assert.doesNotMatch(diode, /id="dx-tak-send"/);
  assert.doesNotMatch(diode, /id="dx-tak-start"/);
  assert.doesNotMatch(diode, /tak\.start/);
  assert.match(diode, /id="dx-tak-sim-start"/);
  assert.match(diode, /id="dx-tak-sim-stop"/);
  assert.doesNotMatch(net, /tak-sim-start/);
  assert.match(diode, /data-pay-panel="tak"/);
  assert.match(net, /data-net-panel="tak"/);
  const markup = readFileSync(new URL("../diode/markup.ts", import.meta.url), "utf8");
  assert.match(markup, /<option value="mono" selected/);
  assert.match(markup, /data-diode-pay="tak"/);
  assert.match(markup, /data-diode-role="tx"/);
  assert.match(markup, /data-diode-role="rx"/);
});
