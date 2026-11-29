Object.defineProperty(globalThis, "document", {
  value: { documentElement: { lang: "" } },
  configurable: true,
});

import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const { takPanelHtml } = await import("../tak/panel.ts");

test("the laboratory panel is present on both optical profiles", () => {
  for (const scope of ["diode", "net"]) {
    const html = takPanelHtml(scope);
    const id = scope === "diode" ? "dx" : "net";
    assert.match(html, new RegExp(`id="${id}-tak-send"`));
    assert.match(html, new RegExp(`id="${id}-tak-start"`));
    assert.match(html, new RegExp(`id="${id}-tak-stop"`));
    assert.match(html, new RegExp(`id="${id}-tak-export"`));
    assert.match(html, /data-i18n="tak.lead"/);
    assert.match(html, /b-m-p, a-f-G, a-n-G/);
    assert.match(html, /readonly/);
  }
  assert.match(takPanelHtml("diode"), /id="dx-tak-sim-start"/);
  assert.match(takPanelHtml("diode"), /id="dx-tak-sim-stop"/);
  assert.doesNotMatch(takPanelHtml("net"), /tak-sim-start/);
  assert.match(takPanelHtml("diode"), /data-pay-panel="tak"/);
  assert.match(takPanelHtml("net"), /data-net-panel="tak"/);
  const markup = readFileSync(new URL("../diode/markup.ts", import.meta.url), "utf8");
  assert.match(markup, /<option value="mono" selected/);
  assert.match(markup, /data-diode-pay="tak"/);
  assert.match(markup, /data-diode-role="tx"/);
  assert.match(markup, /data-diode-role="rx"/);
});
