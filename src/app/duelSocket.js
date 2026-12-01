// La conexión en directo con el servidor durante un duelo (WebSocket; ver backend/duels.py).
// Si se corta, vuelve a conectar sola unas cuantas veces (el servidor espera unos segundos antes de dar el duelo por perdido).
import { clubSlug } from "@/app/club.js";

// Códigos con los que el servidor cierra sin que tenga sentido volver a intentarlo.
const FINAL_CODES = { 4401: "Tienes que volver a iniciar sesión", 4403: "No puedes jugar este duelo", 4404: "Este duelo ya no está abierto", 4409: "Has abierto el duelo en otro sitio" };
const RETRIES = 6;
const PING_MS = 15000;

export function duelSocketUrl(matchId, location = window.location) {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  const club = clubSlug ? `?club=${encodeURIComponent(clubSlug)}` : "";
  return `${protocol}//${location.host}/api/duelos/${encodeURIComponent(matchId)}/directo${club}`;
}

/**
 * Abre el directo. `onMessage(mensaje)` recibe lo que manda el servidor; `onStatus(estado, detalle)`: «connecting», «open»,
 * «retrying» o «closed» (con el motivo si es definitivo). Devuelve { send, close }.
 */
export function openDuelSocket(matchId, { onMessage, onStatus, WebSocketImpl = globalThis.WebSocket } = {}) {
  let socket = null;
  let tries = 0;
  let stopped = false;
  let ping = null;
  let retry = null;
  const queue = [];

  const connect = () => {
    onStatus?.(tries ? "retrying" : "connecting");
    socket = new WebSocketImpl(duelSocketUrl(matchId));
    socket.onopen = () => {
      tries = 0;
      onStatus?.("open");
      while (queue.length) socket.send(queue.shift());
      clearInterval(ping);
      ping = setInterval(() => send({ type: "ping" }), PING_MS);
    };
    socket.onmessage = (event) => {
      let message = null;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message?.type !== "pong") onMessage?.(message);
    };
    socket.onclose = (event) => {
      clearInterval(ping);
      if (stopped) return;
      const final = FINAL_CODES[event.code];
      if (final || tries >= RETRIES) {
        stopped = true;
        onStatus?.("closed", final ?? "Se ha perdido la conexión");
        return;
      }
      tries += 1;
      onStatus?.("retrying");
      retry = setTimeout(connect, Math.min(4000, 500 * tries));
    };
  };

  const send = (message) => {
    const text = JSON.stringify(message);
    if (socket?.readyState === 1) socket.send(text);
    else if (!stopped) queue.push(text);
  };

  connect();
  return {
    send,
    close: () => {
      stopped = true;
      clearInterval(ping);
      clearTimeout(retry);
      socket?.close();
    },
  };
}
