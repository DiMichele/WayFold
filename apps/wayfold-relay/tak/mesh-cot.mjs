// TAK Protocol v1 mesh datagrams: TakMessage, CotEvent and Detail from CommonCommo.
// The optical transport still carries validated CoT XML, never binary control messages.
import { MAX_COT_BYTES } from "./validate.ts";

const utf8 = new TextDecoder("utf-8", { fatal: true });

export function isMeshCot(bytes) {
  return bytes[0] === 0xbf && bytes[1] === 1 && bytes[2] === 0xbf;
}

function readMessage(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fields = new Map();
  let pos = 0;
  const check = (len) => {
    if (len > bytes.length - pos) throw new RangeError("truncated field");
  };
  const varint = () => {
    let value = 0n;
    for (let shift = 0n; shift < 64n; shift += 7n) {
      check(1);
      const byte = bytes[pos++];
      if (shift === 63n && byte > 1) throw new RangeError("wide varint");
      value |= BigInt(byte & 0x7f) << shift;
      if (byte < 0x80) return value;
    }
    throw new RangeError("wide varint");
  };
  while (pos < bytes.length) {
    const tag = varint();
    const field = Number(tag >> 3n);
    if (field < 1 || field > 0x1fffffff) throw new RangeError("invalid field number");
    const wire = Number(tag & 7n);
    let value;
    switch (wire) {
      case 0:
        value = varint();
        break;
      case 1:
        check(8);
        value = view.getFloat64(pos, true);
        pos += 8;
        break;
      case 2: {
        const len = Number(varint());
        check(len);
        value = bytes.subarray(pos, pos + len);
        pos += len;
        break;
      }
      case 5:
        check(4);
        pos += 4;
        break;
      default:
        throw new RangeError("unsupported wire type");
    }
    fields.set(field, { wire, value });
  }
  return (field, wire) => {
    const entry = fields.get(field);
    if (!entry) return undefined;
    if (entry.wire !== wire) throw new RangeError("unexpected wire type");
    return entry.value;
  };
}

function xmlAttrs(attrs) {
  return Object.entries(attrs).map(([key, value]) => {
    const escaped = String(value).replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
    return ` ${key}="${escaped}"`;
  }).join("");
}

function epoch(ms) {
  if (ms > 253402300799999n) throw new RangeError("date out of range");
  return new Date(Number(ms)).toISOString();
}

function decimal(value) {
  if (!Number.isFinite(value)) throw new RangeError("non-finite coordinate");
  const text = String(value);
  return text.includes("e") ? value.toFixed(18).replace(/0+$/, "").replace(/\.$/, "") : text;
}

const details = [
  [2, "contact", ["endpoint", "callsign"]],
  [3, "__group", ["name", "role"]],
  [4, "precisionlocation", ["geopointsrc", "altsrc"]],
  [5, "status", [["battery", 0]]],
  [6, "takv", ["device", "platform", "os", "version"]],
  [7, "track", [["speed", 1], ["course", 1]]],
];

function decodeDetail(bytes) {
  if (!bytes) return "";
  const field = readMessage(bytes);
  const raw = utf8.decode(field(1, 2));
  let output = raw;
  for (const [number, tag, attributes] of details) {
    const encoded = field(number, 2);
    if (!encoded || new RegExp(`<${tag}(?=[\\s/>])`).test(raw)) continue;
    const get = readMessage(encoded);
    const attrs = {};
    for (const [index, attr] of attributes.entries()) {
      if (typeof attr === "string") {
        const text = utf8.decode(get(index + 1, 2));
        if (text || attr !== "endpoint") attrs[attr] = text;
      } else {
        const [name, wire] = attr;
        const value = get(index + 1, wire);
        attrs[name] = wire === 1 ? decimal(value ?? 0) : (value ?? 0n).toString();
      }
    }
    output += `<${tag}${xmlAttrs(attrs)}/>`;
  }
  return output;
}

export function decodeMeshCot(bytes) {
  if (!isMeshCot(bytes)) return { ok: false, reason: "protobuf" };
  if (bytes.length > MAX_COT_BYTES) return { ok: false, reason: "size" };
  try {
    const read = readMessage(bytes.subarray(3));
    const payload = read(2, 2);
    if (!payload) return { ok: false, reason: read(1, 2) ? "control" : "protobuf-invalid" };
    const field = readMessage(payload);
    const attrs = {
      version: "2.0",
      uid: utf8.decode(field(5, 2)),
      type: utf8.decode(field(1, 2)),
      how: utf8.decode(field(9, 2)),
      time: epoch(field(6, 0) ?? 0n),
      start: epoch(field(7, 0) ?? 0n),
      stale: epoch(field(8, 0) ?? 0n),
    };
    for (const [number, name] of [[2, "access"], [3, "qos"], [4, "opex"]]) {
      const text = utf8.decode(field(number, 2));
      if (text) attrs[name] = text;
    }
    const point = {};
    for (const [index, name] of ["lat", "lon", "hae", "ce", "le"].entries()) {
      point[name] = decimal(field(index + 10, 1) ?? 0);
    }
    const xml = `<event${xmlAttrs(attrs)}><point${xmlAttrs(point)}/><detail>${decodeDetail(field(15, 2))}</detail></event>`;
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/.test(xml)) {
      return { ok: false, reason: "protobuf-invalid" };
    }
    return { ok: true, xml };
  } catch {
    return { ok: false, reason: "protobuf-invalid" };
  }
}
