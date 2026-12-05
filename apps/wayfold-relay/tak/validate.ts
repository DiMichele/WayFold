import type { LabEvent } from "./event.ts";

export const MAX_COT_BYTES = 4096;
const UID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
const TYPE_RE = /^[A-Za-z0-9-]{1,64}$/;
const HOW_RE = /^[hm](-[A-Za-z0-9]+)*$/;
const CALLSIGN_RE = /^[\x20-\x7e]{1,64}$/;
const TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const REMARK_RE = /^[\x20-\x7e]{0,200}$/;
const XML_DECL = /^<\?xml version="1\.0"( encoding="[Uu][Tt][Ff]-8")?( standalone="yes")?\?>$/;

export interface ValidateOptions {
  now: number;
  allow: readonly string[];
  skewMs?: number;
  staleWindowMs?: number;
}

export type CotVerdict =
  | { ok: true; event: LabEvent }
  | { ok: false; reason: string };

const textDecoder = new TextDecoder("utf-8", { fatal: true });

export function validateCotBytes(bytes: Uint8Array, options: ValidateOptions): CotVerdict {
  if (bytes.length === 0) return { ok: false, reason: "empty" };
  if (bytes[0] === 0xbf) return { ok: false, reason: "protobuf" };
  if (bytes.length > MAX_COT_BYTES) return { ok: false, reason: "size" };
  let xml: string;
  try {
    xml = textDecoder.decode(bytes);
  } catch {
    return { ok: false, reason: "encoding" };
  }
  return validateCot(xml, options);
}

export function validateCot(xml: string, options: ValidateOptions): CotVerdict {
  if (xml.length === 0) return { ok: false, reason: "empty" };
  if (xml.charCodeAt(0) === 0xbf || xml.startsWith("\u00bf")) return { ok: false, reason: "protobuf" };
  const encoded = new TextEncoder().encode(xml);
  if (encoded.length > MAX_COT_BYTES) return { ok: false, reason: "size" };
  if (encoded[0] === 0xbf) return { ok: false, reason: "protobuf" };
  if (/<!|<!\[|&/.test(xml)) return { ok: false, reason: "entity" };
  let body = xml.trim();
  if (body.startsWith("<?xml")) {
    const end = body.indexOf("?>");
    if (end < 0) return { ok: false, reason: "xml" };
    const decl = body.slice(0, end + 2);
    if (!XML_DECL.test(decl)) return { ok: false, reason: "xml" };
    body = body.slice(end + 2).trim();
  }
  if (body.includes("<?")) return { ok: false, reason: "xml" };
  return parseEvent(body, options);
}

interface Tag {
  name: string;
  attrs: Record<string, string>;
  empty: boolean;
  close: boolean;
}

function parseTag(source: string): Tag | null {
  if (!source.startsWith("<") || !source.endsWith(">")) return null;
  const close = source.startsWith("</");
  const empty = source.endsWith("/>");
  const inner = source.slice(close ? 2 : 1, empty ? -2 : -1).trim();
  const nameMatch = /^([_A-Za-z][_A-Za-z0-9]*)([\s\S]*)$/.exec(inner);
  if (!nameMatch) return null;
  const name = nameMatch[1]!;
  const rest = nameMatch[2] ?? "";
  if (close && rest.trim() !== "") return null;
  const attrs: Record<string, string> = {};
  if (!close) {
    const re = /([_A-Za-z][_A-Za-z0-9]*)="([^"]*)"/g;
    let last = 0;
    for (const match of rest.matchAll(re)) {
      const index = match.index ?? 0;
      if (rest.slice(last, index).trim() !== "") return null;
      const key = match[1]!;
      if (key in attrs || /[&<>]/.test(match[2]!)) return null;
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

function sameKeys(attrs: Record<string, string>, keys: readonly string[]): boolean {
  const got = Object.keys(attrs).sort();
  const want = [...keys].sort();
  return got.length === want.length && got.every((key, i) => key === want[i]);
}

function num(value: string | undefined, min: number, max: number): number | null {
  if (value === undefined || !/^-?\d+(\.\d+)?$/.test(value)) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

function parseEvent(body: string, options: ValidateOptions): CotVerdict {
  const event = nextTag(body, 0);
  if (!event || event.text.trim() !== "" || event.tag.close || event.tag.empty || event.tag.name !== "event") {
    return { ok: false, reason: "event" };
  }
  const attrs = event.tag.attrs;
  for (const key of ["version", "uid", "type", "time", "start", "stale", "how"]) {
    if (!attrs[key]) return { ok: false, reason: "event" };
  }
  if (attrs.version !== "2.0") return { ok: false, reason: "version" };
  if (!UID_RE.test(attrs.uid ?? "")) return { ok: false, reason: "uid" };
  if (!TYPE_RE.test(attrs.type ?? "") || attrs.type!.startsWith("t-")) return { ok: false, reason: "type" };
  if (!HOW_RE.test(attrs.how ?? "")) return { ok: false, reason: "how" };
  for (const key of ["time", "start", "stale"] as const) {
    if (!attrs[key] || !TIME_RE.test(attrs[key])) return { ok: false, reason: "time" };
  }
  const skew = options.skewMs ?? 5 * 60 * 1000;
  const windowMs = options.staleWindowMs ?? 24 * 60 * 60 * 1000;
  const time = Date.parse(attrs.time!);
  const start = Date.parse(attrs.start!);
  const stale = Date.parse(attrs.stale!);
  if (!Number.isFinite(time) || Math.abs(time - options.now) > skew) return { ok: false, reason: "time" };
  if (!Number.isFinite(start) || Math.abs(start - time) > windowMs) return { ok: false, reason: "time" };
  if (!Number.isFinite(stale) || stale <= options.now || stale < time || stale - time > windowMs) {
    return { ok: false, reason: "stale" };
  }

  const point = nextTag(body, event.next);
  if (!point || point.text.trim() !== "" || point.tag.name !== "point" || point.tag.close) {
    return { ok: false, reason: "point" };
  }
  const lat = num(point.tag.attrs.lat, -90, 90);
  const lon = num(point.tag.attrs.lon, -180, 180);
  if (lat === null || lon === null) return { ok: false, reason: "point" };
  const geo: { hae?: number; ce?: number; le?: number } = {};
  for (const key of ["hae", "ce", "le"] as const) {
    const raw = point.tag.attrs[key];
    if (raw === undefined) continue;
    const value = num(raw, -1e7, 1e7);
    if (value === null) return { ok: false, reason: "point" };
    geo[key] = value;
  }
  for (const key of Object.keys(point.tag.attrs)) {
    if (key !== "lat" && key !== "lon" && key !== "hae" && key !== "ce" && key !== "le") {
      const extra = point.tag.attrs[key] ?? "";
      if (!/^[\x20-\x7e]{0,64}$/.test(extra)) return { ok: false, reason: "point" };
    }
  }
  let cursor = point.next;
  if (!point.tag.empty) {
    const endPoint = nextTag(body, cursor);
    if (!endPoint || endPoint.text.trim() !== "" || !endPoint.tag.close || endPoint.tag.name !== "point") {
      return { ok: false, reason: "point" };
    }
    cursor = endPoint.next;
  }

  const detail = nextTag(body, cursor);
  if (!detail || detail.text.trim() !== "" || detail.tag.name !== "detail" || detail.tag.close || detail.tag.empty) {
    return { ok: false, reason: "detail" };
  }
  if (Object.keys(detail.tag.attrs).length !== 0) return { ok: false, reason: "detail" };
  cursor = detail.next;

  let callsign = "";
  let remarks = "";
  const seen = new Set<string>();
  for (;;) {
    const child = nextTag(body, cursor);
    if (!child) return { ok: false, reason: "detail" };
    if (child.tag.close && child.tag.name === "detail") {
      if (child.text.trim() !== "") return { ok: false, reason: "detail" };
      cursor = child.next;
      break;
    }
    if (child.text.trim() !== "" || child.tag.close) return { ok: false, reason: "detail" };
    if (seen.has(child.tag.name)) return { ok: false, reason: "detail" };
    seen.add(child.tag.name);
    if (child.tag.name === "contact") {
      if (!child.tag.empty && skipElement(body, child) === null) return { ok: false, reason: "callsign" };
      const name = child.tag.attrs.callsign ?? "";
      if (name && CALLSIGN_RE.test(name)) callsign = name;
      cursor = child.tag.empty ? child.next : skipElement(body, child) ?? child.next;
    } else if (child.tag.name === "remarks") {
      if (child.tag.empty) {
        cursor = child.next;
        continue;
      }
      if (Object.keys(child.tag.attrs).length !== 0) return { ok: false, reason: "remarks" };
      const close = nextTag(body, child.next);
      if (!close || !close.tag.close || close.tag.name !== "remarks") return { ok: false, reason: "remarks" };
      remarks = close.text;
      if (!REMARK_RE.test(remarks)) return { ok: false, reason: "remarks" };
      cursor = close.next;
    } else if (child.tag.name === "precisionlocation" || child.tag.name === "status") {
      if (!allowedLeaf(child.tag)) return { ok: false, reason: "detail" };
      if (!child.tag.empty && skipElement(body, child) === null) return { ok: false, reason: "detail" };
      cursor = child.tag.empty ? child.next : skipElement(body, child) ?? child.next;
    } else {
      const next = skipElement(body, child);
      if (next === null) return { ok: false, reason: "detail" };
      cursor = next;
    }
  }
  if (!callsign) callsign = attrs.uid!;
  const tail = nextTag(body, cursor);
  if (!tail || tail.text.trim() !== "" || !tail.tag.close || tail.tag.name !== "event") {
    return { ok: false, reason: "event" };
  }
  if (body.slice(tail.next).trim() !== "") return { ok: false, reason: "event" };
  return {
    ok: true,
    event: {
      uid: attrs.uid,
      type: attrs.type,
      how: attrs.how,
      time: attrs.time!,
      start: attrs.start!,
      stale: attrs.stale!,
      lat,
      lon,
      ...geo,
      callsign,
      remarks,
    },
  };
}

function skipElement(body: string, open: { tag: Tag; next: number }): number | null {
  if (open.tag.empty) return open.next;
  let depth = 1;
  let cursor = open.next;
  while (depth > 0) {
    const next = nextTag(body, cursor);
    if (!next) return null;
    if (!next.tag.close && !next.tag.empty) depth += 1;
    if (next.tag.close) depth -= 1;
    cursor = next.next;
  }
  return cursor;
}

function allowedLeaf(tag: Tag): boolean {
  if (tag.name === "status") {
    const battery = tag.attrs.battery;
    return sameKeys(tag.attrs, battery === undefined ? [] : ["battery"]) && (battery === undefined || num(battery, 0, 100) !== null);
  }
  const keys = Object.keys(tag.attrs);
  return keys.every((key) => key === "altsrc" || key === "geopointsrc") && keys.every((key) => /^[A-Za-z0-9_-]{1,24}$/.test(tag.attrs[key] ?? ""));
}
