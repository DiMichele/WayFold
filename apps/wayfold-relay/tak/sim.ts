import { serializeEvent, type LabEvent } from "./event.ts";

/** Metres of latitude used to step a synthetic point. Not a surveyed site. */
const METRES_PER_DEG = 111_320;

export interface SimMarker {
  uid: string;
  callsign: string;
  lat: number;
  lon: number;
  courseDeg: number;
  speedMps: number;
}

export function defaultMarkers(): SimMarker[] {
  return [
    { uid: "lab-sim-01", callsign: "LAB-SIM-01", lat: 0.1, lon: 0.1, courseDeg: 0, speedMps: 3 },
    { uid: "lab-sim-02", callsign: "LAB-SIM-02", lat: 0.101, lon: 0.1, courseDeg: 90, speedMps: 3 },
  ];
}

/** Moves the point along its course. Latitude and longitude stay inside WGS84. */
export function advanceMarker(marker: SimMarker, dtSec: number): SimMarker {
  const dt = Math.max(0, Math.min(dtSec, 30));
  const metres = Math.max(0, Math.min(marker.speedMps, 30)) * dt;
  const rad = (marker.courseDeg * Math.PI) / 180;
  const lat0 = Math.max(-90, Math.min(90, marker.lat));
  const dLat = (metres * Math.cos(rad)) / METRES_PER_DEG;
  const cos = Math.cos((lat0 * Math.PI) / 180);
  const dLon = Math.abs(cos) < 1e-4 ? 0 : (metres * Math.sin(rad)) / (METRES_PER_DEG * cos);
  let lat = lat0 + dLat;
  let lon = marker.lon + dLon;
  if (lat > 90) lat = 90;
  if (lat < -90) lat = -90;
  if (lon > 180) lon -= 360;
  if (lon < -180) lon += 360;
  return { ...marker, lat, lon };
}

/** One fresh laboratory event. Altitude errors stay the authorized defaults. */
export function markerEvent(marker: SimMarker, now: number): LabEvent {
  const time = new Date(now).toISOString().replace(/\.\d{3}Z$/, "Z");
  const stale = new Date(now + 5 * 60 * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
  return {
    uid: marker.uid,
    type: "b-m-p",
    how: "h-e",
    time,
    start: time,
    stale,
    lat: marker.lat,
    lon: marker.lon,
    hae: 0,
    ce: 9999999,
    le: 9999999,
    callsign: marker.callsign,
    remarks: "FICTIONAL LAB MARKER",
  };
}

export function markerXml(marker: SimMarker, now: number): string {
  return serializeEvent(markerEvent(marker, now));
}
