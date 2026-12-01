// Duelo de saques: la misma cuenta que hace el servidor (backend/duels.py), para animar cada saque al momento.
// El resultado que cuenta es el del servidor; si algún día no coinciden, manda el suyo.

export const SERVES = 5;
// Recibir (igual que en backend/duels.py): a cuánto del bote hay que tocar, lo que tarda en llegar cada saque (cada uno
// un poco más rápido) y lo que vale recibir o que el saque no entre.
export const RECEIVE_RADIUS = 0.12;
export const RECEIVE_POINTS = 2;
export const FAULT_POINTS = 1;
export const TIME_GRACE_MS = 150;
export const flightMs = (index) => Math.round(1500 * 0.93 ** index);

// ¿Llegó a tiempo y tocó lo bastante cerca de donde cayó el saque? `tap`: {x, depth, time} o null.
export function isReceived(shot, tap, index) {
  if (!tap || tap.time > flightMs(index) + TIME_GRACE_MS) return false;
  return Math.hypot(tap.x - shot.x, tap.depth - shot.depth) <= RECEIVE_RADIUS;
}

// Qué pasa con un saque que llega: "fault" (red o fuera), "received" o "ace" (cae sin que lo reciban).
export function judge(shot, tap, index) {
  if (!shot.points) return "fault";
  return isReceived(shot, tap, index) ? "received" : "ace";
}

// Dónde cae el balón en el campo contrario: x de 0 a 1 de lado a lado y depth de 0 (la red) a 1 (el fondo).
export function landing(aim, power, wind) {
  const x = -0.15 + aim * 1.3 + wind.x;
  const depth = -0.2 + power * 1.45 + wind.d;
  return { x: Math.round(x * 1e4) / 1e4, depth: Math.round(depth * 1e4) / 1e4 };
}

// Puntos según la zona: esquinas del fondo 3; fondo centro y bandas del medio 2; el resto 1; red o fuera 0.
export function pointsAt(x, depth) {
  if (depth < 0 || depth > 1 || x < 0 || x > 1) return 0;
  const column = Math.min(2, Math.floor(x * 3));
  const row = Math.min(2, Math.floor(depth * 3));
  const side = column !== 1;
  if (row === 2) return side ? 3 : 2;
  if (row === 1) return side ? 2 : 1;
  return 1;
}

// Qué pasó con un saque, para enseñarlo.
export function outcomeOf(x, depth) {
  if (depth < 0) return "Red";
  if (depth > 1 || x < 0 || x > 1) return "Fuera";
  return null;
}

// Los puntos de cada zona (filas de la red al fondo, columnas de izquierda a derecha), para pintarlas en la pista.
export const ZONE_POINTS = [0, 1, 2].map((row) => [0, 1, 2].map((column) => pointsAt((column + 0.5) / 3, (row + 0.5) / 3)));
