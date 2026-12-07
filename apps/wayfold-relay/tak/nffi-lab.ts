import { admitRate } from "./policy.ts";
import { validateNffi, type NffiTrack, type NffiVerdict } from "./nffi.ts";

export interface NffiSnap {
  uid: string;
  callsign: string;
  lat: number;
  lon: number;
  alt?: number;
  time: string;
}

export interface NffiState {
  acceptedIn: number;
  acceptedOut: number;
  rejected: number;
  presented: number;
  bytes: number;
  lastUid: string;
  recent: number[];
  seen: string[];
  received: NffiSnap[];
}

export function createNffiState(): NffiState {
  return {
    acceptedIn: 0,
    acceptedOut: 0,
    rejected: 0,
    presented: 0,
    bytes: 0,
    lastUid: "",
    recent: [],
    seen: [],
    received: [],
  };
}

export const nffiLab = createNffiState();

export function noteNffiPresented(state: NffiState = nffiLab): void {
  state.presented += 1;
}

export function acceptNffiXml(xml: string, direction: "in" | "out", now = Date.now(), state: NffiState = nffiLab): NffiVerdict {
  const verdict = validateNffi(xml, now);
  if (!verdict.ok) {
    state.rejected += 1;
    return verdict;
  }
  const key = `${verdict.track.uid}|${verdict.track.time}`;
  if (state.seen.includes(key)) {
    state.rejected += 1;
    return { ok: false, reason: "duplicate" };
  }
  const recent = admitRate(state.recent, now);
  if (!recent) {
    state.rejected += 1;
    return { ok: false, reason: "rate" };
  }
  state.recent = recent;
  state.seen.push(key);
  if (state.seen.length > 500) state.seen.splice(0, state.seen.length - 500);
  state.bytes += new TextEncoder().encode(xml).length;
  state.lastUid = verdict.track.uid;
  if (direction === "in") {
    state.acceptedIn += 1;
    remember(state, verdict.track);
  } else {
    state.acceptedOut += 1;
  }
  return verdict;
}

function remember(state: NffiState, track: NffiTrack): void {
  state.received.unshift({
    uid: track.uid,
    callsign: track.callsign,
    lat: track.lat,
    lon: track.lon,
    alt: track.alt,
    time: track.time,
  });
  if (state.received.length > 8) state.received.length = 8;
}

/** Newest position of each track. `snaps` is newest first. */
export function latestNffi(snaps: readonly NffiSnap[]): NffiSnap[] {
  const seen = new Set<string>();
  const out: NffiSnap[] = [];
  for (const item of snaps) {
    if (seen.has(item.uid)) continue;
    seen.add(item.uid);
    out.push(item);
  }
  return out;
}
