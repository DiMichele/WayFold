import { MAX_COT_BYTES } from "./validate.ts";

const MAGIC = [0x57, 0x46, 0x43, 0x54];
const VERSION = 1;
const HEADER = 8;

export type FramePiece =
  | { ok: true; xml: string }
  | { ok: false; reason: string };

export function packFrame(xml: string): Uint8Array {
  const payload = new TextEncoder().encode(xml);
  if (payload.length === 0 || payload.length > MAX_COT_BYTES) throw new RangeError("cot frame size");
  const out = new Uint8Array(HEADER + payload.length);
  out.set(MAGIC, 0);
  out[4] = VERSION;
  out[5] = 0;
  new DataView(out.buffer).setUint16(6, payload.length, true);
  out.set(payload, HEADER);
  return out;
}

export function unpackFrame(bytes: Uint8Array): FramePiece {
  if (bytes.length === 0) return { ok: false, reason: "empty" };
  if (bytes[0] === 0xbf) return { ok: false, reason: "protobuf" };
  if (bytes.length < HEADER) return { ok: false, reason: "frame" };
  for (let i = 0; i < MAGIC.length; i++) {
    if (bytes[i] !== MAGIC[i]) return { ok: false, reason: "magic" };
  }
  if (bytes[4] !== VERSION || bytes[5] !== 0) return { ok: false, reason: "frame" };
  const len = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(6, true);
  if (len === 0 || len > MAX_COT_BYTES || bytes.length !== HEADER + len) return { ok: false, reason: "size" };
  try {
    const xml = new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(HEADER));
    return { ok: true, xml };
  } catch {
    return { ok: false, reason: "encoding" };
  }
}

/** Byte-stream extractor for one optical direction. A bad magic clears the buffer. */
export class CotDeframer {
  private buf = new Uint8Array(0);

  push(chunk: Uint8Array): FramePiece[] {
    if (chunk.length === 0) return [];
    const merged = new Uint8Array(this.buf.length + chunk.length);
    merged.set(this.buf);
    merged.set(chunk, this.buf.length);
    this.buf = merged;
    const out: FramePiece[] = [];
    while (this.buf.length > 0) {
      if (this.buf[0] === 0xbf) {
        out.push({ ok: false, reason: "protobuf" });
        this.buf = new Uint8Array(0);
        break;
      }
      if (this.buf.length < HEADER) break;
      if (this.buf[0] !== MAGIC[0] || this.buf[1] !== MAGIC[1] || this.buf[2] !== MAGIC[2] || this.buf[3] !== MAGIC[3]) {
        out.push({ ok: false, reason: "magic" });
        this.buf = new Uint8Array(0);
        break;
      }
      const len = new DataView(this.buf.buffer, this.buf.byteOffset, this.buf.byteLength).getUint16(6, true);
      if (len === 0 || len > MAX_COT_BYTES) {
        out.push({ ok: false, reason: "size" });
        this.buf = new Uint8Array(0);
        break;
      }
      if (this.buf.length < HEADER + len) break;
      out.push(unpackFrame(this.buf.subarray(0, HEADER + len)));
      this.buf = this.buf.slice(HEADER + len);
    }
    return out;
  }
}
