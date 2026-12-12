import { SOCKET_PATH, type SocketEvent } from "@CATT_System/contracts";

/**
 * Listens to the server's pushes while the component is mounted (browser only).
 * Reconnects after a drop, waiting a little longer each time.
 */
export function useMessageSocket(onEvent: (event: SocketEvent) => void) {
  if (import.meta.server) return;
  let socket: WebSocket | null = null;
  let stopped = false;
  let delay = 1000;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function connect() {
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    // The Nuxt dev server does not forward websocket upgrades, so in development the page talks to
    // the API directly (same host, port 3000). In production one proxy serves both.
    const host = import.meta.dev ? `${location.hostname}:3000` : location.host;
    socket = new WebSocket(`${scheme}://${host}${SOCKET_PATH}`);
    socket.onopen = () => (delay = 1000);
    socket.onmessage = (e) => {
      try {
        onEvent(JSON.parse(String(e.data)) as SocketEvent);
      } catch {
        // Not something we understand: ignore.
      }
    };
    socket.onclose = (e) => {
      // 4401: the session ended; the next API call sends the user to login.
      if (stopped || e.code === 4401) return;
      timer = setTimeout(connect, delay);
      delay = Math.min(delay * 2, 30_000);
    };
  }

  onMounted(connect);
  onBeforeUnmount(() => {
    stopped = true;
    clearTimeout(timer);
    socket?.close();
  });
}
