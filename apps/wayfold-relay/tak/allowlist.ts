/** Exact CoT `type` values for the civilian laboratory. No prefixes. */

export const DEFAULT_ALLOW = ["b-m-p", "a-f-G", "a-n-G"] as const;

const TYPE_TOKEN = /^[a-zA-Z0-9-]{1,32}$/;
const MAX_TYPES = 16;

export function isHostileType(type: string): boolean {
  return type === "a-h" || type.startsWith("a-h-");
}

/** Keeps only exact, non-hostile tokens. An empty result falls back to the laboratory default. */
export function normalizeAllow(raw: readonly string[]): string[] {
  const out: string[] = [];
  for (const item of raw) {
    const type = item.trim();
    if (!TYPE_TOKEN.test(type) || isHostileType(type) || out.includes(type)) continue;
    out.push(type);
    if (out.length >= MAX_TYPES) break;
  }
  return out.length > 0 ? out : [...DEFAULT_ALLOW];
}

export function parseAllowList(text: string): string[] {
  return normalizeAllow(text.split(/[,;\s]+/));
}
