/** Real CoT that WinTAK is already transmitting, read from the local sink. */
const LIVE = "ws://127.0.0.1:8787/live";

export function startLiveIntake(
  queue: (xml: string) => Promise<{ ok: boolean; reason: string }>,
): () => void {
  let socket: WebSocket | null = null;
  let timer = 0;
  let stopped = false;

  const open = () => {
    if (stopped) return;
    try {
      socket = new WebSocket(LIVE);
    } catch {
      timer = window.setTimeout(open, 2000);
      return;
    }
    socket.addEventListener("message", (message) => {
      if (typeof message.data === "string") void queue(message.data);
    });
    socket.addEventListener("close", () => {
      if (!stopped) timer = window.setTimeout(open, 2000);
    });
    socket.addEventListener("error", () => socket?.close());
  };

  open();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    socket?.close();
  };
}
