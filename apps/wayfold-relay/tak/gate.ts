/** Stream admission for the optical bridge. `cot` never opens an IP socket. */

export const COT_TARGET = "cot";
export const WISP_TARGET = "wisp";
export const DESK_TARGET = "desk";

export type Admission = "cot" | "desk" | "wisp" | "deny";

export function admitHost(host: string, gateway: boolean): Admission {
  if (gateway) return host === COT_TARGET ? "cot" : "deny";
  if (host === COT_TARGET) return "deny";
  if (host === DESK_TARGET) return "desk";
  if (host === WISP_TARGET) return "wisp";
  return "deny";
}

/** True only for the existing browse egress, and only while the TAK gateway is off. */
export function opensIpSocket(host: string, gateway: boolean): boolean {
  return admitHost(host, gateway) === "wisp";
}
