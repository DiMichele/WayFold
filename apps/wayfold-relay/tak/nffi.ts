/** One NFFI 1.4 track. A message may carry several; the sink splits them first. */

export const MAX_NFFI_BYTES = 4096;
const SKEW_MS = 5 * 60 * 1000;
const XML_DECL = /^<\?xml version="1\.0"( encoding="[Uu][Tt][Ff]-8")?( standalone="yes")?\?>$/;
const SYSTEM_RE = /^[A-Za-z0-9-]{1,30}$/;
const TRANSPONDER_RE = /^[-A-Za-z0-9.,:*]{1,60}$/;
const COUNTRY_RE = /^[A-Z]{3}$/;
const SYMBOL_RE = /^[-A-Z0-9]{15}$/;
const NAME_RE = /^[-A-Za-z0-9.,:* ]{1,21}$/;
const ATTR_RE = /^(xmlns(?::[_A-Za-z][_A-Za-z0-9]*)?|accuracy|secPolicyName|secClassification|secCategory)$/;

export interface NffiTrack {
  uid: string;
  callsign: string;
  /** UTC timestamp as fourteen digits, YYYYMMDDhhmmss. */
  time: string;
  lat: number;
  lon: number;
  alt?: number;
}

export type NffiVerdict = { ok: true; track: NffiTrack } | { ok: false; reason: string };

const textDecoder = new TextDecoder("utf-8", { fatal: true });

export function validateNffiBytes(bytes: Uint8Array, now = Date.now()): NffiVerdict {
  if (bytes.length === 0) return { ok: false, reason: "empty" };
  if (bytes[0] === 0xbf) return { ok: false, reason: "protobuf" };
  if (bytes.length > MAX_NFFI_BYTES) return { ok: false, reason: "size" };
  let xml: string;
  try {
    xml = textDecoder.decode(bytes);
  } catch {
    return { ok: false, reason: "encoding" };
  }
  return validateNffi(xml, now);
}

export function validateNffi(xml: string, now = Date.now()): NffiVerdict {
  if (xml.length === 0) return { ok: false, reason: "empty" };
  const encoded = new TextEncoder().encode(xml);
  if (encoded.length > MAX_NFFI_BYTES) return { ok: false, reason: "size" };
  if (encoded[0] === 0xbf) return { ok: false, reason: "protobuf" };
  if (/<!|<!\[|&/.test(xml)) return { ok: false, reason: "entity" };
  let body = xml.trim();
  if (body.startsWith("<?xml")) {
    const end = body.indexOf("?>");
    if (end < 0) return { ok: false, reason: "xml" };
    if (!XML_DECL.test(body.slice(0, end + 2))) return { ok: false, reason: "xml" };
    body = body.slice(end + 2).trim();
  }
  if (body.includes("<?")) return { ok: false, reason: "xml" };
  return parseMessage(body, now);
}

/** Pulls complete NFFIMessage documents out of a TCP stream. Bytes before the next `<` are discarded. */
export function takeNffiDocuments(buffer: string): { docs: string[]; rest: string } {
  const docs: string[] = [];
  let cursor = 0;
  while (cursor < buffer.length) {
    const start = buffer.indexOf("<", cursor);
    if (start < 0) return { docs, rest: "" };
    if (buffer.startsWith("<?", start)) {
      const end = buffer.indexOf("?>", start);
      if (end < 0) return { docs, rest: buffer.slice(start) };
      cursor = end + 2;
      continue;
    }
    if (buffer.indexOf(">", start) < 0) return { docs, rest: buffer.slice(start) };
    const opened = nextTag(buffer, start);
    if (!opened) {
      cursor = buffer.indexOf(">", start) + 1;
      continue;
    }
    if (localName(opened.tag.name) !== "NFFIMessage" || opened.tag.close) {
      cursor = opened.next;
      continue;
    }
    if (opened.tag.empty) {
      docs.push(buffer.slice(start, opened.next));
      cursor = opened.next;
      continue;
    }
    const closeAt = endOfElement(buffer, opened);
    if (closeAt === null) return { docs, rest: buffer.slice(start) };
    docs.push(buffer.slice(start, closeAt));
    cursor = closeAt;
  }
  return { docs, rest: "" };
}

function messageStart(body: string): number {
  let cursor = 0;
  while (cursor < body.length) {
    const start = body.indexOf("<", cursor);
    if (start < 0) return -1;
    if (body.startsWith("<?", start)) {
      const end = body.indexOf("?>", start);
      if (end < 0) return -1;
      cursor = end + 2;
      continue;
    }
    return start;
  }
  return -1;
}

/** One optical item is one track. A single-track message is returned unchanged. */
export function splitNffiTracks(xml: string): string[] {
  const body = xml.trim();
  const rootAt = messageStart(body);
  const root = rootAt < 0 ? null : nextTag(body, rootAt);
  if (!root || localName(root.tag.name) !== "NFFIMessage" || root.tag.close || root.tag.empty) return [];
  const tracks: string[] = [];
  let cursor = root.next;
  while (cursor < body.length) {
    const start = body.indexOf("<", cursor);
    if (start < 0) break;
    const tag = nextTag(body, start);
    if (!tag) return [];
    if (tag.tag.close && localName(tag.tag.name) === "NFFIMessage") break;
    const end = tag.tag.close || tag.tag.empty ? tag.next : endOfElement(body, tag);
    if (end === null) return [];
    if (!tag.tag.close && localName(tag.tag.name) === "track") tracks.push(body.slice(start, end));
    cursor = end;
  }
  if (tracks.length === 1) return [body];
  if (tracks.length === 0) return [];
  const open = body.slice(rootAt, root.next);
  const close = `</${root.tag.name}>`;
  return tracks.map((track) => `${open}${track}${close}`);
}

interface Tag {
  name: string;
  attrs: Record<string, string>;
  empty: boolean;
  close: boolean;
}

function localName(name: string): string {
  const cut = name.lastIndexOf(":");
  return cut < 0 ? name : name.slice(cut + 1);
}

function parseTag(source: string): Tag | null {
  if (!source.startsWith("<") || !source.endsWith(">")) return null;
  const close = source.startsWith("</");
  const empty = source.endsWith("/>");
  const inner = source.slice(close ? 2 : 1, empty ? -2 : -1).trim();
  const nameMatch = /^((?:[_A-Za-z][_A-Za-z0-9]*:)?[_A-Za-z][_A-Za-z0-9]*)([\s\S]*)$/.exec(inner);
  if (!nameMatch) return null;
  const name = nameMatch[1]!;
  const rest = nameMatch[2] ?? "";
  if (close && rest.trim() !== "") return null;
  const attrs: Record<string, string> = {};
  if (!close) {
    const re = /((?:[_A-Za-z][_A-Za-z0-9]*:)?[_A-Za-z][_A-Za-z0-9]*)="([^"]*)"/g;
    let last = 0;
    for (const match of rest.matchAll(re)) {
      const index = match.index ?? 0;
      if (rest.slice(last, index).trim() !== "") return null;
      const key = match[1]!;
      if (key in attrs || !ATTR_RE.test(key) || /[&<>]/.test(match[2]!)) return null;
      attrs[key] = match[2]!;
      last = index + match[0].length;
    }
    if (rest.slice(last).trim() !== "") return null;
  }
  return { name, attrs, empty, close };
}

function nextTag(body: string, from: number): { tag: Tag; text: string; next: number } | null {
  const start = body.indexOf("<", from);
  if (start < 0) return null;
  const end = body.indexOf(">", start);
  if (end < 0) return null;
  const tag = parseTag(body.slice(start, end + 1));
  if (!tag) return null;
  return { tag, text: body.slice(from, start), next: end + 1 };
}

function endOfElement(body: string, open: { tag: Tag; next: number }): number | null {
  if (open.tag.empty) return open.next;
  let depth = 1;
  let cursor = open.next;
  while (depth > 0) {
    const next = nextTag(body, cursor);
    if (!next) return null;
    if (next.text.includes("<")) return null;
    if (!next.tag.close && !next.tag.empty) depth += 1;
    if (next.tag.close) depth -= 1;
    cursor = next.next;
  }
  return cursor;
}

function skipElement(body: string, open: { tag: Tag; next: number }): number | null {
  return endOfElement(body, open);
}

function num(value: string, min: number, max: number, exclusiveMin = false): number | null {
  const text = value.trim();
  if (!/^-?\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text);
  if (!Number.isFinite(n) || n > max || (exclusiveMin ? n <= min : n < min)) return null;
  return n;
}

function parseStamp(value: string): number | null {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const parts = match.slice(1).map(Number);
  const [year, month, day, hour, minute, second] = parts as [number, number, number, number, number, number];
  const ms = Date.UTC(year, month - 1, day, hour, minute, second);
  const back = new Date(ms);
  if (
    back.getUTCFullYear() !== year ||
    back.getUTCMonth() !== month - 1 ||
    back.getUTCDate() !== day ||
    back.getUTCHours() !== hour ||
    back.getUTCMinutes() !== minute ||
    back.getUTCSeconds() !== second
  ) {
    return null;
  }
  return ms;
}

function leaf(body: string, from: number, name: string): { text: string; next: number } | null {
  const open = nextTag(body, from);
  if (!open || open.text.trim() !== "" || open.tag.close || open.tag.empty || localName(open.tag.name) !== name) return null;
  const close = nextTag(body, open.next);
  if (!close || !close.tag.close || localName(close.tag.name) !== name) return null;
  if (close.text.includes("<")) return null;
  return { text: close.text.trim(), next: close.next };
}

function parseMessage(body: string, now: number): NffiVerdict {
  const root = nextTag(body, 0);
  if (!root || root.text.trim() !== "" || root.tag.close || root.tag.empty || localName(root.tag.name) !== "NFFIMessage") {
    return { ok: false, reason: "message" };
  }
  const track = nextTag(body, root.next);
  if (!track || track.text.trim() !== "" || track.tag.close || track.tag.empty || localName(track.tag.name) !== "track") {
    return { ok: false, reason: "track" };
  }
  if (Object.keys(track.tag.attrs).length !== 0) return { ok: false, reason: "track" };
  const position = readPosition(body, track.next, now);
  if (!position.ok) return position.verdict;
  let cursor = position.next;
  let callsign = position.track.callsign;
  for (;;) {
    const child = nextTag(body, cursor);
    if (!child) return { ok: false, reason: "track" };
    if (child.text.trim() !== "") return { ok: false, reason: "track" };
    if (child.tag.close && localName(child.tag.name) === "track") {
      cursor = child.next;
      break;
    }
    if (child.tag.close) return { ok: false, reason: "track" };
    if (localName(child.tag.name) === "identificationData") {
      const named = readName(body, child);
      if (!named) return { ok: false, reason: "name" };
      callsign = named.callsign;
      cursor = named.next;
      continue;
    }
    const skipped = skipElement(body, child);
    if (skipped === null) return { ok: false, reason: "track" };
    cursor = skipped;
  }
  const end = nextTag(body, cursor);
  if (!end || end.text.trim() !== "" || !end.tag.close || localName(end.tag.name) !== "NFFIMessage") {
    return { ok: false, reason: "message" };
  }
  if (body.slice(end.next).trim() !== "") return { ok: false, reason: "message" };
  return { ok: true, track: { ...position.track, callsign } };
}

function readPosition(
  body: string,
  from: number,
  now: number,
): { ok: true; track: NffiTrack; next: number } | { ok: false; verdict: NffiVerdict } {
  const open = nextTag(body, from);
  if (!open || open.text.trim() !== "" || open.tag.close || open.tag.empty || localName(open.tag.name) !== "positionalData") {
    return { ok: false, verdict: { ok: false, reason: "position" } };
  }
  const source = readSource(body, open.next);
  if (!source) return { ok: false, verdict: { ok: false, reason: "source" } };
  const stamp = leaf(body, source.next, "dateTime");
  const time = stamp ? parseStamp(stamp.text) : null;
  if (!stamp || time === null || Math.abs(time - now) > SKEW_MS) return { ok: false, verdict: { ok: false, reason: "time" } };
  const coords = readCoords(body, stamp.next);
  if (!coords) return { ok: false, verdict: { ok: false, reason: "point" } };
  let cursor = coords.next;
  for (;;) {
    const child = nextTag(body, cursor);
    if (!child || child.text.trim() !== "") return { ok: false, verdict: { ok: false, reason: "position" } };
    if (child.tag.close && localName(child.tag.name) === "positionalData") {
      cursor = child.next;
      break;
    }
    if (child.tag.close) return { ok: false, verdict: { ok: false, reason: "position" } };
    const skipped = skipElement(body, child);
    if (skipped === null) return { ok: false, verdict: { ok: false, reason: "position" } };
    cursor = skipped;
  }
  return {
    ok: true,
    next: cursor,
    track: {
      uid: `${source.system}/${source.transponder}`,
      callsign: source.transponder,
      time: stamp.text,
      lat: coords.lat,
      lon: coords.lon,
      ...(coords.alt === undefined ? {} : { alt: coords.alt }),
    },
  };
}

function readSource(body: string, from: number): { system: string; transponder: string; next: number } | null {
  const open = nextTag(body, from);
  if (!open || open.text.trim() !== "" || open.tag.close || open.tag.empty || localName(open.tag.name) !== "trackSource") return null;
  const systemOpen = nextTag(body, open.next);
  if (!systemOpen || systemOpen.text.trim() !== "" || localName(systemOpen.tag.name) !== "sourceSystem" || systemOpen.tag.close || systemOpen.tag.empty) {
    return null;
  }
  let cursor = systemOpen.next;
  const country = leaf(body, cursor, "country");
  if (country) {
    if (!COUNTRY_RE.test(country.text)) return null;
    cursor = country.next;
  }
  const system = leaf(body, cursor, "system");
  if (!system || !SYSTEM_RE.test(system.text)) return null;
  cursor = system.next;
  const subsystem = leaf(body, cursor, "subsystem");
  if (subsystem) {
    if (!SYSTEM_RE.test(subsystem.text)) return null;
    cursor = subsystem.next;
  }
  const systemClose = nextTag(body, cursor);
  if (!systemClose || systemClose.text.trim() !== "" || !systemClose.tag.close || localName(systemClose.tag.name) !== "sourceSystem") return null;
  const transponder = leaf(body, systemClose.next, "transponderId");
  if (!transponder || !TRANSPONDER_RE.test(transponder.text)) return null;
  const close = nextTag(body, transponder.next);
  if (!close || close.text.trim() !== "" || !close.tag.close || localName(close.tag.name) !== "trackSource") return null;
  return { system: system.text, transponder: transponder.text, next: close.next };
}

function readCoords(body: string, from: number): { lat: number; lon: number; alt?: number; next: number } | null {
  const open = nextTag(body, from);
  if (!open || open.text.trim() !== "" || open.tag.close || open.tag.empty || localName(open.tag.name) !== "coordinates") return null;
  const lat = leaf(body, open.next, "latitude");
  const lon = lat ? leaf(body, lat.next, "longitude") : null;
  if (!lat || !lon) return null;
  const latN = num(lat.text, -90, 90);
  const lonN = num(lon.text, -180, 180, true);
  if (latN === null || lonN === null) return null;
  const alt = leaf(body, lon.next, "altitude");
  let altN: number | undefined;
  if (alt) {
    const parsed = num(alt.text, -1e7, 1e7);
    if (parsed === null) return null;
    altN = parsed;
  }
  const close = nextTag(body, alt ? alt.next : lon.next);
  if (!close || close.text.trim() !== "" || !close.tag.close || localName(close.tag.name) !== "coordinates") return null;
  return { lat: latN, lon: lonN, ...(altN === undefined ? {} : { alt: altN }), next: close.next };
}

function readName(body: string, open: { tag: Tag; next: number }): { callsign: string; next: number } | null {
  if (open.tag.empty) return null;
  const symbol = leaf(body, open.next, "unitSymbol");
  if (!symbol || !SYMBOL_RE.test(symbol.text)) return null;
  const named = leaf(body, symbol.next, "unitShortName");
  if (named && !NAME_RE.test(named.text)) return null;
  const close = nextTag(body, named ? named.next : symbol.next);
  if (!close || close.text.trim() !== "" || !close.tag.close || localName(close.tag.name) !== "identificationData") return null;
  return { callsign: named?.text || symbol.text, next: close.next };
}
