import { MAX_NFFI_BYTES } from "./nffi.ts";

const MAGIC = [0x57, 0x46, 0x4e, 0x46];
const VERSION = 1;
const HEADER = 8;

export type NffiFrame =
  | { ok: true; xml: string }
  | { ok: false; reason: string };

export function packNffiFrame(xml: string): Uint8Array {
  const payload = new TextEncoder().encode(xml);
  if (payload.length === 0 || payload.length > MAX_NFFI_BYTES) throw new RangeError("nffi frame size");
  const out = new Uint8Array(HEADER + payload.length);
  out.set(MAGIC, 0);
  out[4] = VERSION;
  out[5] = 0;
  new DataView(out.buffer).setUint16(6, payload.length, true);
  out.set(payload, HEADER);
  return out;
}

export function unpackNffiFrame(bytes: Uint8Array): NffiFrame {
  if (bytes.length < HEADER) return { ok: false, reason: "frame" };
  for (let i = 0; i < MAGIC.length; i++) {
    if (bytes[i] !== MAGIC[i]) return { ok: false, reason: "magic" };
  }
  if (bytes[4] !== VERSION || bytes[5] !== 0) return { ok: false, reason: "frame" };
  const len = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(6, true);
  if (len === 0 || len > MAX_NFFI_BYTES || bytes.length !== HEADER + len) return { ok: false, reason: "size" };
  try {
    return { ok: true, xml: new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(HEADER)) };
  } catch {
    return { ok: false, reason: "encoding" };
  }
}
