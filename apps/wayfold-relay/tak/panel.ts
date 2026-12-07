import { t } from "../shared/i18n.ts";
import { syntheticXml } from "./event.ts";
import { packFrame } from "./frame.ts";
import { acceptLabXml, exportAudit, isCotGatewayActive, lab, latestByUid, setAllowText, setGateway } from "./lab.ts";
import { latestNffi, nffiLab } from "./nffi-lab.ts";

export type CotSender = (frame: Uint8Array) => boolean;

let sender: CotSender | null = null;

export function bindOpticalSender(next: CotSender | null): void {
  sender = next;
}

export function stopSimulation(): void {}

export function nffiPanelHtml(scope: "diode" | "net"): string {
  const panel = scope === "diode" ? "data-pay-panel" : "data-net-panel";
  const id = scope === "diode" ? "dx" : "net";
  if (scope === "diode") {
    return `
        <section class="diode-block" ${panel}="nffi" hidden>
          <p class="layout-hint" data-i18n="nffi.lead"></p>
          <div class="xfer-actions">
            <button type="button" class="btn-primary" id="dx-nffi-start" data-i18n="nffi.transferStart"></button>
            <button type="button" class="btn-ghost" id="dx-nffi-stop" data-i18n="nffi.transferStop" hidden></button>
          </div>
          <p class="diode-now" id="dx-nffi-status"></p>
        </section>`;
  }
  return `
        <section class="diode-block" ${panel}="nffi" hidden>
          <p class="layout-hint" data-i18n="nffi.lead"></p>
          <p class="diode-now" id="${id}-nffi-status" hidden></p>
        </section>`;
}

export function mountNffiPanel(): void {
  const status = document.getElementById("dx-nffi-status");
  if (!status || status.dataset.wired === "1") return;
  status.dataset.wired = "1";
  const openLane = () => {
    document.querySelector<HTMLButtonElement>('[data-diode-role="tx"]')?.click();
    document.querySelector<HTMLButtonElement>('[data-diode-pay="nffi"]')?.click();
    document.getElementById("dx-start")?.click();
    paintNffi();
  };
  document.getElementById("dx-nffi-start")?.addEventListener("click", openLane);
  document.getElementById("dx-nffi-stop")?.addEventListener("click", () => {
    document.getElementById("dx-stop")?.click();
    paintNffi();
  });
  paintNffi();
}

export function paintNffiPanels(note = ""): void {
  paintNffi(note);
}

function renderNffiTracks(): void {
  const list = document.getElementById("dr-nffi-list");
  if (!list) return;
  const tracks = latestNffi(nffiLab.received);
  list.replaceChildren(
    ...tracks.map((item) => {
      const row = document.createElement("li");
      const name = document.createElement("strong");
      name.textContent = item.callsign;
      const where = document.createElement("span");
      where.textContent = `${item.lat.toFixed(5)}, ${item.lon.toFixed(5)}`;
      const meta = document.createElement("span");
      meta.textContent = item.time;
      row.append(name, where, meta);
      return row;
    }),
  );
  const empty = document.getElementById("dr-nffi-empty");
  if (empty) empty.hidden = tracks.length > 0;
}

function paintNffi(note = ""): void {
  renderNffiTracks();
  const status = document.getElementById("dx-nffi-status");
  const transmitting = document.getElementById("dx-start")?.hidden === true;
  const shown = note || nffiLab.lastUid;
  if (status) status.textContent = transmitting ? shown || t("nffi.transferWait") : t("nffi.transferIdle");
  const start = document.getElementById("dx-nffi-start");
  const stop = document.getElementById("dx-nffi-stop");
  if (start) start.hidden = transmitting;
  if (stop) stop.hidden = !transmitting;
}

export function takPanelHtml(scope: "diode" | "net"): string {
  const panel = scope === "diode" ? "data-pay-panel" : "data-net-panel";
  const id = scope === "diode" ? "dx" : "net";
  if (scope === "diode") {
    return `
        <section class="diode-block" ${panel}="tak" hidden>
          <p class="layout-hint" data-i18n="tak.lead"></p>
          <div class="xfer-actions">
            <button type="button" class="btn-primary" id="dx-tak-start" data-i18n="tak.transferStart"></button>
            <button type="button" class="btn-ghost" id="dx-tak-stop" data-i18n="tak.transferStop" hidden></button>
          </div>
          <p class="diode-now" id="dx-tak-status"></p>
        </section>`;
  }
  return `
        <section class="diode-block" ${panel}="tak" hidden>
          <p class="layout-hint" data-i18n="tak.lead"></p>
          <p class="diode-now" id="${id}-tak-status" hidden></p>
        </section>`;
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
  document.getElementById("dx-tak-start")?.addEventListener("click", () => {
    document.querySelector<HTMLButtonElement>('[data-diode-role="tx"]')?.click();
    document.querySelector<HTMLButtonElement>('[data-diode-pay="tak"]')?.click();
    document.getElementById("dx-start")?.click();
    refresh();
  });
  document.getElementById("dx-tak-stop")?.addEventListener("click", () => {
    document.getElementById("dx-stop")?.click();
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
  document.querySelectorAll<HTMLButtonElement>("[data-diode-role]").forEach((btn) => {
    btn.addEventListener("click", () => refresh());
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
  const transmitting = document.getElementById("dx-start")?.hidden === true;
  if (status) {
    if (id === "dx") {
      status.textContent = note || (transmitting ? (lab.validated > 0 && lab.lastUid ? lab.lastUid : t("tak.transferWait")) : t("tak.transferIdle"));
    } else if (note) status.textContent = note;
  }
  if (stats) {
    const reasons = Object.entries(lab.reasons)
      .map(([reason, count]) => `${reason} ${count}`)
      .join(", ");
    const rx = document.body.classList.contains("diode-rx");
    const markers = latestByUid(lab.received);
    const markerText = markers.map((item) => `${item.callsign} ${item.lat.toFixed(5)},${item.lon.toFixed(5)}`).join(" · ");
    const speed = rx && lab.speedBps !== null ? t("tak.speed", { bps: lab.speedBps.toFixed(0) }) : t("tak.speedNone");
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
  if (start) start.hidden = id === "dx" ? transmitting : lab.gateway;
  if (stop) stop.hidden = id === "dx" ? !transmitting : !lab.gateway;
  const dxStart = document.getElementById("dx-tak-start");
  const dxStop = document.getElementById("dx-tak-stop");
  if (dxStart) dxStart.hidden = transmitting;
  if (dxStop) dxStop.hidden = !transmitting;
}
