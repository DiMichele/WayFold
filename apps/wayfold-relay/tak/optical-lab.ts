import QRCode from "qrcode";
import { readBarcodes } from "zxing-wasm/reader";
import { LTDecoder, LTEncoder } from "../shared/fountain.ts";
import { DEFAULT_ECC, DEFAULT_FRAME_BYTES, QR_MARGIN, rasterizeQr } from "../shared/optical.ts";
import { HEADER_LEN, fnv1a, packFrame, parseFrame, type FrameHeader } from "../shared/protocol.ts";
import { packCotEnvelope, readCotEnvelope } from "./diode-adapter.ts";
import type { LabEvent } from "./event.ts";
import { createLabState } from "./lab.ts";

/** Laboratory optical profile. The diode markup selects this by default. */
export const DIODE_LAB_PROFILE = "mono" as const;

function scale(src: ImageData, factor: number): ImageData {
  const width = src.width * factor;
  const height = src.height * factor;
  const out = new ImageData(width, height);
  const from = src.data;
  const to = out.data;
  for (let y = 0; y < height; y++) {
    const sy = Math.floor(y / factor);
    for (let x = 0; x < width; x++) {
      const sx = Math.floor(x / factor);
      const s = (sy * src.width + sx) * 4;
      const d = (y * width + x) * 4;
      to[d] = from[s]!;
      to[d + 1] = from[s + 1]!;
      to[d + 2] = from[s + 2]!;
      to[d + 3] = from[s + 3]!;
    }
  }
  return out;
}

export interface DiodeQrCrossing {
  profile: typeof DIODE_LAB_PROFILE;
  ecc: "L";
  mask: 4;
  /** Frames this crossing builds toward the transmitter. The receiver builds none. */
  replyFrames: 0;
  frameBytes: number;
  modules: number;
  blocks: number;
  event: LabEvent;
}

/**
 * One synthetic CoT document through the diode envelope, the mono fountain frame,
 * a QR symbol, and a local decode of that symbol. No camera and no reverse frame.
 */
export async function crossCotOnMonoQr(xml: string, now: number, pngPath?: string): Promise<DiodeQrCrossing> {
  const packed = await packCotEnvelope(xml, now, createLabState());
  const blockLen = DEFAULT_FRAME_BYTES - HEADER_LEN;
  const sessionId = 7;
  const encoder = new LTEncoder(packed, blockLen, sessionId);
  const decoder = new LTDecoder(encoder.k, blockLen, sessionId, packed.length);
  const payloadFnv = fnv1a(packed);
  let modules = 0;
  let frameBytes = 0;
  for (let seq = 0; seq < encoder.k; seq++) {
    const header: FrameHeader = {
      sessionId,
      seq,
      k: encoder.k,
      blockLen,
      totalLen: packed.length,
      payloadFnv,
    };
    const frame = packFrame(header, encoder.encode(seq));
    frameBytes = frame.length;
    const qr = QRCode.create([{ data: frame, mode: "byte" } as unknown as QRCode.QRCodeSegment], {
      errorCorrectionLevel: DEFAULT_ECC,
      maskPattern: 4,
    });
    modules = qr.modules.size;
    const img = scale(rasterizeQr(qr.modules.size, qr.modules.data, QR_MARGIN), 4);
    const hits = await readBarcodes(img, { formats: ["QRCode"], tryHarder: true, maxNumberOfSymbols: 1 });
    const hit = hits.find((item) => item.isValid && item.bytes.length > 0);
    if (!hit) throw new Error("qr");
    const decoded = new Uint8Array(hit.bytes);
    if (decoded.length !== frame.length) throw new Error("qr");
    for (let i = 0; i < frame.length; i++) if (decoded[i] !== frame[i]) throw new Error("qr");
    const parsed = parseFrame(decoded);
    if (!parsed) throw new Error("frame");
    decoder.addFrame(parsed.header.seq, parsed.block);
    if (pngPath && encoder.k === 1) {
      await QRCode.toFile(pngPath, [{ data: frame, mode: "byte" } as unknown as QRCode.QRCodeSegment], {
        errorCorrectionLevel: DEFAULT_ECC,
        margin: QR_MARGIN,
        maskPattern: 4,
        width: modules * 8,
      });
    }
  }
  const file = decoder.assemble();
  if (!file || fnv1a(file) !== payloadFnv) throw new Error("fountain");
  const rx = createLabState();
  const verdict = await readCotEnvelope(file, now, rx);
  if (!verdict.ok) throw new Error(verdict.reason);
  if (rx.acceptedOut !== 0) throw new Error("reply");
  return {
    profile: DIODE_LAB_PROFILE,
    ecc: DEFAULT_ECC,
    mask: 4,
    replyFrames: 0,
    frameBytes,
    modules,
    blocks: encoder.k,
    event: verdict.event,
  };
}
