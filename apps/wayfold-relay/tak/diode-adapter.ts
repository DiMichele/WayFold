import { packEnvelope, parseEnvelope } from "../shared/envelope.ts";
import { acceptLabXml, lab, type LabState } from "./lab.ts";
import type { CotVerdict } from "./validate.ts";

export const COT_MIME = "application/x-wf-cot";
export const COT_FILENAME = "lab-event.cot";

export async function packCotEnvelope(xml: string, now = Date.now(), state: LabState = lab): Promise<Uint8Array> {
  const verdict = acceptLabXml(xml, "out", now, state);
  if (!verdict.ok) throw new Error(verdict.reason);
  const packed = await packEnvelope(new TextEncoder().encode(xml), COT_FILENAME, COT_MIME);
  return packed.bytes;
}

export async function readCotEnvelope(bytes: Uint8Array, now = Date.now(), state: LabState = lab): Promise<CotVerdict> {
  const parsed = await parseEnvelope(bytes);
  const mime = parsed?.mime.split(";")[0]!.trim().toLowerCase();
  if (!parsed || mime !== COT_MIME) {
    state.rejected += 1;
    return { ok: false, reason: "envelope" };
  }
  let xml: string;
  try {
    xml = new TextDecoder("utf-8", { fatal: true }).decode(parsed.file);
  } catch {
    state.rejected += 1;
    return { ok: false, reason: "encoding" };
  }
  return acceptLabXml(xml, "in", now, state);
}
