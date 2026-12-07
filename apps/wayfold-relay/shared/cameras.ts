const ALIAS_IDS = new Set(["default", "communications"]);

export function listedVideoInputs<T extends { kind: string; deviceId: string }>(devices: readonly T[]): T[] {
  const seen = new Set<string>();
  return devices.filter(({ kind, deviceId }) => {
    if (kind !== "videoinput" || !deviceId || ALIAS_IDS.has(deviceId) || seen.has(deviceId)) return false;
    seen.add(deviceId);
    return true;
  });
}

/** Enumeration is the browser's inventory, not a series of capture attempts.
 * A phone/virtual camera can be listed before it is ready to stream. */
export async function connectedVideoInputs(media = navigator.mediaDevices): Promise<MediaDeviceInfo[]> {
  return media?.enumerateDevices ? listedVideoInputs(await media.enumerateDevices()) : [];
}

export async function availableVideoInput(preference: string, media = navigator.mediaDevices): Promise<string> {
  if (!preference) return "";
  const devices = await connectedVideoInputs(media).catch(() => []);
  return devices.some((device) => device.deviceId === preference) ? preference : "";
}

/** Even the compatibility retry must use the explicitly requested camera. */
export async function openVideoInput(
  deviceId: string,
  video: MediaTrackConstraints,
  fallback: MediaTrackConstraints = {},
  media = navigator.mediaDevices,
): Promise<MediaStream> {
  const request = (constraints: MediaTrackConstraints) => media.getUserMedia({
    audio: false,
    video: deviceId ? { ...constraints, facingMode: undefined, deviceId: { exact: deviceId } } : constraints,
  });
  try {
    return await request(video);
  } catch (error) {
    if (!(error instanceof Error) || error.name !== "OverconstrainedError") throw error;
    return request(fallback);
  }
}

export function trackDeviceId(stream: MediaStream | null): string {
  const track = stream?.getVideoTracks()[0];
  return track?.readyState === "live" ? track.getSettings().deviceId ?? "" : "";
}

export function watchVideoInputs(onChange: () => void): () => void {
  const media = navigator.mediaDevices;
  const doc = document;
  const win = window;
  const onVisible = () => { if (!doc.hidden) onChange(); };
  media?.addEventListener("devicechange", onChange);
  doc.addEventListener("visibilitychange", onVisible);
  win.addEventListener("focus", onVisible);
  return () => {
    media?.removeEventListener("devicechange", onChange);
    doc.removeEventListener("visibilitychange", onVisible);
    win.removeEventListener("focus", onVisible);
  };
}

export interface CameraPicker {
  refresh(): Promise<void>;
  dispose(): void;
}

export function bindCameraPicker(
  select: HTMLSelectElement,
  options: {
    current: () => string;
    active: () => string;
    automatic: () => string;
    unnamed: (index: number) => string;
    choose: (deviceId: string) => void | Promise<void>;
  },
): CameraPicker {
  let generation = 0;
  let changing = false;
  let disposed = false;
  const refresh = async () => {
    const request = ++generation;
    try {
      const devices = await connectedVideoInputs();
      if (disposed || generation !== request || changing) return;
      const activeLabel = devices.find((device) => device.deviceId === options.active())?.label;
      const entries = [
        new Option(activeLabel ? `${options.automatic()} · ${activeLabel}` : options.automatic(), ""),
        ...devices.map((device, i) => new Option(device.label || options.unnamed(i + 1), device.deviceId)),
      ];
      if (entries.length !== select.options.length || entries.some((entry, i) =>
        entry.value !== select.options[i]?.value || entry.text !== select.options[i]?.text)) {
        select.replaceChildren(...entries);
      }
      const current = options.current();
      select.value = devices.some((device) => device.deviceId === current) ? current : "";
      select.dispatchEvent(new Event("relay:select-sync"));
    } catch {
      // Some browsers reject enumeration while the document isn't active.
    }
  };
  const onRefresh = () => void refresh();
  const onChoose = async () => {
    if (changing || disposed) return;
    changing = true;
    select.disabled = true;
    try {
      await options.choose(select.value);
    } finally {
      changing = false;
      if (!disposed) {
        select.disabled = false;
        void refresh();
      }
    }
  };
  const stop = watchVideoInputs(onRefresh);
  select.addEventListener("relay:select-open", onRefresh);
  select.addEventListener("focus", onRefresh);
  select.addEventListener("change", onChoose);
  void refresh();
  return {
    refresh,
    dispose() {
      disposed = true;
      select.disabled = false;
      stop();
      select.removeEventListener("relay:select-open", onRefresh);
      select.removeEventListener("focus", onRefresh);
      select.removeEventListener("change", onChoose);
    },
  };
}
