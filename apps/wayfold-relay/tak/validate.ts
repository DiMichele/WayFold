import type { LabEvent } from "./event.ts";

export const MAX_COT_BYTES = 4096;
const UID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
const TYPE_RE = /^[A-Za-z0-9-]{1,64}$/;
const HOW_RE = /^[hm](-[A-Za-z0-9]+)*$/;
const CALLSIGN_RE = /^[^\u0000-\u001f\u007f]{1,128}$/;
const TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const REMARK_RE = /^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]{0,4000}$/;
const ENTITY_RE = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);)/;
const XML_DECL = /^<\?xml[ \t\r\n]+version[ \t\r\n]*=[ \t\r\n]*(["'])1\.0\1(?:[ \t\r\n]+encoding[ \t\r\n]*=[ \t\r\n]*(["'])[Uu][Tt][Ff]-8\2)?(?:[ \t\r\n]+standalone[ \t\r\n]*=[ \t\r\n]*(["'])(?:yes|no)\3)?[ \t\r\n]*\?>$/;

export interface ValidateOptions {
  now: number;
  allow: readonly string[];
  skewMs?: number;
}

export type CotVerdict =
  | { ok: true; event: LabEvent; xml: string }
  | { ok: false; reason: string; detail?: string };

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
  let body = xml.trim();
  let decl = "";
  if (/^<\?xml(?=[ \t\r\n?]|$)/.test(body)) {
    const end = body.indexOf("?>");
    if (end < 0) return { ok: false, reason: "xml", detail: "dichiarazione XML non chiusa" };
    decl = body.slice(0, end + 2);
    if (!XML_DECL.test(decl)) {
      return { ok: false, reason: "xml", detail: "dichiarazione non compatibile con XML 1.0 UTF-8" };
    }
    body = body.slice(end + 2).trim();
  }
  if (body.includes("<?")) {
    const cleaned = stripInstructions(body);
    if (!cleaned.ok) return cleaned;
    body = cleaned.body.trim();
    xml = decl ? `${decl}\n${body}` : body;
  }
  if (body.includes("<!") || ENTITY_RE.test(body)) return { ok: false, reason: "entity" };
  return parseEvent(body, options, xml);
}

/** Skip XML processing instructions in content, never inside a markup tag. */
function stripInstructions(body: string): { ok: true; body: string } | Extract<CotVerdict, { ok: false }> {
  let cursor = 0;
  let keepFrom = 0;
  let cleaned = "";
  for (;;) {
    const at = body.indexOf("<", cursor);
    if (at < 0) return { ok: true, body: cleaned + body.slice(keepFrom) };
    if (body.startsWith("<!", at)) return { ok: false, reason: "entity" };
    if (body.startsWith("<?", at)) {
      const end = body.indexOf("?>", at + 2);
      if (end < 0) return { ok: false, reason: "xml", detail: "istruzione di elaborazione non chiusa" };
      const target = /^([_A-Za-z:][_A-Za-z0-9.:-]*)(?=[ \t\r\n]|$)/.exec(body.slice(at + 2, end))?.[1];
      if (!target) return { ok: false, reason: "xml", detail: "istruzione di elaborazione non valida" };
      if (target.toLowerCase() === "xml") return { ok: false, reason: "xml", detail: "dichiarazione XML fuori posto" };
      cleaned += body.slice(keepFrom, at);
      keepFrom = cursor = end + 2;
    } else {
      const end = tagEnd(body, at);
      if (end < 0) return { ok: false, reason: "xml", detail: "tag XML non valido" };
      cursor = end + 1;
    }
  }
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
  const nameMatch = /^([_A-Za-z:][_A-Za-z0-9.:-]*)([\s\S]*)$/.exec(inner);
  if (!nameMatch) return null;
  const name = nameMatch[1]!;
  const rest = nameMatch[2] ?? "";
  if (close && rest.trim() !== "") return null;
  const attrs: Record<string, string> = Object.create(null);
  if (!close) {
    const re = /[ \t\r\n]+([_A-Za-z:][_A-Za-z0-9.:-]*)[ \t\r\n]*=[ \t\r\n]*(?:"([^"]*)"|'([^']*)')/g;
    let last = 0;
    for (const match of rest.matchAll(re)) {
      const index = match.index ?? 0;
      if (index !== last) return null;
      const key = match[1]!;
      const raw = (match[2] ?? match[3])!;
      if (key in attrs || raw.includes("<") || ENTITY_RE.test(raw)) return null;
      attrs[key] = decodeEntities(raw);
      last = index + match[0].length;
    }
    if (rest.slice(last).trim() !== "") return null;
  }
  return { name, attrs, empty, close };
}

function tagEnd(body: string, start: number): number {
  let quote = "";
  for (let i = start + 1; i < body.length; i++) {
    const char = body[i]!;
    if (char === "<") return -1;
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === ">") {
      return i;
    }
  }
  return -1;
}

function nextTag(body: string, from: number): { tag: Tag; text: string; next: number } | null {
  const start = body.indexOf("<", from);
  if (start < 0) return null;
  const end = tagEnd(body, start);
  if (end < 0) return null;
  const tag = parseTag(body.slice(start, end + 1));
  if (!tag) return null;
  return { tag, text: body.slice(from, start), next: end + 1 };
}

function decodeEntities(value: string): string {
  return value.replace(/&(?:(amp|lt|gt|quot|apos)|#(\d+)|#x([\da-fA-F]+));/g, (_all, name: string, dec: string, hex: string) => {
    if (name === "amp") return "&";
    if (name === "lt") return "<";
    if (name === "gt") return ">";
    if (name === "quot") return '"';
    if (name === "apos") return "'";
    const code = dec ? Number(dec) : Number.parseInt(hex, 16);
    if (!Number.isInteger(code) || code <= 0 || code > 0x10ffff) return "";
    return String.fromCodePoint(code);
  });
}

function num(value: string | undefined, min: number, max: number): number | null {
  if (value === undefined || !/^-?\d+(\.\d+)?$/.test(value)) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

function parseEvent(body: string, options: ValidateOptions, xml: string): CotVerdict {
  if (!body.startsWith("<")) return { ok: false, reason: "event", detail: "il payload non inizia con un tag XML" };
  const event = nextTag(body, 0);
  if (!event || event.tag.close || event.tag.empty) {
    return { ok: false, reason: "event", detail: "apertura <event> non valida" };
  }
  if (event.tag.name !== "event") {
    return { ok: false, reason: "event", detail: `radice inattesa: <${event.tag.name.slice(0, 40)}>` };
  }
  const attrs = event.tag.attrs;
  for (const key of ["version", "uid", "type", "time", "start", "stale", "how"]) {
    if (!attrs[key]) return { ok: false, reason: "event", detail: `attributo ${key} mancante o vuoto` };
  }
  if (attrs.version !== "2.0") return { ok: false, reason: "version" };
  if (!UID_RE.test(attrs.uid ?? "")) return { ok: false, reason: "uid" };
  if (!TYPE_RE.test(attrs.type ?? "") || attrs.type!.startsWith("t-")) return { ok: false, reason: "type" };
  if (!HOW_RE.test(attrs.how ?? "")) return { ok: false, reason: "how" };
  for (const key of ["time", "start", "stale"] as const) {
    if (!attrs[key] || !TIME_RE.test(attrs[key])) return { ok: false, reason: "time" };
  }
  const skew = options.skewMs ?? 5 * 60 * 1000;
  const time = Date.parse(attrs.time!);
  const start = Date.parse(attrs.start!);
  const stale = Date.parse(attrs.stale!);
  if (!Number.isFinite(time) || Math.abs(time - options.now) > skew) return { ok: false, reason: "time" };
  if (!Number.isFinite(start)) return { ok: false, reason: "time" };
  // Lifetime is the producer's choice. WinTAK markers are often valid for 365 days.
  if (!Number.isFinite(stale) || stale <= options.now || stale < time) {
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
  for (;;) {
    const child = nextTag(body, cursor);
    if (!child) return { ok: false, reason: "detail" };
    if (child.tag.close && child.tag.name === "detail") {
      if (child.text.trim() !== "") return { ok: false, reason: "detail" };
      cursor = child.next;
      break;
    }
    if (child.text.trim() !== "" || child.tag.close) return { ok: false, reason: "detail" };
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
      const close = nextTag(body, child.next);
      if (!close || !close.tag.close || close.tag.name !== "remarks") return { ok: false, reason: "remarks" };
      remarks = decodeEntities(close.text);
      if (!REMARK_RE.test(remarks)) return { ok: false, reason: "remarks" };
      cursor = close.next;
    } else {
      const next = skipElement(body, child);
      if (next === null) return { ok: false, reason: "detail" };
      cursor = next;
    }
  }
  if (!callsign) callsign = attrs.uid!;
  const tail = nextTag(body, cursor);
  if (!tail || tail.text.trim() !== "" || !tail.tag.close || tail.tag.name !== "event") {
    return { ok: false, reason: "event", detail: "chiusura </event> non valida" };
  }
  if (body.slice(tail.next).trim() !== "") {
    return { ok: false, reason: "event", detail: "dati dopo </event>" };
  }
  return {
    ok: true,
    xml,
    event: {
      uid: attrs.uid ?? "",
      type: attrs.type ?? "",
      how: attrs.how ?? "",
      time: attrs.time ?? "",
      start: attrs.start ?? "",
      stale: attrs.stale ?? "",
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
  const stack = [open.tag.name];
  let cursor = open.next;
  while (stack.length > 0) {
    const next = nextTag(body, cursor);
    if (!next) return null;
    if (next.tag.close) {
      if (stack.pop() !== next.tag.name) return null;
    } else if (!next.tag.empty) {
      stack.push(next.tag.name);
    }
    cursor = next.next;
  }
  return cursor;
}

