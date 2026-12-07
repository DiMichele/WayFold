Object.defineProperty(globalThis, "document", {
  value: { documentElement: { lang: "" } },
  configurable: true,
});

import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

const { nffiPanelHtml, takPanelHtml } = await import("../tak/panel.ts");

test("the laboratory panel is present on both optical profiles", () => {
  const net = takPanelHtml("net");
  assert.match(net, /data-i18n="tak.lead"/);
  assert.doesNotMatch(net, /id="net-tak-send"/);
  assert.doesNotMatch(net, /id="net-tak-start"/);
  assert.doesNotMatch(net, /tak.export/);
  assert.doesNotMatch(net, /b-m-p, a-f-G, a-n-G/);
  const diode = takPanelHtml("diode");
  assert.match(diode, /id="dx-tak-start"/);
  assert.match(diode, /data-i18n="tak.transferStart"/);
  assert.match(diode, /id="dx-tak-stop"/);
  assert.doesNotMatch(diode, /tak-sim-start/);
  assert.doesNotMatch(diode, /b-m-p, a-f-G, a-n-G/);
  assert.doesNotMatch(net, /tak-sim-start/);
  assert.match(diode, /data-pay-panel="tak"/);
  assert.match(net, /data-net-panel="tak"/);
  const markup = readFileSync(new URL("../diode/markup.ts", import.meta.url), "utf8");
  assert.match(markup, /<option value="mono" selected/);
  assert.match(markup, /data-diode-pay="tak"/);
  assert.match(markup, /data-i18n="diode.pay.tak">CoT/);
  assert.match(markup, /data-diode-pay="nffi"/);
  assert.match(markup, /data-i18n="diode.pay.nffi">NFFI/);
  assert.match(markup, /id="dr-nffi"/);
  const netMarkup = readFileSync(new URL("../net/markup.ts", import.meta.url), "utf8");
  assert.match(netMarkup, /data-net-pay="tak"/);
  assert.match(netMarkup, /data-net-pay="nffi"/);
  assert.match(nffiPanelHtml("diode"), /data-pay-panel="nffi"/);
  assert.match(nffiPanelHtml("diode"), /id="dx-nffi-start"/);
  assert.match(nffiPanelHtml("net"), /data-net-panel="nffi"/);
  assert.doesNotMatch(nffiPanelHtml("net"), /id="net-nffi-start"/);
  assert.match(markup, /data-diode-role="tx"/);
  assert.match(markup, /data-diode-role="rx"/);
});
