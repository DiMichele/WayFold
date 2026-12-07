import { formatBytes } from "../diode/common.ts";
import { bindCameraPicker, type CameraPicker } from "../shared/cameras.ts";
import { onLangChange, t } from "../shared/i18n.ts";
import { endOptSession } from "../shared/opt-ui.ts";
import { formatBitrate } from "../shared/throughput.ts";
import { Modem, type HelperStatus, type ModemErrorKind, type ModemSnapshot } from "../modem/modem.ts";
import { LocalLink, type Role } from "./link.ts";
import { NET_CHANNEL, type NetBroadcast } from "./channel.ts";
import { netPay, onNetPay, syncDesk } from "./live.ts";
import { isCotGatewayActive, setGateway } from "../tak/lab.ts";
import { bindOpticalSender, paintTakPanels } from "../tak/panel.ts";
import { startLiveIntake } from "../tak/live.ts";
import { startLabReplay } from "../tak/replay.ts";
import { packFrame } from "../tak/frame.ts";
import { validateCot } from "../tak/validate.ts";
import { isPeerMarker } from "../tak/exchange.ts";
import { startNffiIntake } from "../tak/nffi-live.ts";
import { startNffiReplay } from "../tak/nffi-replay.ts";
import { packNffiFrame } from "../tak/nffi-frame.ts";
import { validateNffi } from "../tak/nffi.ts";
import { isPeerTrack } from "../tak/nffi-exchange.ts";
import { paintNffiPanels } from "../tak/panel.ts";

const ROLE_KEY = "wf-net-role";
const GRID_KEY = "wf-net-grid";
const CAMERA_KEY = "wf-net-camera";
const DEVICE_NAME = "WayFold Web";
const BROWSE_URL = "/browse/";
const LINK = { mtu: 1200, fps: 20, ecc: "L" as const };

type Action = "authorize" | "reject" | "disconnect" | "reconnect";

let role: Role = "share";
let modem: Modem | null = null;
let link: LocalLink | null = null;
let snapshot: ModemSnapshot | null = null;
let errorKind: ModemErrorKind | null = null;
let errorDetail = "";
let browseError = "";
let egressDown = false;
let wired = false;
let mounted = false;
let actionsKey = "";
let channel: BroadcastChannel | null = null;
let stopLive: (() => void) | null = null;
let stopReplay: (() => void) | null = null;
let stopNffi: (() => void) | null = null;
let stopNffiReplay: (() => void) | null = null;
const outboundNffi = new Map<string, string>();
const outbound = new Map<string, string>();

function el<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
}

function savedRole(): Role {
  return read(ROLE_KEY) === "join" ? "join" : "share";
}

function savedGrid(): number {
  const n = Number(read(GRID_KEY));
  return n === 1 || n === 4 ? n : 2;
}

/** Replaced in the portable file only. The public site never takes this branch. */
const PORTABLE_WISP = "wss://transfer.wayfold.xyz/wisp/?k=__WF_PORTABLE_WISP_KEY__";

function wispUrl(): string {
  if (location.protocol === "file:") return PORTABLE_WISP;
  return `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/wisp/`;
}

function broadcast(msg: NetBroadcast): void {
  if (!("BroadcastChannel" in window)) return;
  channel ??= new BroadcastChannel(NET_CHANNEL);
  channel.postMessage(msg);
}

function publish(): void {
  const h = snapshot?.helper;
  broadcast({
    t: "status",
    running: !!modem?.isRunning,
    role,
    state: h?.state ?? "",
    linkUp: !!h?.linkUp,
    inBps: h?.inBps ?? 0,
    outBps: h?.outBps ?? 0,
    inBytes: h?.inBytes ?? 0,
    outBytes: h?.outBytes ?? 0,
  });
}

function ensureModem(): Modem {
  if (modem) return modem;
  const host = el("net-modem")!;
  const root = document.createElement("div");
  host.append(root);
  modem = new Modem(root, {
    key: "net",
    title: "Rete",
    product: true,
    defaults: { grid: savedGrid(), ...LINK },
    idleText: () => t(modem?.isRunning ? "net.idle.waiting" : "net.idle.off"),
    onUpdate: (next) => {
      snapshot = next;
      render();
      publish();
    },
    onError: (kind, detail) => {
      errorKind = kind;
      errorDetail = detail;
      render();
    },
    onCameraChange: () => void cameraPicker?.refresh(),
  });
  modem.configure({ grid: savedGrid(), camera: read(CAMERA_KEY) ?? "", mode: "link", ...LINK });
  root.querySelector(".mdm-stage")?.insertAdjacentHTML("afterbegin", `<p class="net-caption" data-i18n="net.screenCaption">${t("net.screenCaption")}</p>`);
  root.querySelector(".mdm-side")?.insertAdjacentHTML("afterbegin", `<p class="net-caption" data-i18n="net.cameraCaption">${t("net.cameraCaption")}</p>`);
  root.querySelector(".mdm-preview")?.insertAdjacentHTML(
    "beforeend",
    `<div class="cam-hud" id="net-cam-hud" hidden><span id="net-cam-down"></span><span id="net-cam-up"></span></div>`,
  );
  return modem;
}

let cameraPicker: CameraPicker | null = null;

function flushOutbound(): void {
  if (!link) return;
  for (const [uid, xml] of outbound) {
    if (isPeerMarker(uid)) {
      outbound.delete(uid);
      continue;
    }
    let frame: Uint8Array;
    try {
      frame = packFrame(xml);
    } catch {
      outbound.delete(uid);
      continue;
    }
    if (link.sendCot(frame)) {
      outbound.delete(uid);
      paintTakPanels(uid);
    }
  }
  for (const [uid, xml] of outboundNffi) {
    if (isPeerTrack(uid)) {
      outboundNffi.delete(uid);
      continue;
    }
    let frame: Uint8Array;
    try {
      frame = packNffiFrame(xml);
    } catch {
      outboundNffi.delete(uid);
      continue;
    }
    if (link.sendNffi(frame)) {
      outboundNffi.delete(uid);
      paintNffiPanels(uid);
    }
  }
}

function queueLocalTrack(xml: string): Promise<{ ok: boolean; reason: string }> {
  const verdict = validateNffi(xml, Date.now());
  if (!verdict.ok) return Promise.resolve({ ok: false, reason: verdict.reason });
  if (isPeerTrack(verdict.track.uid)) return Promise.resolve({ ok: true, reason: "peer" });
  outboundNffi.set(verdict.track.uid, xml);
  flushOutbound();
  return Promise.resolve({ ok: true, reason: verdict.track.uid });
}

function queueLocalMarker(xml: string): Promise<{ ok: boolean; reason: string }> {
  const verdict = validateCot(xml, { now: Date.now(), allow: [] });
  if (!verdict.ok) return Promise.resolve({ ok: false, reason: verdict.reason });
  if (isPeerMarker(verdict.event.uid)) return Promise.resolve({ ok: true, reason: "peer" });
  outbound.set(verdict.event.uid, xml);
  flushOutbound();
  return Promise.resolve({ ok: true, reason: verdict.event.uid });
}

function closeLink(): void {
  bindOpticalSender(null);
  link?.close();
  link = null;
  modem?.useLink(null);
}

/** TAK keeps the optical link one-way. Every other mode, including web browsing, uses the IP path. */
function applySurface(current: LocalLink): void {
  if (netPay() === "tak" || netPay() === "nffi") {
    current.suspendIp();
    return;
  }
  if (role === "join") void serveBrowsing(current);
  else probeEgress(current);
}

function setRole(next: Role): void {
  if (next === role) return;
  stop();
  role = next;
  write(ROLE_KEY, role);
  errorKind = null;
  render();
}

async function serveBrowsing(current: LocalLink): Promise<void> {
  browseError = "";
  try {
    const { serveBrowseTransport } = await import("./transport.ts");
    if (link !== current) return;
    await serveBrowseTransport(current);
  } catch (e) {
    browseError = e instanceof Error ? e.message : String(e);
    render();
  }
}

/** The exit is wherever this page was served from: on a closed network that must be the offline package. */
function probeEgress(current: LocalLink): void {
  egressDown = false;
  let ws: WebSocket;
  try {
    ws = new WebSocket(wispUrl());
  } catch {
    egressDown = true;
    render();
    return;
  }
  const done = (ok: boolean) => {
    ws.onopen = ws.onerror = null;
    ws.close();
    if (link !== current) return;
    egressDown = !ok;
    render();
  };
  ws.onopen = () => done(true);
  ws.onerror = () => done(false);
}

async function start(): Promise<void> {
  errorKind = null;
  const m = ensureModem();
  const fps = Number(el<HTMLSelectElement>("net-fps")?.value);
  if (Number.isFinite(fps) && fps >= 10) m.configure({ fps });
  closeLink();
  const current = new LocalLink(role, DEVICE_NAME, wispUrl());
  link = current;
  bindOpticalSender((frame) => link?.sendCot(frame) ?? false);
  m.useLink(link);
  setGateway(netPay() === "tak" || netPay() === "nffi");
  applySurface(link);
  await m.start();
  if (link !== current) return;
  if (!m.isRunning) {
    setGateway(false);
    closeLink();
  }
  window.dispatchEvent(new CustomEvent("wf-tak"));
  void cameraPicker?.refresh();
  render();
  publish();
}

function stop(): void {
  modem?.stop();
  setGateway(false);
  window.dispatchEvent(new CustomEvent("wf-tak"));
  closeLink();
  void cameraPicker?.refresh();
  browseError = "";
  egressDown = false;
  render();
  publish();
}

function stateFor(h: HelperStatus | null): { state: string; hint: string; dot: string; code: string; actions: Action[] } {
  const running = !!modem?.isRunning;
  if (!running) return { state: t("net.state.off"), hint: t("net.hint.off"), dot: "", code: "", actions: [] };
  if (!h) return { state: t("net.idle.waiting"), hint: "", dot: "warn", code: "", actions: [] };
  if (h.state === "connected") {
    return h.linkUp
      ? { state: t("net.state.connected"), hint: t(role === "share" ? "net.hint.connectedShare" : "net.hint.connectedJoin"), dot: "ok", code: "", actions: ["disconnect"] }
      : { state: t("net.state.linkDown"), hint: t("net.hint.linkDown"), dot: "err", code: "", actions: ["disconnect"] };
  }
  if (role === "share") {
    if (h.awaiting) return { state: t("net.state.awaitingShare"), hint: t("net.hint.awaitingShare"), dot: "warn", code: h.code, actions: ["authorize", "reject"] };
    return { state: t("net.state.offering"), hint: t("net.hint.offering"), dot: "warn", code: "", actions: [] };
  }
  if (h.state === "searching") return { state: t("net.state.searching"), hint: t("net.hint.searching"), dot: "warn", code: "", actions: [] };
  if (h.state === "requesting") {
    return h.awaiting
      ? { state: t("net.state.awaitingJoin"), hint: t("net.hint.awaitingJoin"), dot: "warn", code: h.code, actions: [] }
      : { state: t("net.state.requesting"), hint: t("net.hint.requesting"), dot: "warn", code: h.code, actions: [] };
  }
  if (h.state === "rejected") return { state: t("net.state.rejected"), hint: t("net.hint.closed"), dot: "err", code: "", actions: ["reconnect"] };
  return { state: t("net.state.closed"), hint: t("net.hint.closed"), dot: "", code: "", actions: ["reconnect"] };
}

const ACTION_CLASS: Record<Action, string> = {
  authorize: "btn-primary",
  reject: "btn-secondary",
  disconnect: "btn-secondary",
  reconnect: "btn-primary",
};

function renderActions(actions: Action[]): void {
  const key = `${actions.join(",")}|${document.documentElement.lang}`;
  if (key === actionsKey) return;
  actionsKey = key;
  const box = el("net-actions");
  if (!box) return;
  box.replaceChildren(
    ...actions.map((action) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = ACTION_CLASS[action];
      btn.textContent = t(`net.action.${action}`);
      btn.dataset.netAction = action;
      return btn;
    }),
  );
  box.hidden = actions.length === 0;
}

function errorText(): string {
  if (browseError) return t("browse.failed", { msg: browseError });
  if (egressDown && role === "share") return t("net.error.egress");
  if (!errorKind || errorKind === "helper" || errorKind === "address") return "";
  if (errorKind === "camera") return t("net.error.camera", { msg: errorDetail });
  return t(`net.error.${errorKind}`);
}

function render(): void {
  if (!mounted) return;
  const running = !!modem?.isRunning;
  const h = running ? (snapshot?.helper ?? null) : null;

  document.querySelectorAll<HTMLButtonElement>("[data-net-role]").forEach((btn) => {
    const active = btn.dataset.netRole === role;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  document.body.classList.toggle("net-share", role === "share");
  document.body.classList.toggle("net-join", role === "join");

  const grid = modem?.current.grid ?? savedGrid();
  const stage = el("net-modem")!;
  stage.style.setProperty("--net-aspect", grid === 2 ? "2 / 1" : "1 / 1");
  stage.style.setProperty("--net-aspect-narrow", grid === 2 ? "1 / 2" : "1 / 1");
  document.querySelectorAll<HTMLButtonElement>("[data-net-grid]").forEach((btn) => {
    const on = Number(btn.dataset.netGrid) === grid;
    btn.classList.toggle("is-on", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
  });

  const view = stateFor(h);
  el("net-state")!.textContent = view.state;
  el("net-hint")!.textContent = view.hint;
  el("net-hint")!.hidden = !view.hint;
  el("net-dot")!.className = `net-dot ${view.dot}`;

  el("net-code")!.hidden = !view.code;
  el("net-code-value")!.textContent = view.code;
  renderActions(view.actions);

  const joining = role === "join";
  const browseReady = running && joining;
  el("net-browse-join")!.hidden = !joining;
  el("net-browse-share")!.hidden = joining;
  el("net-browse-wait")!.hidden = !joining || running;
  const browseBtn = el<HTMLButtonElement>("net-open-browse");
  if (browseBtn) {
    browseBtn.hidden = !joining;
    browseBtn.disabled = !browseReady;
  }

  const err = errorText();
  el("net-error")!.hidden = !err;
  el("net-error")!.textContent = err;

  el("net-start")!.hidden = running;
  el("net-stop")!.hidden = !running;
  el("net-fullscreen")!.hidden = !running;
  paintCameraRates(running);

  const fps = el<HTMLSelectElement>("net-fps");
  const currentFps = String(modem?.current.fps ?? LINK.fps);
  if (fps && fps.value !== currentFps && [...fps.options].some((option) => option.value === currentFps)) fps.value = currentFps;
  syncDesk(link, !!(running && h?.state === "connected" && h.linkUp));
  flushOutbound();
}

function paintCameraRates(running: boolean): void {
  const hud = el("net-cam-hud");
  if (!hud) return;
  hud.hidden = !running;
  if (!running) return;
  const h = snapshot?.helper;
  const down = el("net-cam-down");
  const up = el("net-cam-up");
  if (down) down.textContent = `↓ ${formatBitrate(h?.inBps ?? 0)} · ${t("net.stat.down")} ${formatBytes(h?.inBytes ?? 0)}`;
  if (up) up.textContent = `↑ ${formatBitrate(h?.outBps ?? 0)} · ${t("net.stat.up")} ${formatBytes(h?.outBytes ?? 0)}`;
}

function pageUrl(raw: string): string {
  const text = raw.trim();
  if (/^https?:\/\//i.test(text)) return text;
  if (/^[^\s/]+\.[a-z]{2,}(:\d+)?(\/\S*)?$/i.test(text) || /^localhost(:\d+)?(\/\S*)?$/i.test(text)) return `https://${text}`;
  return `https://lite.duckduckgo.com/lite/?q=${encodeURIComponent(text)}`;
}

/** The portable file cannot register the proxy service worker, so the window loads pages through the link directly. */
function openFileBrowse(features: string): void {
  const child = window.open("", "wf-browse", features);
  if (!child) return;
  const host = window as Window & { __wfLoad?: (url: string) => Promise<string> };
  host.__wfLoad = async (raw: string) => {
    if (!link || link.role !== "join") throw new Error(t("browse.status.waiting"));
    const { loadThroughLink } = await import("./transport.ts");
    return loadThroughLink(link, pageUrl(raw));
  };
  child.document.open();
  child.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>WayFold</title>
<style>body{margin:0;font:15px/1.4 sans-serif;display:flex;flex-direction:column;height:100vh}form{display:flex;gap:8px;padding:8px;background:#1c2430}input{flex:1;padding:8px 10px;border-radius:8px;border:0}button{padding:8px 14px;border:0;border-radius:8px;background:#3d9a6a;color:#fff}iframe{flex:1;width:100%;border:0}p{margin:8px;color:#a33}</style>
</head><body><form><input id="u" placeholder="https://"><button>Vai</button></form><p id="e" hidden></p><iframe id="f" sandbox="allow-scripts allow-forms allow-popups"></iframe>
<script>
var f=document.getElementById("f"),e=document.getElementById("e"),box=document.getElementById("u");
function go(url){e.hidden=true;e.textContent="";opener.__wfLoad(url).then(function(html){f.srcdoc=html}).catch(function(err){e.hidden=false;e.textContent=err&&err.message?err.message:String(err)})}
document.querySelector("form").onsubmit=function(ev){ev.preventDefault();go(box.value)};
window.addEventListener("message",function(ev){if(ev.data&&ev.data.t==="wf-go"&&ev.data.url){box.value=ev.data.url;go(ev.data.url)}});
</script></body></html>`);
  child.document.close();
}

function wireOnce(): void {
  if (wired) return;
  wired = true;
  document.querySelectorAll<HTMLButtonElement>("[data-net-role]").forEach((btn) => {
    btn.addEventListener("click", () => setRole(btn.dataset.netRole === "join" ? "join" : "share"));
  });
  document.querySelectorAll<HTMLButtonElement>("[data-net-grid]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const grid = Number(btn.dataset.netGrid);
      write(GRID_KEY, String(grid));
      ensureModem().configure({ grid });
      render();
    });
  });
  el<HTMLSelectElement>("net-fps")?.addEventListener("change", (e) => {
    const fps = Number((e.target as HTMLSelectElement).value);
    if (!Number.isFinite(fps)) return;
    ensureModem().configure({ fps });
  });
  el("net-start")?.addEventListener("click", () => void start());
  el("net-stop")?.addEventListener("click", stop);
  el("net-fullscreen")?.addEventListener("click", () => modem?.fullscreen());
  el("net-actions")?.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-net-action]");
    if (btn?.dataset.netAction) modem?.action(btn.dataset.netAction);
  });
  onNetPay(() => {
    if (link && modem?.isRunning) {
      setGateway(netPay() === "tak" || netPay() === "nffi");
      applySurface(link);
    }
    render();
  });
  el("net-open-browse")?.addEventListener("click", () => {
    if (!link || role !== "join" || !modem?.isRunning) return;
    // A separate window: as a tab it would hide this page, and a hidden page stops painting QR codes.
    const w = Math.round(screen.availWidth * 0.8);
    const h = Math.round(screen.availHeight * 0.85);
    const features = `popup,width=${w},height=${h}`;
    if (location.protocol === "file:") {
      openFileBrowse(features);
      return;
    }
    window.open(BROWSE_URL, "wf-browse", features);
  });
  window.addEventListener("wf-tak", () => {
    if (isCotGatewayActive()) link?.suspendIp();
    render();
  });
  window.addEventListener("pagehide", () => broadcast({ t: "gone" }));
  onLangChange(() => {
    actionsKey = "";
    void cameraPicker?.refresh();
    paintNffiPanels();
    render();
  });
}

export function mountNet(): void {
  wireOnce();
  mounted = true;
  role = savedRole();
  const m = ensureModem();
  const select = el<HTMLSelectElement>("net-camera");
  if (select) cameraPicker ??= bindCameraPicker(select, {
    current: () => m.cameraSelection,
    active: () => m.activeCamera(),
    automatic: () => t("net.cameraDefault"),
    unnamed: (i) => `${t("net.camera")} ${i}`,
    choose: async (id) => {
      if (await m.selectCamera(id)) write(CAMERA_KEY, id);
    },
  });
  stopReplay?.();
  stopLive?.();
  stopNffi?.();
  stopNffiReplay?.();
  stopReplay = startLabReplay();
  stopNffiReplay = startNffiReplay();
  stopLive = startLiveIntake(queueLocalMarker);
  stopNffi = startNffiIntake(queueLocalTrack);
  render();
}

export function unmountNet(): void {
  cameraPicker?.dispose();
  cameraPicker = null;
  stopLive?.();
  stopLive = null;
  stopNffi?.();
  stopNffi = null;
  stopReplay?.();
  stopReplay = null;
  stopNffiReplay?.();
  stopNffiReplay = null;
  outbound.clear();
  outboundNffi.clear();
  stop();
  endOptSession();
  mounted = false;
  document.body.classList.remove("net-share", "net-join");
}
