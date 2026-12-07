import { LTDecoder } from "../shared/fountain.ts";
import { parseEnvelope, PREVIEW_MIME_TYPES } from "../shared/envelope.ts";
import { symbolsFromWorker } from "../shared/optical.ts";
import { SESSION_STALL_TIMEOUT_MS, SOFT_ORIGINAL_LIMIT } from "../shared/limits.ts";
import { getOptFlags } from "../shared/opt-flags.ts";
import { optTrace, timed, wallNow } from "../shared/opt-trace.ts";
import { beginOptSession, endOptSession, ensureOptHud, removeOptHud, renderOptHud } from "../shared/opt-ui.ts";
import { formatKBps } from "../shared/throughput.ts";
import { fnv1a, parseFrame, type FrameHeader } from "../shared/protocol.ts";
import { t, onLangChange } from "../shared/i18n.ts";
import { availableVideoInput, bindCameraPicker, openVideoInput, trackDeviceId, type CameraPicker } from "../shared/cameras.ts";
import {
  applyQrFocusConstraints,
  describeExposure,
  hasFocusControl,
  tapPointInVideoFrame,
  type FocusModePref,
  type FocusPoint,
  type QrTrackCapabilities,
} from "./camera.ts";
import { readVideoRegion } from "./frame-grab.ts";
import { captureColor, colorSearchRect, noteLocatedGeometry } from "../color/live.ts";
import { colorPixelRatio } from "../color/direct.ts";
import type { OpticalProfileId } from "../color/profile.ts";
import type { Raster } from "../color/composite.ts";
import { noteDecodedGeometry, noteOpticsFrame } from "./optics-metrics.ts";
import { workerPlanFields } from "./worker-plan.ts";
import { jobLocalRects, RoiSession, type GrabJob } from "./roi.ts";
import type { Quad, Rect } from "./decode-core.ts";

/** Overhead tipico LT per stimare i frame ancora necessari (spesso si completa prima). */
const OVERHEAD_EST = 1.12;
const OVERHEAD_OPTIMISTIC = 1.06;
const STATS_WINDOW_MS = 1600;
const STATS_TICK_MS = 200;

function el<T extends HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

const CAMERA_GRANTED_KEY = "ot-camera-granted";

let stream: MediaStream | null = null;
let cameraPicker: CameraPicker | null = null;
let preferredCamera = "";
let cameraChoice = "";
let cameraPending = false;
let decoder: LTDecoder | null = null;
let activeHeader: FrameHeader | null = null;
let startTs = 0;
let lastProgressTs = 0;
let captureGen = 0;
let done = false;
let running = false;
let paused = false;
/** Pausa automatica dopo tab/app in background: serve un tap su Riprendi per riaprire la camera. */
let bgPaused = false;
let statsTimer: number | null = null;
let objectUrl: string | null = null;
let finishMeta: { kib: number; sec: string } | null = null;
const workers: Worker[] = [];
const busy: boolean[] = [];
const captureTimes: number[] = [];
const decodeTimes: number[] = [];
const progressSamples: { t: number; solved: number; frames: number; bytes: number }[] = [];
let lastRateLabel = "";
let lastEtaLabel = "";
/** EMA secondi rimanenti: scende in fretta, sale piano (evita “3 min” spuri). */
let etaEmaSec = 0;
const rejectedLargeSessions = new Set<string>();
const grab = document.createElement("canvas");
const colorProbe = document.createElement("canvas");
let focusTimer: number | null = null;
let focusBusy = false;
let focusQueued: { point: FocusPoint; pref: FocusModePref; kind: "startup" | "tap" } | null = null;
let lastFocusPoint: FocusPoint = { x: 0.5, y: 0.5 };
let focusSupported: boolean | null = null;
const roi = new RoiSession();
let grabGen = 0;
const slotGrab: { gen: number; ox: number; oy: number; color?: boolean; profile?: OpticalProfileId }[] = [];
let rxProfile: OpticalProfileId | null = null;
let colorProbePhase = 0;
let colorRect: { x: number; y: number; w: number; h: number } | null = null;
let colorMisses = 0;
let colorCaptures = 0;
let colorSeen = 0;
let colorForceFull = false;
let colorPhase = 0;

/** Scaricato e rimanente: MB decimali, oppure KB sotto 1 MB. */
function formatBytes(n: number): string {
  const v = Math.max(0, n);
  if (v < 1_000_000) {
    const kb = v / 1_000;
    return `${kb < 10 ? kb.toFixed(1) : kb.toFixed(0)} KB`;
  }
  return `${(v / 1_000_000).toFixed(2)} MB`;
}

function sessionKey(header: FrameHeader): string {
  return [header.sessionId, header.k, header.blockLen, header.totalLen, header.payloadFnv].join(":");
}

function headersCompatible(a: FrameHeader, b: FrameHeader): boolean {
  return (
    a.sessionId === b.sessionId &&
    a.k === b.k &&
    a.blockLen === b.blockLen &&
    a.totalLen === b.totalLen &&
    a.payloadFnv === b.payloadFnv
  );
}

function setText(id: string, value: string): void {
  const node = document.getElementById(id);
  if (node) node.textContent = value;
}

function showRecvError(message: string | null, showFallback = false): void {
  const err = el("recv-error");
  const tips = el("recv-tips");
  if (err) {
    if (!message) {
      err.hidden = true;
      err.textContent = "";
    } else {
      err.hidden = false;
      err.textContent = message;
    }
  }
  if (tips) tips.hidden = !showFallback;
}

function resetProgressSamples(): void {
  progressSamples.length = 0;
  lastRateLabel = "";
  lastEtaLabel = "";
  etaEmaSec = 0;
}

function syncStatsVisibility(): void {
  const stats = document.querySelector("#xfer-progress .xfer-stats") as HTMLElement | null;
  if (stats) stats.hidden = !decoder || done;
}

function updateProgressUi(pct: number, rate: string, eta: string, doneBytes: number, leftBytes: number): void {
  const bar = el("bar");
  const pctEl = el("xfer-pct");
  if (bar) bar.style.width = `${pct.toFixed(1)}%`;
  if (pctEl) {
    if (running && !decoder && !done) pctEl.textContent = "…";
    else pctEl.textContent = `${Math.min(100, Math.round(pct))}%`;
  }
  setText("m-rate", rate);
  setText("m-eta", eta);
  setText("m-done", formatBytes(doneBytes));
  setText("m-left", formatBytes(leftBytes));
  updateXferState();
}

function formatRate(bytesPerSec: number): string {
  return formatKBps(bytesPerSec);
}

function formatEta(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return lastEtaLabel || "…";
  if (seconds < 1.25) return "< 1 s";
  if (seconds < 90) return `${Math.ceil(seconds)} s`;
  if (seconds < 180) return `${Math.round(seconds / 5) * 5} s`;
  return `${Math.max(1, Math.round(seconds / 60))} min`;
}

/** Byte/s stimati dai QR decodificati negli ultimi `windowMs` (reattivo). */
function decodeWindowByteRate(now: number, blockLen: number, windowMs = 1000): number {
  let i = decodeTimes.length - 1;
  let count = 0;
  while (i >= 0 && decodeTimes[i]! >= now - windowMs) {
    count++;
    i--;
  }
  if (count <= 0) return 0;
  const oldest = decodeTimes[i + 1]!;
  const dt = Math.max(0.15, (now - oldest) / 1000);
  return (count * blockLen) / dt;
}

function smoothEta(rawSec: number): number {
  if (!Number.isFinite(rawSec) || rawSec < 0) return etaEmaSec;
  if (etaEmaSec <= 0) {
    etaEmaSec = rawSec;
    return etaEmaSec;
  }
  // Scende in fretta (si stava sovrastimando), sale piano (evita picchi).
  if (rawSec < etaEmaSec) etaEmaSec = 0.35 * etaEmaSec + 0.65 * rawSec;
  else etaEmaSec = 0.82 * etaEmaSec + 0.18 * rawSec;
  return etaEmaSec;
}

/**
 * Progresso/ETA per fountain code: i blocchi "solved" restano bassi a lungo e
 * poi salgono di colpo. L'ETA deve basarsi sui frame unici ricevuti e sul rate
 * recente, non su solved/elapsed (che produce stime di minuti fasulle).
 */
function refreshReceiveStats(): void {
  if (!running || done || !decoder || !activeHeader) return;

  const now = performance.now();
  const solved = decoder.solvedCount;
  const frames = decoder.framesNew;
  const blockLen = Math.max(1, decoder.blockLen);
  const total = Math.max(1, activeHeader.totalLen);
  const k = Math.max(1, decoder.k);
  const elapsed = Math.max(0.08, (now - startTs) / 1000);
  const targetFrames = k * OVERHEAD_EST;
  const optimisticTarget = k * OVERHEAD_OPTIMISTIC;

  const pctSolved = solved / k;
  const pctFrames = Math.min(1.05, frames / targetFrames);
  // I frame unici tracciano il lavoro reale; solved serve solo in coda.
  const pct = Math.min(99, Math.max(pctFrames, pctSolved) * 100);
  const doneBytes = Math.min(
    total,
    Math.max(pctSolved * total, Math.min(1, frames / targetFrames) * total),
  );
  const leftBytes = Math.max(0, total - doneBytes);

  if (!paused) {
    progressSamples.push({ t: now, solved, frames, bytes: doneBytes });
    while (progressSamples.length > 1 && progressSamples[0]!.t < now - STATS_WINDOW_MS) {
      progressSamples.shift();
    }
  }

  const avgByteRate = frames > 0 ? (frames * blockLen) / elapsed : 0;
  const avgFrameRate = frames > 0 ? frames / elapsed : 0;

  let winByteRate = 0;
  let winFrameRate = 0;
  let winSolveRate = 0;
  if (progressSamples.length >= 2) {
    const a = progressSamples[0]!;
    const b = progressSamples[progressSamples.length - 1]!;
    const dt = (b.t - a.t) / 1000;
    if (dt >= 0.25) {
      winByteRate = Math.max(0, (b.bytes - a.bytes) / dt);
      winFrameRate = Math.max(0, (b.frames - a.frames) / dt);
      winSolveRate = Math.max(0, (b.solved - a.solved) / dt);
    }
  }

  const liveByteRate = decodeWindowByteRate(now, blockLen, 900);
  // Stima per l'ETA. Non è il goodput istantaneo, di sessione o finale della HUD.
  const byteRate =
    winByteRate > 0
      ? Math.max(winByteRate, liveByteRate * 0.35)
      : Math.max(liveByteRate, avgByteRate);
  const frameRate = winFrameRate > 0.15 ? winFrameRate : Math.max(winFrameRate, avgFrameRate);

  let rateLabel = formatRate(byteRate);
  let etaLabel: string;

  const remainBlocks = Math.max(0, k - solved);
  const remainOptimistic = Math.max(0, optimisticTarget - frames);
  const remainConservative = Math.max(0, targetFrames - frames);

  if (remainBlocks <= 0 || pct >= 99 || frames >= optimisticTarget) {
    etaEmaSec = 0;
    etaLabel = "< 1 s";
  } else {
    const candidates: number[] = [];

    // 1) Frame unici mancanti / rate recente (stima primaria per LT)
    if (frameRate > 0.2) {
      candidates.push(remainOptimistic / frameRate);
      candidates.push(remainConservative / frameRate);
    }

    // 2) Byte rimanenti / throughput recente dei frame unici
    const uniqueByteRate = frameRate > 0.2 ? frameRate * blockLen : winByteRate;
    if (uniqueByteRate > 256 && leftBytes > 0) {
      candidates.push(leftBytes / uniqueByteRate);
    }

    // 3) Solve rate solo se sta davvero avanzando nella finestra recente
    //    (in coda al peeling è utile; a inizio sessione gonfia l'ETA).
    if (winSolveRate > 0.5 && pctSolved > 0.35) {
      candidates.push(remainBlocks / winSolveRate);
    }

    // 4) Estrapolazione dal progresso frame (ignora solved "piatto")
    if (pctFrames > 0.08 && elapsed > 0.5) {
      candidates.push((elapsed / pctFrames) * (1 - Math.min(0.99, pctFrames)));
    }

    let rawEta = 0;
    if (candidates.length > 0) {
      // Mediana: meno sensibile a un candidato fuori scala.
      candidates.sort((x, y) => x - y);
      rawEta = candidates[Math.floor(candidates.length / 2)]!;
      // Bias ottimistico: se il migliore è molto più basso, avvicinati a quello.
      const best = candidates[0]!;
      if (best > 0 && rawEta > best * 1.8) rawEta = best * 1.25 + rawEta * 0.2;
    } else if (lastEtaLabel && etaEmaSec > 0) {
      rawEta = etaEmaSec;
    }

    // Tetto: non mostrare più di ~2× il tempo già impiegato per la parte restante.
    if (pctFrames > 0.12 && elapsed > 0.8) {
      const cap = (elapsed / pctFrames) * (1 - Math.min(0.99, pctFrames)) * 2.2;
      if (rawEta > cap) rawEta = cap;
    }
    // Vicino al traguardo frame → secondi, non minuti.
    if (pctFrames > 0.85) rawEta = Math.min(rawEta, 8);
    else if (pctFrames > 0.7) rawEta = Math.min(rawEta, 20);

    if (rawEta > 0) {
      etaLabel = formatEta(smoothEta(rawEta));
    } else {
      etaLabel = lastEtaLabel || "…";
    }
  }

  if (!paused) {
    lastRateLabel = rateLabel;
    lastEtaLabel = etaLabel;
  } else {
    rateLabel = lastRateLabel || rateLabel;
    etaLabel = lastEtaLabel || etaLabel;
  }

  updateProgressUi(pct, rateLabel, etaLabel, doneBytes, leftBytes);
}

function updateXferState(): void {
  const state = el("xfer-state");
  const progressEl = el("xfer-progress");
  if (!state) return;
  if (bgPaused && paused && running) state.textContent = t("receive.backgroundResume");
  else if (paused && running) state.textContent = t("xfer.paused");
  else if (decoder && running) state.textContent = t("xfer.receiving");
  else if (running) state.textContent = t("receive.searchingShort");
  else state.textContent = "";
  if (progressEl && running && !done) progressEl.hidden = false;
  progressEl?.classList.toggle("is-searching", !!(running && !decoder && !done));
  progressEl?.classList.toggle("is-receiving", !!(running && decoder && !done));
  syncStatsVisibility();
}

function isStreamLive(): boolean {
  return !!stream?.getVideoTracks().some((track) => track.readyState === "live");
}

function markCameraGranted(): void {
  try {
    localStorage.setItem(CAMERA_GRANTED_KEY, "1");
  } catch {
    /* ignore quota / private mode */
  }
}

function releaseCameraTracksOnly(): void {
  captureGen++;
  cameraPending = false;
  stopQrAutofocus();
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
  const video = el<HTMLVideoElement>("video");
  if (video) video.srcObject = null;
}

function videoTrack(): MediaStreamTrack | null {
  return stream?.getVideoTracks()[0] ?? null;
}

function readFocusCaps(track: MediaStreamTrack): QrTrackCapabilities {
  try {
    return (track.getCapabilities?.() ?? {}) as QrTrackCapabilities;
  } catch {
    return {};
  }
}

function setFocusHintVisible(visible: boolean): void {
  const hint = document.getElementById("focus-hint");
  if (!hint) return;
  hint.hidden = !visible;
  if (!visible) return;
  if (focusSupported === false) hint.textContent = t("receive.focusUnsupported");
  else hint.textContent = t("receive.tapToFocus");
}

function showFocusReticle(point: FocusPoint): void {
  const preview = document.getElementById("preview");
  if (!preview) return;
  let mark = preview.querySelector<HTMLElement>("[data-focus-reticle]");
  if (!mark) {
    mark = document.createElement("span");
    mark.dataset.focusReticle = "1";
    mark.className = "focus-reticle";
    preview.append(mark);
  }
  mark.style.left = `${point.x * 100}%`;
  mark.style.top = `${point.y * 100}%`;
  mark.classList.remove("is-flash");
  void mark.offsetWidth;
  mark.classList.add("is-flash");
}

async function applyQrFocus(
  point: FocusPoint,
  pref: FocusModePref = "auto",
  kind: "startup" | "tap" = "startup",
): Promise<boolean> {
  const track = videoTrack();
  if (!track) return false;
  if (focusBusy) {
    focusQueued = { point, pref, kind };
    return false;
  }
  focusBusy = true;
  lastFocusPoint = point;
  try {
    const caps = readFocusCaps(track);
    focusSupported = hasFocusControl(caps);
    setFocusHintVisible(true);
    const flags = getOptFlags();
    const result = await applyQrFocusConstraints(track, caps, point, pref, kind, flags.exposure);
    optTrace.noteExposure(describeExposure({
      intent: flags.exposure,
      caps,
      sent: result.exposureSent,
      accepted: result.exposureAccepted,
      settings: result.settings,
    }));
    if (flags.perf) {
      optTrace.mark("capture", wallNow(), 0, `focus:${result.applied ? "ok" : "no"}:${result.settings.focusMode ?? "-"}`);
    }
    return result.applied;
  } finally {
    focusBusy = false;
    const next = focusQueued;
    focusQueued = null;
    if (next && running && !paused && !done) {
      void applyQrFocus(next.point, next.pref, next.kind);
    }
  }
}

function stopQrAutofocus(): void {
  if (focusTimer !== null) {
    window.clearInterval(focusTimer);
    focusTimer = null;
  }
}

function startQrAutofocus(): void {
  stopQrAutofocus();
  lastFocusPoint = { x: 0.5, y: 0.5 };
  focusSupported = null;
  setFocusHintVisible(true);
  const kick = () => {
    if (running && !paused && !done) void applyQrFocus(lastFocusPoint, "continuous", "startup");
  };
  kick();
  // Some Android drivers ignore AF until the track is actually rendering.
  window.setTimeout(kick, 280);
  // Keep continuous AF alive for the whole receive; do not lock on first QR.
  focusTimer = window.setInterval(() => {
    if (!running || paused || done) return;
    void applyQrFocus(lastFocusPoint, "continuous", "startup");
  }, 4000);
}

function onPreviewPointer(ev: PointerEvent): void {
  if (!running || paused || done) return;
  const preview = document.getElementById("preview");
  const video = el<HTMLVideoElement>("video");
  if (!preview || !video) return;
  const rect = preview.getBoundingClientRect();
  const point = tapPointInVideoFrame(
    ev.clientX,
    ev.clientY,
    rect,
    video.videoWidth,
    video.videoHeight,
    "contain",
  );
  showFocusReticle(point);
  void applyQrFocus(point, "single-shot", "tap");
}

async function attachReceiveCamera(deviceId: string, gen: number): Promise<boolean> {
  const captureWidth = Number(el<HTMLSelectElement>("cfg-width").value);
  const captureFps = Number(el<HTMLSelectElement>("cfg-capfps").value);
  const fallback = { facingMode: { ideal: "environment" } };
  const constraints = {
    ...fallback,
    width: { ideal: captureWidth },
    height: { ideal: Math.round((captureWidth * 3) / 4) },
    frameRate: { ideal: captureFps },
    focusMode: { ideal: "continuous" },
  };
  const next = await openVideoInput(deviceId, constraints, fallback);
  if (!running || gen !== captureGen) {
    next.getTracks().forEach((track) => track.stop());
    return false;
  }
  stream = next;
  cameraChoice = deviceId;
  markCameraGranted();
  const video = el<HTMLVideoElement>("video");
  video.srcObject = next;
  void video.play().catch(() => undefined);
  next.getVideoTracks()[0]?.addEventListener("ended", () => {
    if (stream !== next) return;
    releaseCameraTracksOnly();
    paused = true;
    syncPauseButtons();
    updateXferState();
    void cameraPicker?.refresh();
  }, { once: true });
  roi.reset();
  colorRect = null;
  if (getOptFlags().perf) optTrace.negotiatedFps = next.getVideoTracks()[0]?.getSettings().frameRate ?? 0;
  void cameraPicker?.refresh();
  return true;
}

function showCameraError(error: unknown): void {
  const msg = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  showRecvError(/NotAllowedError|Permission denied|PermissionDismissed/i.test(msg)
    ? t("receive.deniedHelp") : t("receive.cameraError", { msg }), true);
}

async function chooseReceiveCamera(id: string): Promise<void> {
  if (cameraPending) return;
  if (!running || !isStreamLive()) {
    preferredCamera = id;
    return;
  }
  const previous = trackDeviceId(stream);
  const previousChoice = cameraChoice;
  releaseCameraTracksOnly();
  const gen = captureGen;
  cameraPending = true;
  try {
    if (!await attachReceiveCamera(id, gen)) return;
    preferredCamera = id;
    showRecvError(null);
  } catch (error) {
    if (gen !== captureGen) return;
    if (previous) {
      try {
        if (await attachReceiveCamera(previous, gen)) cameraChoice = previousChoice;
      } catch {
        // The previous device may have been disconnected as well.
      }
    }
    if (gen !== captureGen) return;
    showCameraError(error);
    if (!stream) paused = true;
  } finally {
    if (gen === captureGen) {
      cameraPending = false;
      syncPauseButtons();
      updateXferState();
      if (stream) {
        startQrAutofocus();
        scheduleFrame(gen);
      }
    }
  }
}

async function refreshPermHint(): Promise<void> {
  const hint = el("camera-perm-hint");
  if (!hint) return;
  if (running) {
    hint.hidden = true;
    return;
  }
  let show = false;
  try {
    const status = await navigator.permissions.query({ name: "camera" as PermissionName });
    show = status.state === "prompt";
    status.onchange = () => {
      void refreshPermHint();
    };
  } catch {
    show = localStorage.getItem(CAMERA_GRANTED_KEY) !== "1";
  }
  hint.hidden = !show;
  if (show) hint.textContent = t("receive.permHint");
}

function syncPauseButtons(): void {
  const pauseBtn = el<HTMLButtonElement>("pause");
  const resumeBtn = el<HTMLButtonElement>("resume");
  const show = running && !done;
  if (pauseBtn) pauseBtn.hidden = !show || paused;
  if (resumeBtn) resumeBtn.hidden = !show || !paused;
}

function setReceiveWaitVisible(visible: boolean): void {
  const wait = el("receive-wait");
  if (wait) wait.hidden = !visible;
}

function cleanupResources(): void {
  running = false;
  paused = false;
  bgPaused = false;
  syncPauseButtons();
  releaseCameraTracksOnly();
  for (const worker of workers) worker.terminate();
  workers.length = 0;
  busy.length = 0;
  if (statsTimer !== null) {
    window.clearInterval(statsTimer);
    statsTimer = null;
  }
  const cameraPanel = el("camera-panel");
  const cancelBtn = el<HTMLButtonElement>("cancel");
  if (cameraPanel) cameraPanel.hidden = true;
  if (cancelBtn) cancelBtn.hidden = true;
  removeOptHud(cameraPanel);
  rxProfile = null;
  colorProbePhase = 0;
  colorRect = null;
  colorCaptures = 0;
  colorSeen = 0;
  colorForceFull = false;
  void cameraPicker?.refresh();
  void refreshPermHint();
}

function syncOptWorkers(): void {
  if (!getOptFlags().perf) return;
  optTrace.setWorkers(busy.filter(Boolean).length, workers.length);
}

function clearTransferState(): void {
  decoder = null;
  activeHeader = null;
  startTs = 0;
  lastProgressTs = 0;
  captureTimes.length = 0;
  decodeTimes.length = 0;
  resetProgressSamples();
  updateProgressUi(0, "…", "…", 0, 0);
  syncStatsVisibility();
}

function abortTransfer(message: string, fallback = false): void {
  done = true;
  cleanupResources();
  clearTransferState();
  setText("stats", "");
  showRecvError(message, fallback);
  setReceiveWaitVisible(true);
  const startBtn = el<HTMLButtonElement>("start");
  const resetBtn = el<HTMLButtonElement>("reset");
  const settings = el<HTMLDetailsElement>("settings");
  if (startBtn) startBtn.hidden = false;
  if (resetBtn) resetBtn.hidden = false;
  if (settings) settings.hidden = true;
}

function resetUi(): void {
  cleanupResources();
  clearTransferState();
  done = false;
  paused = false;
  finishMeta = null;
  rejectedLargeSessions.clear();
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  }
  el("result")?.replaceChildren();
  const settings = el<HTMLDetailsElement>("settings");
  const startBtn = el<HTMLButtonElement>("start");
  const resetBtn = el<HTMLButtonElement>("reset");
  const cameraPanel = el("camera-panel");
  const progressEl = el("xfer-progress");
  if (settings) settings.hidden = true;
  if (startBtn) startBtn.hidden = false;
  if (resetBtn) resetBtn.hidden = true;
  if (cameraPanel) cameraPanel.hidden = true;
  if (progressEl) progressEl.hidden = true;
  setText("stats", "");
  showRecvError(null, false);
  setReceiveWaitVisible(true);
  updateXferState();
  syncPauseButtons();
}

async function start(): Promise<void> {
  if (running) return;
  const stats = el("stats");
  const startBtn = el<HTMLButtonElement>("start");
  const cancelBtn = el<HTMLButtonElement>("cancel");
  const resetBtn = el<HTMLButtonElement>("reset");
  const settings = el<HTMLDetailsElement>("settings");
  const cameraPanel = el("camera-panel");
  const video = el<HTMLVideoElement>("video");
  if (!startBtn || !cancelBtn || !settings || !cameraPanel || !video) return;

  if (!navigator.mediaDevices?.getUserMedia) {
    showRecvError(location.protocol === "file:" ? t("receive.fileCamera") : t("receive.secureError"), true);
    return;
  }

  try {
    const status = await navigator.permissions.query({ name: "camera" as PermissionName });
    if (status.state === "denied") {
      showRecvError(t("receive.deniedHelp"), true);
      return;
    }
  } catch {
    /* Permissions API non disponibile (es. iOS Safari): si procede con getUserMedia. */
  }

  clearTransferState();
  done = false;
  bgPaused = false;
  showRecvError(null, false);
  el("result")?.replaceChildren();
  rxProfile = null;
  colorProbePhase = 0;
  colorRect = null;
  colorMisses = 0;
  colorCaptures = 0;
  colorSeen = 0;
  colorForceFull = false;
  colorPhase = 0;
  const captureFps = Number(el<HTMLSelectElement>("cfg-capfps").value);
  const workerCount = Number(el<HTMLSelectElement>("cfg-workers").value);
  beginOptSession(captureFps);
  roi.reset();
  grabGen = 0;
  settings.hidden = true;
  startBtn.hidden = true;
  setReceiveWaitVisible(false);
  if (resetBtn) resetBtn.hidden = true;
  cancelBtn.hidden = false;
  cameraPanel.hidden = false;
  running = true;
  syncPauseButtons();
  void refreshPermHint();
  const startAttempt = ++captureGen;
  cameraPending = true;
  try {
    const camera = await availableVideoInput(preferredCamera);
    if (startAttempt !== captureGen || !await attachReceiveCamera(camera, startAttempt)) return;
  } catch (err) {
    if (startAttempt !== captureGen) return;
    cleanupResources();
    showCameraError(err);
    startBtn.hidden = false;
    settings.hidden = true;
    setReceiveWaitVisible(true);
    return;
  }
  cameraPending = false;
  if (getOptFlags().perf) {
    ensureOptHud(el("camera-panel"));
  }
  startQrAutofocus();
  if (stats) {
    stats.hidden = true;
    stats.textContent = "";
  }
  const progressEl = el("xfer-progress");
  if (progressEl) progressEl.hidden = false;
  resetProgressSamples();
  updateProgressUi(0, "…", "…", 0, 0);
  syncPauseButtons();
  updateXferState();

  for (let i = 0; i < workerCount; i++) {
    const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    const slot = i;
    w.onmessage = (e: MessageEvent) => {
      const { id, error, postedAt, doneAt, startedAt, quads, passes, skipped } = e.data as {
        id: number;
        error?: string;
        postedAt?: number;
        doneAt?: number;
        startedAt?: number;
        quads?: (Quad | null)[];
        passes?: { pass: string; ms: number }[];
        skipped?: number;
      };
      if (id === -1) return;
      const grab = slotGrab[slot];
      if (error) {
        if (grab) roi.fail(grab.gen);
        abortTransfer(`✗ ${t("receive.workerError", { msg: error })}`);
        return;
      }
      busy[slot] = false;
      syncOptWorkers();
      optTrace.noteWorkerTurn(postedAt, startedAt, doneAt);
      optTrace.notePasses(passes, skipped ?? 0);
      if (grab && !grab.color) {
        const t0 = wallNow();
        roi.push(grab.gen, quads, grab.ox, grab.oy);
        optTrace.mark("aggregate", t0, wallNow() - t0);
      }
      noteDecodedGeometry(quads, (e.data as { modules?: number[] }).modules);
      const symbols = symbolsFromWorker(e.data);
      optTrace.noteDecoded(symbols.length);
      if (grab?.color) {
        const jobMs = typeof startedAt === "number" && typeof doneAt === "number" ? doneAt - startedAt : null;
        optTrace.noteColorDecoded(symbols.length, jobMs);
      }
      for (const symbol of symbols) onDecoded(symbol, grab?.profile);
    };
    w.onerror = (event) => {
      const grab = slotGrab[slot];
      if (grab) roi.fail(grab.gen);
      abortTransfer(`✗ ${t("receive.workerError", { msg: event.message })}`);
    };
    workers.push(w);
    busy.push(false);
  }
  syncOptWorkers();

  scheduleFrame(captureGen);
  statsTimer = window.setInterval(updateStats, STATS_TICK_MS);
  void (navigator as Navigator & { wakeLock?: { request(t: "screen"): Promise<unknown> } })
    .wakeLock?.request("screen")
    .catch(() => undefined);
}

type VideoRVFC = HTMLVideoElement & {
  requestVideoFrameCallback?: (
    cb: (now: number, meta?: { presentedFrames?: number; mediaTime?: number }) => void,
  ) => number;
};

function scheduleFrame(gen: number): void {
  // Non interrompere il loop in pausa: altrimenti Riprendi non riparte in modo affidabile.
  if (done || gen !== captureGen || !running) return;
  const video = el<HTMLVideoElement>("video") as VideoRVFC;
  if (!video) return;
  const next = (_now?: number, meta?: { presentedFrames?: number; mediaTime?: number }) => {
    if (done || gen !== captureGen || !running) return;
    optTrace.noteVideoMeta(meta);
    if (!paused) {
      try {
        captureFrame();
      } catch {
        /* One bad frame must not stop the camera loop. */
      }
    }
    scheduleFrame(gen);
  };
  if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(next);
  else requestAnimationFrame(() => next());
}

function readRegion(video: CanvasImageSource, rect: Rect, full: boolean): ImageData {
  return timed("extract", () => readVideoRegion(grab, video, rect), full ? "full" : "crop");
}

function postGrab(slot: number, video: HTMLVideoElement, job: GrabJob, gen: number, expected: number): void {
  const img = readRegion(video, job.rect, job.full);
  const postedAt = wallNow();
  noteOpticsFrame(img.data, job.rect.w, job.rect.h, job.full ? job.boxes[0] : undefined);
  busy[slot] = true;
  slotGrab[slot] = { gen, ox: job.rect.x, oy: job.rect.y, profile: "mono" };
  const fps = optTrace.observedFps() || optTrace.negotiatedFps || optTrace.configuredFps || 30;
  const plan = workerPlanFields(fps, job.full ? expected : Math.max(1, job.boxes.length), jobLocalRects(job));
  workers[slot]!.postMessage(
    { id: gen, buf: img.data.buffer, w: job.rect.w, h: job.rect.h, postedAt, ...plan },
    [img.data.buffer],
  );
}

function postColorBatch(
  slot: number,
  images: Raster[],
  gen: number,
  profile: OpticalProfileId,
): void {
  const first = images[0];
  if (!first) return;
  const extras = images.slice(1).map((img) => ({ buf: img.data.buffer, w: img.width, h: img.height }));
  const transfers: Transferable[] = [first.data.buffer, ...extras.map((extra) => extra.buf)];
  busy[slot] = true;
  slotGrab[slot] = { gen, ox: 0, oy: 0, color: true, profile };
  workers[slot]!.postMessage(
    { id: gen, buf: first.data.buffer, w: first.width, h: first.height, extras, color: true, postedAt: wallNow() },
    transfers,
  );
}

function postColorImages(free: number[], images: Raster[], gen: number, profile: OpticalProfileId): void {
  if (!free.length || !images.length) return;
  if (images.length <= free.length) {
    for (let i = 0; i < images.length; i++) postColorBatch(free[i]!, [images[i]!], gen, profile);
    return;
  }
  const base = Math.floor(images.length / free.length);
  let extra = images.length % free.length;
  let cursor = 0;
  for (let i = 0; i < free.length; i++) {
    const count = base + (extra > 0 ? 1 : 0);
    if (extra > 0) extra--;
    const slice = images.slice(cursor, cursor + count);
    cursor += count;
    if (slice.length) postColorBatch(free[i]!, slice, gen, profile);
  }
}

function frameIsColored(video: HTMLVideoElement): boolean {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return false;
  const w = 48;
  const h = 48;
  if (colorProbe.width !== w || colorProbe.height !== h) {
    colorProbe.width = w;
    colorProbe.height = h;
  }
  const ctx = colorProbe.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(video, 0, 0, w, h);
  const sample = ctx.getImageData(0, 0, w, h);
  return colorPixelRatio(sample.data, w, h) >= 0.08;
}

function captureColorFrame(video: HTMLVideoElement, profile: OpticalProfileId): void {
  const vw0 = video.videoWidth;
  const vh0 = video.videoHeight;
  if (!vw0 || !vh0) return;
  const free: number[] = [];
  for (let i = 0; i < busy.length; i++) if (!busy[i]) free.push(i);
  if (free.length === 0) {
    optTrace.noteColorPoolSkip(busy.length, profile);
    return;
  }
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const search = colorSearchRect({ x: 0, y: 0, w: vw, h: vh }, colorRect, colorMisses, ++colorCaptures, colorForceFull);
  if (search.fullFrame) colorForceFull = false;
  const source = search.rect;
  const img = readVideoRegion(grab, video, source);
  const captured = captureColor(img, profile, free.length, "budget", colorPhase, busy.length);
  colorPhase = captured.plan.nextPhase;
  const gen = ++grabGen;
  if (captured.readable.length) postColorImages(free, captured.readable, gen, profile);
  if (!captured.found.length) {
    colorMisses++;
    if (colorMisses >= 2) colorRect = null;
    optTrace.noteCapture(gen);
    syncOptWorkers();
    return;
  }
  colorMisses = 0;
  const geo = noteLocatedGeometry(colorSeen, captured.geometry.length);
  colorSeen = geo.seen;
  if (geo.forceFull) colorForceFull = true;
  if (geo.updateCrop && captured.bounds) {
    colorRect = {
      x: source.x + captured.bounds.x,
      y: source.y + captured.bounds.y,
      w: captured.bounds.w,
      h: captured.bounds.h,
    };
  }
  let pixels = 0;
  for (const batch of captured.plan.batches) for (const item of batch) pixels += item.payload.width * item.payload.height;
  optTrace.noteGrab(captured.readable.length || captured.plan.batches.length, pixels, !colorRect);
  if (!captured.readable.length) {
    captured.plan.batches.forEach((batch, i) => postColorBatch(free[i]!, batch.map((item) => item.payload), gen, profile));
  }
  syncOptWorkers();
  optTrace.noteCapture(gen);
}

function captureFrame(): void {
  if (paused) return;
  const video = el<HTMLVideoElement>("video");
  if (!video) return;
  const profile = rxProfile ?? (frameIsColored(video) ? (colorProbePhase++ % 2 === 0 ? "color2" : "rgb3") : "mono");
  if (profile !== "mono") {
    captureColorFrame(video, profile);
    return;
  }
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return;
  captureTimes.push(performance.now());
  const free: number[] = [];
  for (let i = 0; i < busy.length; i++) if (!busy[i]) free.push(i);
  if (free.length === 0) return;
  const flags = getOptFlags();
  const jobs = roi.jobs(vw, vh, free.length, flags.roi).slice(0, free.length);
  const gen = ++grabGen;
  roi.begin(gen, jobs.length, jobs.every((j) => j.full), vw, vh);
  let pixels = 0;
  for (const job of jobs) pixels += job.rect.w * job.rect.h;
  optTrace.noteGrab(jobs.length, pixels, jobs.some((j) => j.full));
  for (let i = 0; i < jobs.length; i++) {
    postGrab(free[i]!, video, jobs[i]!, gen, roi.state.expected);
  }
  syncOptWorkers();
  optTrace.noteCapture(gen);
}

function onDecoded(bytes: Uint8Array, profileHint?: OpticalProfileId): void {
  decodeTimes.push(performance.now());
  const parsed = timed("parse", () => parseFrame(bytes));
  if (!parsed || done || !running) return;
  if (profileHint) {
    if (!rxProfile) rxProfile = profileHint;
    else if (profileHint !== rxProfile) return;
  }
  const { header, block } = parsed;

  if (activeHeader?.sessionId === header.sessionId && !headersCompatible(activeHeader, header)) {
    return;
  }

  if (!decoder || activeHeader?.sessionId !== header.sessionId) {
    const key = sessionKey(header);
    if (rejectedLargeSessions.has(key)) return;
    if (
      header.totalLen > SOFT_ORIGINAL_LIMIT &&
      !window.confirm(t("receive.largeConfirm", { size: (header.totalLen / 1024 / 1024).toFixed(1) }))
    ) {
      rejectedLargeSessions.add(key);
      setText("stats", t("receive.largeDeclined"));
      return;
    }
    decoder = new LTDecoder(header.k, header.blockLen, header.sessionId, header.totalLen);
    activeHeader = { ...header };
    startTs = performance.now();
    lastProgressTs = startTs;
    resetProgressSamples();
    const progressEl = el("xfer-progress");
    if (progressEl) progressEl.hidden = false;
    syncPauseButtons();
    syncStatsVisibility();
  }
  if (!decoder || !activeHeader) return;

  const before = decoder.framesNew;
  const solvedBefore = decoder.solvedCount;
  timed("fountain", () => {
    decoder!.addFrame(header.seq, block);
  });
  if (decoder.framesNew > before) {
    optTrace.noteUniqueSymbol(block.length);
  }
  if (decoder.solvedCount > solvedBefore) {
    optTrace.noteFountainGrowth((decoder.solvedCount - solvedBefore) * decoder.blockLen);
  }
  if (decoder.framesNew > before || decoder.solvedCount > solvedBefore) {
    lastProgressTs = performance.now();
  }
  refreshReceiveStats();

  if (decoder.isComplete) {
    const payload = decoder.assemble()!;
    const seconds = (performance.now() - startTs) / 1000;
    done = true;
    void finish(payload, seconds, activeHeader);
  }
}

async function finish(payload: Uint8Array, seconds: number, header: FrameHeader): Promise<void> {
  if (fnv1a(payload) !== header.payloadFnv) {
    showIntegrityError(t("receive.integrity.fnv"));
    return;
  }
  let unpacked: Awaited<ReturnType<typeof parseEnvelope>> = null;
  try {
    unpacked = await parseEnvelope(payload);
  } catch {
    unpacked = null;
  }
  if (!unpacked) {
    showIntegrityError(t("receive.integrity.envelope"));
    return;
  }
  optTrace.noteFileComplete(unpacked.file.length, seconds);
  cleanupResources();
  const cameraPanel = el("camera-panel");
  if (cameraPanel) cameraPanel.hidden = true;

  updateProgressUi(100, lastRateLabel || "…", "0 s", unpacked.file.length, 0);
  syncStatsVisibility();
  const kib = Math.round(unpacked.file.length / 1024);
  finishMeta = { kib, sec: seconds.toFixed(1) };
  setText("stats", "");
  const result = el("result");
  if (!result) return;
  const heading = document.createElement("div");
  heading.className = "done";
  heading.textContent = t("receive.done");
  const meta = document.createElement("p");
  meta.className = "result-meta";
  meta.textContent = t("receive.statsShort", finishMeta);
  const safeMime = PREVIEW_MIME_TYPES.has(unpacked.mime)
    ? unpacked.mime
    : "application/octet-stream";
  objectUrl = URL.createObjectURL(new Blob([unpacked.file as BlobPart], { type: safeMime }));
  const download = document.createElement("a");
  download.className = "download";
  download.href = objectUrl;
  download.download = unpacked.filename;
  download.textContent = t("receive.save", { name: unpacked.filename });
  result.append(heading, meta, download);
  download.click();
  if (PREVIEW_MIME_TYPES.has(unpacked.mime)) {
    const image = document.createElement("img");
    image.className = "received";
    image.src = objectUrl;
    image.alt = t("receive.previewAlt", { name: unpacked.filename });
    result.append(image);
  }
  renderOptHud(result);
  const resetBtn = el<HTMLButtonElement>("reset");
  if (resetBtn) resetBtn.hidden = false;
}

function showIntegrityError(message: string): void {
  done = true;
  cleanupResources();
  clearTransferState();
  setText("stats", "");
  showRecvError(t("receive.integrity.title", { msg: message }), true);
  const result = el("result");
  if (result) {
    const error = document.createElement("div");
    error.className = "error";
    error.textContent = t("receive.integrity.banner");
    result.replaceChildren(error);
  }
  const startBtn = el<HTMLButtonElement>("start");
  const resetBtn = el<HTMLButtonElement>("reset");
  const settings = el<HTMLDetailsElement>("settings");
  if (startBtn) startBtn.hidden = false;
  if (resetBtn) resetBtn.hidden = false;
  if (settings) settings.hidden = true;
  setReceiveWaitVisible(true);
}

function updateStats(): void {
  if (done || !running) return;
  const now = performance.now();
  while (captureTimes.length > 0 && captureTimes[0]! < now - 2000) captureTimes.shift();
  while (decodeTimes.length > 0 && decodeTimes[0]! < now - 2000) decodeTimes.shift();
  if (decoder && activeHeader && !paused && now - lastProgressTs > SESSION_STALL_TIMEOUT_MS) {
    abortTransfer(t("receive.timeout"), true);
    return;
  }
  if (decoder && activeHeader) refreshReceiveStats();
  else updateXferState();
  setText("stats", "");
  if (getOptFlags().perf) renderOptHud(el("camera-panel"));
}

function onVisibility(): void {
  if (document.hidden) {
    if (running && !done) {
      if (!workers.length) {
        resetUi();
        return;
      }
      // Non abortire: su mobile ogni ritorno forzava Reset → nuovo dialogo permesso.
      bgPaused = true;
      paused = true;
      releaseCameraTracksOnly();
      syncPauseButtons();
      updateXferState();
      refreshReceiveStats();
    }
    return;
  }
  if (bgPaused && running && !done) {
    syncPauseButtons();
    updateXferState();
  }
}

function onPageHide(ev: PageTransitionEvent): void {
  if (ev.persisted) {
    if (running && !done) {
      if (!workers.length) {
        resetUi();
        return;
      }
      bgPaused = true;
      paused = true;
      releaseCameraTracksOnly();
    }
    return;
  }
  cleanupResources();
}

function onPauseClick(): void {
  if (!running || done || paused) return;
  paused = true;
  bgPaused = false;
  syncPauseButtons();
  refreshReceiveStats();
  updateXferState();
}

async function onResumeClick(): Promise<void> {
  if (!running || done || !paused || cameraPending) return;
  let reopened = false;
  if (!isStreamLive()) {
    const gen = ++captureGen;
    cameraPending = true;
    try {
      const camera = await availableVideoInput(preferredCamera);
      if (gen !== captureGen || !await attachReceiveCamera(camera, gen)) return;
      reopened = true;
      if (decoder) {
        void applyQrFocus(lastFocusPoint, "continuous");
      } else {
        startQrAutofocus();
      }
    } catch (err) {
      if (gen === captureGen) showCameraError(err);
      return;
    } finally {
      if (gen === captureGen) cameraPending = false;
    }
  }
  bgPaused = false;
  paused = false;
  showRecvError(null, false);
  lastProgressTs = performance.now();
  resetProgressSamples();
  syncPauseButtons();
  refreshReceiveStats();
  updateXferState();
  // Il loop resta attivo durante la pausa; forza un tick subito per riprendere.
  if (reopened) scheduleFrame(captureGen);
  else if (!done && running) captureFrame();
}

function onStartClick(): void {
  void start();
}
function onCancelClick(): void {
  abortTransfer(t("receive.cancelled"), false);
}
function onResetClick(): void {
  resetUi();
}

let langWired = false;

export function mountReceive(): void {
  cameraPicker ??= bindCameraPicker(el<HTMLSelectElement>("receive-camera-select"), {
    current: () => stream ? cameraChoice : preferredCamera,
    active: () => trackDeviceId(stream),
    automatic: () => t("net.cameraDefault"),
    unnamed: (i) => `${t("net.camera")} ${i}`,
    choose: chooseReceiveCamera,
  });
  el<HTMLButtonElement>("start")?.addEventListener("click", onStartClick);
  el<HTMLButtonElement>("pause")?.addEventListener("click", onPauseClick);
  el<HTMLButtonElement>("resume")?.addEventListener("click", onResumeClick);
  el<HTMLButtonElement>("cancel")?.addEventListener("click", onCancelClick);
  el<HTMLButtonElement>("reset")?.addEventListener("click", onResetClick);
  document.getElementById("preview")?.addEventListener("pointerdown", onPreviewPointer);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("pagehide", onPageHide);
  if (!langWired) {
    langWired = true;
    onLangChange(() => {
      if (finishMeta) {
        const meta = document.querySelector(".result-meta");
        if (meta) meta.textContent = t("receive.statsShort", finishMeta);
      }
      updateXferState();
      void cameraPicker?.refresh();
      void refreshPermHint();
    });
  }
  resetUi();
  void refreshPermHint();
}

export function unmountReceive(): void {
  cameraPicker?.dispose();
  cameraPicker = null;
  el<HTMLButtonElement>("start")?.removeEventListener("click", onStartClick);
  el<HTMLButtonElement>("pause")?.removeEventListener("click", onPauseClick);
  el<HTMLButtonElement>("resume")?.removeEventListener("click", onResumeClick);
  el<HTMLButtonElement>("cancel")?.removeEventListener("click", onCancelClick);
  el<HTMLButtonElement>("reset")?.removeEventListener("click", onResetClick);
  document.getElementById("preview")?.removeEventListener("pointerdown", onPreviewPointer);
  document.removeEventListener("visibilitychange", onVisibility);
  window.removeEventListener("pagehide", onPageHide);
  cleanupResources();
  clearTransferState();
  endOptSession();
}
