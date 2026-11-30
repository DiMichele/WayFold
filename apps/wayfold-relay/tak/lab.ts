import { DEFAULT_ALLOW, normalizeAllow, parseAllowList } from "./allowlist.ts";
import type { LabEvent } from "./event.ts";
import { admitRate } from "./policy.ts";
import { validateCot, type CotVerdict } from "./validate.ts";

export interface AuditRow {
  at: number;
  direction: "in" | "out";
  ok: boolean;
  reason: string;
  uid: string;
}

export interface MarkerSnap {
  uid: string;
  callsign: string;
  type: string;
  lat: number;
  lon: number;
  hae?: number;
  ce?: number;
  le?: number;
  time: string;
}

export interface LabState {
  allow: string[];
  gateway: boolean;
  /** XML handed to the queue, before validation. */
  generated: number;
  /** Outbound events that passed validation. Not yet on the screen. */
  validated: number;
  /** Files sitting in the diode queue. Not the same as a QR on air. */
  queued: number;
  /** CoT files whose QR has actually been painted. */
  presented: number;
  /** Inbound events rebuilt from a received envelope. */
  reconstructed: number;
  acceptedIn: number;
  acceptedOut: number;
  rejected: number;
  bytes: number;
  /** Last measured receive rate. The transmitter never fills this. */
  speedBps: number | null;
  reasons: Record<string, number>;
  received: MarkerSnap[];
  recent: number[];
  seen: string[];
  audit: AuditRow[];
  lastUid: string;
}

const AUDIT_LIMIT = 40;

export function createLabState(): LabState {
  return {
    allow: [...DEFAULT_ALLOW],
    gateway: false,
    generated: 0,
    validated: 0,
    queued: 0,
    presented: 0,
    reconstructed: 0,
    acceptedIn: 0,
    acceptedOut: 0,
    rejected: 0,
    bytes: 0,
    speedBps: null,
    reasons: {},
    received: [],
    recent: [],
    seen: [],
    audit: [],
    lastUid: "",
  };
}

export const lab = createLabState();

/** The laboratory list stays the three default types. Typed extras are ignored. */
export function setAllowText(text: string): string[] {
  const parsed = parseAllowList(text).filter((type) => (DEFAULT_ALLOW as readonly string[]).includes(type));
  lab.allow = parsed.length === DEFAULT_ALLOW.length ? parsed : [...DEFAULT_ALLOW];
  return lab.allow;
}

export function noteGenerated(state: LabState = lab): void {
  state.generated += 1;
}

export function noteQueued(state: LabState = lab): void {
  state.queued += 1;
}

export function noteCotPresented(_bytes: number, state: LabState = lab): void {
  state.presented += 1;
}

/** Records a rate observed while rebuilding an event. Not an acknowledgement to the sender. */
export function noteCotMeasured(bytes: number, seconds: number, state: LabState = lab): void {
  if (bytes <= 0 || seconds <= 0) return;
  state.speedBps = bytes / seconds;
}

export function setAllow(types: readonly string[]): void {
  lab.allow = normalizeAllow(types);
}

export function setGateway(active: boolean): void {
  lab.gateway = active;
}

export function isCotGatewayActive(): boolean {
  return lab.gateway;
}

export function acceptLabXml(
  xml: string,
  direction: "in" | "out",
  now = Date.now(),
  state: LabState = lab,
): CotVerdict {
  const verdict = validateCot(xml, { now, allow: state.allow });
  if (!verdict.ok) return reject(state, direction, verdict.reason, now, "");
  const key = `${verdict.event.uid}|${verdict.event.time}`;
  if (state.seen.includes(key)) return reject(state, direction, "duplicate", now, verdict.event.uid);
  const recent = admitRate(state.recent, now);
  if (!recent) return reject(state, direction, "rate", now, verdict.event.uid);
  state.recent = recent;
  state.seen.push(key);
  state.bytes += new TextEncoder().encode(xml).length;
  state.lastUid = verdict.event.uid;
  if (direction === "in") {
    state.acceptedIn += 1;
    state.reconstructed += 1;
    remember(state, verdict.event);
  } else {
    state.acceptedOut += 1;
    state.validated += 1;
  }
  pushAudit(state, { at: now, direction, ok: true, reason: "accepted", uid: verdict.event.uid });
  return verdict;
}

function remember(state: LabState, event: LabEvent): void {
  state.received.unshift({
    uid: event.uid,
    callsign: event.callsign,
    type: event.type,
    lat: event.lat,
    lon: event.lon,
    hae: event.hae,
    ce: event.ce,
    le: event.le,
    time: event.time,
  });
  if (state.received.length > 8) state.received.length = 8;
}

/** Newest position of each uid. `snaps` is newest first. */
export function latestByUid(snaps: readonly MarkerSnap[]): MarkerSnap[] {
  const seen = new Set<string>();
  const out: MarkerSnap[] = [];
  for (const item of snaps) {
    if (seen.has(item.uid)) continue;
    seen.add(item.uid);
    out.push(item);
  }
  return out;
}

function reject(state: LabState, direction: "in" | "out", reason: string, now: number, uid = ""): CotVerdict {
  state.rejected += 1;
  state.reasons[reason] = (state.reasons[reason] ?? 0) + 1;
  pushAudit(state, { at: now, direction, ok: false, reason, uid });
  return { ok: false, reason };
}

function pushAudit(state: LabState, row: AuditRow): void {
  state.audit.push(row);
  if (state.audit.length > AUDIT_LIMIT) state.audit.splice(0, state.audit.length - AUDIT_LIMIT);
}

export function exportAudit(state: LabState = lab): string {
  return JSON.stringify(
    {
      gateway: state.gateway,
      allow: state.allow,
      generated: state.generated,
      validated: state.validated,
      queued: state.queued,
      presented: state.presented,
      reconstructed: state.reconstructed,
      acceptedIn: state.acceptedIn,
      acceptedOut: state.acceptedOut,
      rejected: state.rejected,
      bytes: state.bytes,
      speedBps: state.speedBps,
      reasons: state.reasons,
      received: state.received,
      audit: state.audit,
    },
    null,
    2,
  );
}
