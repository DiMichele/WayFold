/** Synthetic civilian laboratory marker. Coordinates are in the ocean, not a real site. */

export const LAB_LAT = 0.1;
export const LAB_LON = 0.1;
export const LAB_UID = "lab-marker-01";
export const LAB_CALLSIGN = "LAB-MARKER-01";
export const LAB_REMARK = "FICTIONAL LAB MARKER";
export const LAB_TYPE = "b-m-p";

export interface LabEvent {
  uid: string;
  type: string;
  how: "h-e" | "m-g";
  time: string;
  start: string;
  stale: string;
  lat: number;
  lon: number;
  /** Metres above the WGS84 ellipsoid, when the fixture carries `hae`. */
  hae?: number;
  /** Circular error, metres, when the fixture carries `ce`. */
  ce?: number;
  /** Linear error, metres, when the fixture carries `le`. */
  le?: number;
  callsign: string;
  remarks: string;
}

export function formatCotTime(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function syntheticEvent(now = Date.now(), uid = LAB_UID): LabEvent {
  const time = formatCotTime(now);
  return {
    uid,
    type: LAB_TYPE,
    how: "h-e",
    time,
    start: time,
    stale: formatCotTime(now + 5 * 60 * 1000),
    lat: LAB_LAT,
    lon: LAB_LON,
    hae: 0,
    ce: 9999999,
    le: 9999999,
    callsign: LAB_CALLSIGN,
    remarks: LAB_REMARK,
  };
}

function num(value: number): string {
  return value.toFixed(6);
}

/** Keeps an integer as digits and a fraction without trailing zeros. */
function geo(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(6).replace(/\.?0+$/, "");
}

function pointAttrs(event: LabEvent): string {
  const parts = [`lat="${num(event.lat)}"`, `lon="${num(event.lon)}"`];
  if (event.hae !== undefined) parts.push(`hae="${geo(event.hae)}"`);
  if (event.ce !== undefined) parts.push(`ce="${geo(event.ce)}"`);
  if (event.le !== undefined) parts.push(`le="${geo(event.le)}"`);
  return parts.join(" ");
}

/** One CoT XML document, version 0, with no entity references. */
export function serializeEvent(event: LabEvent): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<event version="2.0" uid="${event.uid}" type="${event.type}" time="${event.time}" start="${event.start}" stale="${event.stale}" how="${event.how}">` +
    `<point ${pointAttrs(event)}/>` +
    `<detail><contact callsign="${event.callsign}"/><remarks>${event.remarks}</remarks></detail>` +
    `</event>`
  );
}

export function syntheticXml(now = Date.now(), uid = LAB_UID): string {
  return serializeEvent(syntheticEvent(now, uid));
}
