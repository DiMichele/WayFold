import { t } from "../shared/i18n.ts";

/** Loopback WebSocket already allowed by the published connect-src. No other host. */
const SINK = "ws://127.0.0.1:8787/cot";

/**
 * Hands a laboratory event to the local TAK replay.
 * The optical decoder only dispatches `wf-lab-cot`; it does not open this socket.
 * Chrome may still ask for local-network permission. That prompt stays in force.
 */
export function startLabReplay(): () => void {
  const onCot = (event: Event) => {
    const xml = (event as CustomEvent<string>).detail;
    if (typeof xml === "string") deliver(xml);
  };
  window.addEventListener("wf-lab-cot", onCot);
  return () => window.removeEventListener("wf-lab-cot", onCot);
}

function deliver(xml: string): void {
  const hint = document.getElementById("dr-atak");
  let socket: WebSocket;
  try {
    socket = new WebSocket(SINK);
  } catch {
    if (hint) hint.textContent = t("tak.atakWait");
    return;
  }
  const fail = () => {
    if (hint) hint.textContent = t("tak.atakWait");
  };
  socket.addEventListener("open", () => socket.send(xml));
  socket.addEventListener("message", (message) => {
    if (hint) hint.textContent = message.data === "ok" ? t("tak.atakSent") : t("tak.atakWait");
    socket.close();
  });
  socket.addEventListener("error", fail);
}
