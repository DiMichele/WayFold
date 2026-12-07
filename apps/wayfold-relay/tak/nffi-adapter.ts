import { packEnvelope, parseEnvelope } from "../shared/envelope.ts";
import { acceptNffiXml, nffiLab, type NffiState } from "./nffi-lab.ts";
import type { NffiVerdict } from "./nffi.ts";

export const NFFI_MIME = "application/x-wf-nffi";
export const NFFI_FILENAME = "track.nffi";

export async function packNffiEnvelope(xml: string, now = Date.now(), state: NffiState = nffiLab): Promise<Uint8Array> {
  const verdict = acceptNffiXml(xml, "out", now, state);
  if (!verdict.ok) throw new Error(verdict.reason);
  const packed = await packEnvelope(new TextEncoder().encode(xml), NFFI_FILENAME, NFFI_MIME);
  return packed.bytes;
}

export async function readNffiEnvelope(bytes: Uint8Array, now = Date.now(), state: NffiState = nffiLab): Promise<NffiVerdict> {
  const parsed = await parseEnvelope(bytes);
  const mime = parsed?.mime.split(";")[0]!.trim().toLowerCase();
  if (!parsed || mime !== NFFI_MIME) {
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
  return acceptNffiXml(xml, "in", now, state);
}
