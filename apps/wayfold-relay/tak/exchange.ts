const peers = new Set<string>();

/** A marker learned from the other PC. It must not be sent back. */
export function notePeerMarker(uid: string): void {
  peers.add(uid);
  if (peers.size <= 500) return;
  const oldest = peers.values().next().value;
  if (oldest) peers.delete(oldest);
}

export function isPeerMarker(uid: string): boolean {
  return peers.has(uid);
}

/** The local cot-sink turns this into a UDP packet for WinTAK. */
export function publishToLocalTak(xml: string): void {
  window.dispatchEvent(new CustomEvent("wf-lab-cot", { detail: xml }));
}
