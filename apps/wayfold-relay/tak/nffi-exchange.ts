const peers = new Set<string>();

/** A track learned from the other PC. It must not be sent back. */
export function notePeerTrack(uid: string): void {
  peers.add(uid);
  if (peers.size <= 500) return;
  const oldest = peers.values().next().value;
  if (oldest) peers.delete(oldest);
}

export function isPeerTrack(uid: string): boolean {
  return peers.has(uid);
}

/** The local nffi-sink turns this into a TCP push for the force tracker. */
export function publishToLocalNffi(xml: string): void {
  window.dispatchEvent(new CustomEvent("wf-lab-nffi", { detail: xml }));
}
