import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const chrome = process.env.CHROME ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const profile = mkdtempSync(join(tmpdir(), "wf-tak-ui-"));
const port = 9223;
const child = spawn(
  chrome,
  [
    "--headless=new",
    "--disable-gpu",
    "--ignore-certificate-errors",
    `--remote-debugging-port=${port}`,
    "--remote-allow-origins=*",
    `--user-data-dir=${profile}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function target() {
  for (let i = 0; i < 20; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const pages = await response.json();
      const page = pages.find((item) => item.type === "page");
      if (page?.webSocketDebuggerUrl) return page;
    } catch {
      /* chrome still starting */
    }
    await sleep(200);
  }
  throw new Error("chrome");
}

const page = await target();
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.addEventListener("open", resolve, { once: true });
  ws.addEventListener("error", reject, { once: true });
});

let seq = 0;
const pending = new Map();
ws.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  const wait = pending.get(message.id);
  if (wait) {
    pending.delete(message.id);
    wait(message);
  }
});

function send(method, params = {}) {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve) => pending.set(id, resolve));
}

await send("Page.enable");
await send("Page.navigate", { url: "https://127.0.0.1:5173/#diode" });
await sleep(1500);
const clicked = await send("Runtime.evaluate", {
  expression: `(() => {
    document.querySelector('[data-diode-pay="tak"]').click();
    const panel = document.querySelector('[data-pay-panel="tak"]');
    document.getElementById("dx-tak-send").click();
    return panel.hidden;
  })()`,
  returnByValue: true,
});
await sleep(800);
const read = await send("Runtime.evaluate", {
  expression: `(() => ({
    panelHidden: document.querySelector('[data-pay-panel="tak"]').hidden,
    allow: document.getElementById("dx-tak-allow").value,
    status: document.getElementById("dx-tak-status").textContent,
    stats: document.getElementById("dx-tak-stats").textContent,
    log: document.getElementById("dx-tak-log").textContent,
    mono: document.getElementById("dx-color").value,
    netHidden: document.querySelector('[data-net-panel="tak"]').hidden
  }))()`,
  returnByValue: true,
});

const result = {
  class: "local",
  clickedHiddenBeforePaint: clicked.result?.result?.value ?? null,
  ui: read.result?.result?.value ?? null,
  error: read.result?.exceptionDetails?.text ?? clicked.result?.exceptionDetails?.text ?? null,
};
console.log(JSON.stringify(result, null, 2));
ws.close();
child.kill();
const ui = result.ui;
if (!ui || ui.panelHidden || ui.allow !== "b-m-p, a-f-G, a-n-G" || ui.mono !== "mono" || !/lab-marker-01|scartato|Coda|non disponibile/i.test(`${ui.status} ${ui.log}`)) {
  process.exit(1);
}
