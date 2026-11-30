import { t } from "../shared/i18n.ts";
import { syntheticXml } from "./event.ts";
import { packFrame } from "./frame.ts";
import { acceptLabXml, exportAudit, isCotGatewayActive, lab, latestByUid, setAllowText, setGateway } from "./lab.ts";
import { advanceMarker, defaultMarkers, markerXml, type SimMarker } from "./sim.ts";

export type CotSender = (frame: Uint8Array) => boolean;

let sender: CotSender | null = null;
let simTimer = 0;
let simLast = 0;
let simLive: SimMarker[] = [];

export function bindOpticalSender(next: CotSender | null): void {
  sender = next;
}

export function stopSimulation(): void {
  if (simTimer) window.clearInterval(simTimer);
  simTimer = 0;
  simLive = [];
  const start = document.getElementById("dx-tak-sim-start");
  const stop = document.getElementById("dx-tak-sim-stop");
  if (start) start.hidden = false;
  if (stop) stop.hidden = true;
  document.querySelectorAll<HTMLInputElement>("#dx-tak-sim input").forEach((input) => {
    input.disabled = false;
  });
  paint("dx");
}

function simFields(id: string): string {
  const rows = defaultMarkers()
    .map(
      (marker, index) => `
          <div class="tak-row" data-sim-row>
            <label><span data-i18n="tak.uid"></span><input data-field="uid" value="${marker.uid}" spellcheck="false" /></label>
            <label><span data-i18n="tak.callsign"></span><input data-field="callsign" value="${marker.callsign}" spellcheck="false" /></label>
            <label><span data-i18n="tak.lat"></span><input data-field="lat" type="number" step="0.000001" value="${marker.lat}" /></label>
            <label><span data-i18n="tak.lon"></span><input data-field="lon" type="number" step="0.000001" value="${marker.lon}" /></label>
            <label><span data-i18n="tak.course"></span><input data-field="course" type="number" step="1" value="${marker.courseDeg}" /></label>
            <label><span data-i18n="tak.mps"></span><input data-field="speed" type="number" min="0" max="30" step="0.1" value="${marker.speedMps}" /></label>
            <label class="tak-on"><input data-field="on" type="checkbox" ${index < 2 ? "checked" : ""} /><span data-i18n="tak.enabled"></span></label>
          </div>`,
    )
    .join("");
  return `
          <div class="tak-sim" id="${id}-tak-sim">
            <p class="layout-label" data-i18n="tak.simTitle"></p>
            <p class="layout-hint" data-i18n="tak.simHint"></p>
            <label class="tak-interval">
              <span data-i18n="tak.interval"></span>
              <input id="${id}-tak-interval" type="number" min="1" max="30" step="1" value="2" />
            </label>
            ${rows}
            <div class="xfer-actions">
              <button type="button" class="btn-primary" id="${id}-tak-sim-start" data-i18n="tak.simStart"></button>
              <button type="button" class="btn-ghost" id="${id}-tak-sim-stop" data-i18n="tak.simStop" hidden></button>
            </div>
            <p class="layout-hint" data-i18n="tak.queuedNote"></p>
          </div>`;
}

export function takPanelHtml(scope: "diode" | "net"): string {
  const panel = scope === "diode" ? "data-pay-panel" : "data-net-panel";
  const id = scope === "diode" ? "dx" : "net";
  const sim = scope === "diode" ? simFields(id) : "";
  return `
        <section class="diode-block" ${panel}="tak" hidden>
          <p class="layout-hint" data-i18n="tak.lead"></p>
          <label class="diode-screen-group">
            <span class="layout-label" data-i18n="tak.allow"></span>
            <input id="${id}-tak-allow" type="text" spellcheck="false" readonly value="b-m-p, a-f-G, a-n-G" />
          </label>
          ${sim}
          ${
            scope === "diode"
              ? ""
              : `<div class="xfer-actions">
            <button type="button" class="btn-primary" id="${id}-tak-send" data-i18n="tak.send"></button>
            <button type="button" class="btn-secondary" id="${id}-tak-start" data-i18n="tak.start"></button>
            <button type="button" class="btn-ghost" id="${id}-tak-stop" data-i18n="tak.stop" hidden></button>
            <button type="button" class="btn-outline" id="${id}-tak-export" data-i18n="tak.export"></button>
          </div>`
          }
          <p class="diode-now" id="${id}-tak-status"></p>
          <p class="layout-hint" id="${id}-tak-stats"></p>
          <pre class="tak-log" id="${id}-tak-log"></pre>
        </section>`;
}

function readMarkers(): SimMarker[] {
  const rows = document.querySelectorAll<HTMLElement>("#dx-tak-sim [data-sim-row]");
  const markers: SimMarker[] = [];
  rows.forEach((row) => {
    const on = row.querySelector<HTMLInputElement>("[data-field=on]");
    if (!on?.checked) return;
    const value = (field: string) => row.querySelector<HTMLInputElement>(`[data-field=${field}]`)?.value ?? "";
    const lat = Number(value("lat"));
    const lon = Number(value("lon"));
    markers.push({
      uid: value("uid").trim(),
      callsign: value("callsign").trim(),
      lat: Number.isFinite(lat) ? lat : 0.1,
      lon: Number.isFinite(lon) ? lon : 0.1,
      courseDeg: Number(value("course")) || 0,
      speedMps: Number(value("speed")) || 0,
    });
  });
  return markers.slice(0, 4);
}

function simTick(queue: (xml: string) => Promise<{ ok: boolean; reason: string }>): void {
  const now = Date.now();
  const dt = simLast ? (now - simLast) / 1000 : intervalSeconds();
  simLast = now;
  simLive = simLive.map((marker) => advanceMarker(marker, dt));
  for (const marker of simLive) {
    const xml = markerXml(marker, Date.now());
    void queue(xml).then(() => paint("dx"));
  }
}

function intervalSeconds(): number {
  const input = document.getElementById("dx-tak-interval") as HTMLInputElement | null;
  const seconds = Number(input?.value);
  if (!Number.isFinite(seconds)) return 2;
  return Math.max(1, Math.min(30, seconds));
}

function startSimulation(queue: (xml: string) => Promise<{ ok: boolean; reason: string }>): void {
  stopSimulation();
  simLive = readMarkers();
  if (!simLive.length) {
    paint("dx", t("tak.simEmpty"));
    return;
  }
  document.querySelectorAll<HTMLInputElement>("#dx-tak-sim input").forEach((input) => {
    input.disabled = true;
  });
  const start = document.getElementById("dx-tak-sim-start");
  const stop = document.getElementById("dx-tak-sim-stop");
  if (start) start.hidden = true;
  if (stop) stop.hidden = false;
  simLast = 0;
  simTick(queue);
  simTimer = window.setInterval(() => simTick(queue), intervalSeconds() * 1000);
  paint("dx", t("tak.simOn"));
}

export function mountTakPanel(
  scope: "diode" | "net",
  queue?: (xml: string) => Promise<{ ok: boolean; reason: string }>,
): void {
  const id = scope === "diode" ? "dx" : "net";
  const status = document.getElementById(`${id}-tak-status`);
  if (!status || status.dataset.wired === "1") return;
  status.dataset.wired = "1";
  const allow = document.getElementById(`${id}-tak-allow`) as HTMLInputElement | null;
  const refresh = () => paint(id);
  allow?.addEventListener("change", () => {
    if (allow) allow.value = setAllowText(allow.value).join(", ");
    refresh();
  });
  document.getElementById(`${id}-tak-start`)?.addEventListener("click", () => {
    setGateway(true);
    window.dispatchEvent(new CustomEvent("wf-tak"));
    refresh();
  });
  document.getElementById(`${id}-tak-stop`)?.addEventListener("click", () => {
    setGateway(false);
    window.dispatchEvent(new CustomEvent("wf-tak"));
    refresh();
  });
  document.getElementById(`${id}-tak-send`)?.addEventListener("click", () => {
    if (allow) setAllowText(allow.value);
    const xml = syntheticXml();
    if (scope === "diode") {
      void queue?.(xml).then((result) => paint(id, result?.ok ? result.reason : t("tak.rejected", { reason: result?.reason ?? "queue" })));
      return;
    }
    const verdict = acceptLabXml(xml, "out");
    if (!verdict.ok) {
      paint(id, t("tak.rejected", { reason: verdict.reason }));
      return;
    }
    let frame: Uint8Array;
    try {
      frame = packFrame(xml);
    } catch {
      paint(id, t("tak.rejected", { reason: "size" }));
      return;
    }
    const sent = isCotGatewayActive() && !!sender?.(frame);
    paint(id, sent ? verdict.event.uid : t("tak.link"));
  });
  document.getElementById(`${id}-tak-sim-start`)?.addEventListener("click", () => {
    if (scope === "diode" && queue) startSimulation(queue);
  });
  document.getElementById(`${id}-tak-sim-stop`)?.addEventListener("click", () => stopSimulation());
  document.querySelectorAll<HTMLButtonElement>("[data-diode-role]").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.diodeRole === "rx") stopSimulation();
      else refresh();
    });
  });
  document.getElementById(`${id}-tak-export`)?.addEventListener("click", () => {
    const blob = new Blob([exportAudit()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "wayfold-tak-lab.json";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  refresh();
}

export function paintTakPanels(note = ""): void {
  paint("dx", note);
  paint("net", note);
}

function roleLabel(): string {
  if (document.body.classList.contains("diode-tx")) return t("tak.roleTx");
  if (document.body.classList.contains("diode-rx")) return t("tak.roleRx");
  return t("tak.roleNone");
}

function runLabel(): string {
  const id = document.body.classList.contains("diode-rx") ? "dr-state" : "dx-state";
  const text = document.getElementById(id)?.textContent?.trim();
  return text || t("tak.runOff");
}

function renderReceivedMarkers(): void {
  const list = document.getElementById("dr-marker-list");
  if (!list) return;
  const markers = latestByUid(lab.received);
  list.replaceChildren(
    ...markers.map((item) => {
      const row = document.createElement("li");
      const name = document.createElement("strong");
      name.textContent = item.callsign;
      const where = document.createElement("span");
      where.textContent = `${item.lat.toFixed(5)}, ${item.lon.toFixed(5)}`;
      const meta = document.createElement("span");
      meta.textContent = `${item.type} · ${item.time}`;
      row.append(name, where, meta);
      return row;
    }),
  );
  const empty = document.getElementById("dr-marker-empty");
  if (empty) empty.hidden = markers.length > 0;
}

function paint(id: string, note = ""): void {
  renderReceivedMarkers();
  const status = document.getElementById(`${id}-tak-status`);
  const stats = document.getElementById(`${id}-tak-stats`);
  const log = document.getElementById(`${id}-tak-log`);
  const start = document.getElementById(`${id}-tak-start`);
  const stop = document.getElementById(`${id}-tak-stop`);
  if (status) {
    if (id === "dx") status.textContent = note || (simTimer ? t("tak.simOn") : t("tak.simIdle"));
    else status.textContent = note || (lab.gateway ? t("tak.running") : t("tak.idle"));
  }
  if (stats) {
    const reasons = Object.entries(lab.reasons)
      .map(([reason, count]) => `${reason} ${count}`)
      .join(", ");
    const rx = document.body.classList.contains("diode-rx");
    const markers = latestByUid(lab.received);
    const markerText = markers.map((item) => `${item.callsign} ${item.lat.toFixed(5)},${item.lon.toFixed(5)}`).join(" · ");
    const speed =
      rx && lab.speedBps !== null ? t("tak.speed", { bps: lab.speedBps.toFixed(0) }) : t("tak.speedNone");
    stats.textContent = [
      t(rx ? "tak.faceRx" : "tak.face", { role: roleLabel(), run: runLabel() }),
      t("tak.stats", {
        gen: lab.generated,
        val: lab.validated,
        que: lab.queued,
        qr: lab.presented,
        rec: lab.reconstructed,
        rej: lab.rejected,
        bytes: lab.bytes,
      }),
      speed,
      reasons ? t("tak.reasons", { list: reasons }) : t("tak.reasonsNone"),
      markerText ? t("tak.markers", { list: markerText }) : t("tak.markersNone"),
    ].join("\n");
  }
  if (log) log.textContent = lab.audit.slice(-8).map((row) => `${row.ok ? "ok" : "no"} ${row.direction} ${row.reason} ${row.uid}`).join("\n");
  if (start) start.hidden = lab.gateway;
  if (stop) stop.hidden = !lab.gateway;
}
