/** Drops events once the laboratory rate is already full for this one-second window. */

export const MAX_EVENTS_PER_SECOND = 8;

export function admitRate(recent: number[], now: number, limit = MAX_EVENTS_PER_SECOND): number[] | null {
  const fresh = recent.filter((at) => now - at < 1000 && now >= at);
  if (fresh.length >= limit) return null;
  fresh.push(now);
  return fresh;
}
