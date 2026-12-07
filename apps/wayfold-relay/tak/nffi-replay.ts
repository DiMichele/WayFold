import { t } from "../shared/i18n.ts";

/** Loopback WebSocket already allowed by the published connect-src. No other host. */
const SINK = "ws://127.0.0.1:8788/nffi";

/**
 * Hands one received track to the local NFFI replay.
 * The optical decoder only dispatches `wf-lab-nffi`; it does not open this socket.
 */
export function startNffiReplay(): () => void {
  const onTrack = (event: Event) => {
    const xml = (event as CustomEvent<string>).detail;
    if (typeof xml === "string") deliver(xml);
  };
  window.addEventListener("wf-lab-nffi", onTrack);
  return () => window.removeEventListener("wf-lab-nffi", onTrack);
}

function deliver(xml: string): void {
  const hint = document.getElementById("dr-nffi-hint");
  let socket: WebSocket;
  try {
    socket = new WebSocket(SINK);
  } catch {
    if (hint) hint.textContent = t("nffi.wait");
    return;
  }
  const fail = () => {
    if (hint) hint.textContent = t("nffi.wait");
  };
  socket.addEventListener("open", () => socket.send(xml));
  socket.addEventListener("message", (message) => {
    if (hint) hint.textContent = message.data === "ok" ? t("nffi.sent") : t("nffi.wait");
    socket.close();
  });
  socket.addEventListener("error", fail);
}
