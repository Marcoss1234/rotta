import { buildPlay } from "@/app/boardPlanner.js";
import { actionDuration, contactTime, takeoffTime } from "@/app/boardRecording.js";
import { SERVE_RELEASE } from "@/app/components/board/Board3D.jsx";
import { flightNetTime } from "@/app/serveFlight.js";

// Las jugadas del duelo en 3D: cada saque y cada recepción es una jugada corta del motor de la pizarra (el mismo
// que usa la tienda), con nuestro campo abajo (y de 0,5 a 1) y el del rival arriba. Coordenadas de la pizarra, de 0 a 1.
export const SERVE_SPOT = { x: 0.5, y: 0.985 }; // donde despega al sacar: justo detrás de nuestro fondo, en el centro de la pista
// El balón se golpea delante de quien salta (un brazo estirado hacia delante, unos 0,6 m): lo lanza hacia ahí y lo sigue.
export const SERVE_CONTACT = { x: SERVE_SPOT.x + 0.045, y: SERVE_SPOT.y - 0.03 };
// De donde sale: unos 1,6 m más atrás (la cámara no puede ir más atrás de 13 m) (más allá de 1 vale: el suelo del pabellón llega hasta 13 m y la pizarra hasta 9,5).
export const SERVE_START = { x: 0.5, y: 1.06 };
export const HOME = { x: 0.5, y: 0.82 }; // donde espera quien recibe
// El rival saca igual que nosotros pero al otro lado de la pista (todo en espejo).
export const FAR_TAKEOFF = { x: 1 - SERVE_SPOT.x, y: 1 - SERVE_SPOT.y };
export const FAR_START = { x: 1 - SERVE_START.x, y: 1 - SERVE_START.y };
export const FAR_CONTACT = { x: FAR_TAKEOFF.x - 0.045, y: FAR_TAKEOFF.y + 0.03 };
export const IDLE_RIVAL = { x: 0.5, y: 0.2 }; // el rival esperando mientras sacas tú
const SETTER = { x: 0.62, y: 0.57 }; // adonde manda la recepción buena
const RUN_MS = 450;

const first = (name) => (name ?? "").split(" ")[0];
const token = (id, spot, name) => ({ id, type: "token", side: "home", player_id: id, label: "", name: first(name), x: spot.x, y: spot.y });
const ball = { id: "ball", type: "ball", x: 0.5, y: 0.5 };

// Del campo del que saca (x de 0 a 1 de lado a lado, depth de 0 en la red a 1 al fondo) a la pizarra: el campo de arriba
// al sacar nosotros (`drawX`, `drawY`) y, al recibir, el otro lado visto desde nuestro fondo (`recvX`, `recvY`).
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
export const drawX = (x) => (5 + x * 90) / 100;
export const drawY = (depth) => (95 - depth * 90) / 190;
export const recvX = (x) => drawX(1 - x);
export const recvY = (depth) => 1 - drawY(depth);
// Un saque que no entra: la red (se queda antes) o fuera (cae pasada la línea).
export const serveTarget = (shot) => ({ x: clamp(drawX(shot.x), 0.01, 0.99), y: shot.depth < 0 ? 0.52 : clamp(drawY(shot.depth), 0.01, 0.495) });
export const incomingTarget = (shot) => ({ x: clamp(recvX(shot.x), 0.01, 0.99), y: shot.depth < 0 ? 0.48 : clamp(recvY(shot.depth), 0.505, 0.99) });
// De un toque en el suelo (pizarra) al campo del que saca, que es lo que se manda al servidor.
export const tapToField = (spot) => {
  const y = clamp(spot.y, 0.52, 0.98);
  const x = clamp(spot.x, 0.04, 0.96);
  return { x: clamp(1 - (x * 100 - 5) / 90, 0, 1), depth: clamp((95 - (1 - y) * 190) / 90, 0, 1), board: { x, y } };
};

function finish(elements, steps) {
  const { recording, ballStart } = buildPlay(steps, elements, "ball");
  const points = recording.tracks.find((track) => track.id === "ball").points;
  return {
    elements: elements.map((element) => (element.id === "ball" ? { ...element, x: ballStart.x, y: ballStart.y } : element)),
    recording,
    // Cuándo golpea el que saca y cuándo cae el saque.
    contact: points[1][0],
    arrival: points[2][0],
  };
}

/** Cara a cara junto a la red (la pantalla de «tú contra él» y el final). Sin balón ni grabación. */
export function faceOffScene(names) {
  return { elements: [token("me", { x: 0.5, y: 0.555 }, names.me), token("rival", { x: 0.5, y: 0.445 }, names.rival)], recording: null, contact: 0, arrival: 0 };
}

/**
 * Saque en salto en potencia: quien saca empieza bien atrás, suelta el balón (que sube hacia delante, hacia el punto de golpeo)
 * y corre la batida hasta el despegue, justo detrás de la línea. `spots`: de dónde sale, dónde despega y dónde golpea.
 */
function withApproach(base, id, spots) {
  const begin = base.recording.actions.find((item) => item.id === id).t;
  const takeoffAt = Math.round(begin + takeoffTime("saque"));
  const release = Math.round(begin + SERVE_RELEASE * actionDuration("saque"));
  const run = { id, points: [[0, spots.start.x, spots.start.y], [release, spots.start.x, spots.start.y], [takeoffAt, spots.takeoff.x, spots.takeoff.y]] };
  // El saque sale desde el punto de golpeo, delante de quien salta (no desde su cintura).
  const ballTrack = base.recording.tracks.find((track) => track.id === "ball");
  const heldBall = { ...ballTrack, points: ballTrack.points.map((point, index) => (index < 2 ? [point[0], spots.contact.x, spots.contact.y] : point)) };
  const others = base.recording.tracks.filter((track) => track.id !== id && track.id !== "ball");
  return { ...base, recording: { ...base.recording, tracks: [heldBall, run, ...others] }, release, runId: id, spots };
}

/** Yo saco: `target` es dónde cae (pizarra). */
export function serveScene(target, names, fx = {}) {
  const elements = [token("me", SERVE_SPOT, names.me), token("rival", IDLE_RIVAL, names.rival), { ...ball }];
  // Con la física nueva (`fx.flight`) el vuelo ya está calculado: dura lo que dice y el balón sigue sus puntos (ver serveFlight.js).
  const base = finish(elements, [{ playerId: "me", action: "saque", target, ...(fx.flight ? { flightMs: fx.flight.ms } : {}) }]);
  const scene = { ...withApproach(base, "me", { start: SERVE_START, takeoff: SERVE_SPOT, contact: SERVE_CONTACT }), fx, flight: fx.flight ?? null };
  if (fx.flight) return { ...scene, cut: Math.round(scene.contact + Math.min(flightNetTime(fx.flight), 0.9 * (scene.arrival - scene.contact)) - 40) };
  // La jugada se corta justo antes de que el balón pase la red: lo que pase después depende de si el otro lo recibe.
  const ballPoints = scene.recording.tracks.find((track) => track.id === "ball").points;
  const [start, end] = [ballPoints[1], ballPoints[2]];
  const crossing = end[2] < 0.5 ? (start[2] - 0.5) / (start[2] - end[2]) : 1;
  return { ...scene, cut: Math.round(scene.contact + Math.min(crossing, 0.9) * (scene.arrival - scene.contact) - 40) };
}

/**
 * El rival saca y cae en `landing`. Con `reaction` ({ at, spot, received }) yo corro desde el momento del toque
 * hasta donde he tocado: si lo he recibido, juego el balón (recepción al colocador); si no, me tiro y no llego.
 */
export function incomingScene(landing, names, reaction = null, fx = {}) {
  const elements = [token("rival", FAR_TAKEOFF, names.rival), token("me", HOME, names.me), { ...ball }];
  const steps = [{ playerId: "rival", action: "saque", target: landing, ...(fx.flight ? { flightMs: fx.flight.ms } : {}) }];
  if (reaction?.received) steps.push({ playerId: "me", action: "recepcion", target: SETTER });
  const scene = { ...withApproach(finish(elements, steps), "rival", { start: FAR_START, takeoff: FAR_TAKEOFF, contact: FAR_CONTACT }), fx, flight: fx.flight ?? null };
  if (!reaction) return scene;
  const action = reaction.received ? "recepcion" : "defensa";
  const actionStart = scene.arrival - contactTime(action);
  const runEnd = Math.round(Math.max(reaction.at + 150, Math.min(reaction.at + RUN_MS, actionStart)));
  const dest = reaction.received ? landing : reaction.spot;
  const run = { id: "me", points: [[0, HOME.x, HOME.y], [Math.round(reaction.at), HOME.x, HOME.y], [runEnd, dest.x, dest.y]] };
  const actions = reaction.received ? scene.recording.actions : [...scene.recording.actions, { id: "me", t: Math.max(0, Math.round(actionStart)), action }];
  return {
    ...scene,
    recording: { ...scene.recording, tracks: [...scene.recording.tracks.filter((track) => track.id !== "me"), run], actions },
  };
}

// Dónde sostiene el balón: 0,12 m a la izquierda y 0,38 m hacia delante (en la pizarra: 10 m de ancho y 19 de largo).
const HOLD_SIDE = 0.012;
const HOLD_FORWARD = 0.02;
// Dónde está el balón antes del golpe en un saque con carrerilla: en la mano de quien saca hasta que lo suelta y después sube
// hacia el punto de golpeo (la altura la da el motor). Después del golpe manda la grabación.
export function serveBallSpot(scene, time) {
  const runner = scene.recording.tracks.find((track) => track.id === scene.runId).points;
  const { contact: contactSpot } = scene.spots;
  // El balón va en la mano izquierda, delante del cuerpo y algo a la izquierda (serveReady): para quien mira a la red (nosotros), un poco
  // a la izquierda del dibujo y hacia la red; el rival mira al revés.
  const mine = scene.runId !== "rival";
  const hold = { x: mine ? -HOLD_SIDE : HOLD_SIDE, y: mine ? -HOLD_FORWARD : HOLD_FORWARD };
  const hand = (at) => {
    const next = runner.findIndex((point) => point[0] >= at);
    if (next <= 0) return { x: runner[0][1] + hold.x, y: runner[0][2] + hold.y };
    const [t0, x0, y0] = runner[next - 1];
    const [t1, x1, y1] = runner[next];
    const f = t1 === t0 ? 1 : Math.min(1, Math.max(0, (at - t0) / (t1 - t0)));
    return { x: x0 + (x1 - x0) * f + hold.x, y: y0 + (y1 - y0) * f + hold.y };
  };
  if (time >= scene.contact) return null;
  if (time <= scene.release) return hand(time);
  // Lo lanza hacia delante y arriba: sale rápido hacia el punto de golpeo (se frena al llegar) y quien saca corre detrás de él.
  const from = hand(scene.release);
  const f = Math.min(1, (time - scene.release) / Math.max(1, scene.contact - scene.release));
  const ahead = 1 - (1 - f) ** 2.2;
  return { x: from.x + (contactSpot.x - from.x) * ahead, y: from.y + (contactSpot.y - from.y) * ahead };
}

// El efecto del saque en el aire: el balón se abulta hacia el lado de la curva y vuelve a la línea al caer; el flotante tiembla.
// Devuelve cuánto se desvía en x (pizarra) en ese momento, o 0 antes del golpe y después de llegar.
// Lo que se desvía a un lado el balón con una curva dibujada al máximo (en la pizarra: 0,4 de ancho = 4 m: exagerado a propósito, que mole). Una curva del 12 % de la longitud del trazo ya cuenta como máxima.
export const PATH_REACH = 0.4;
// El trazo suavizado una vez (cada punto mezclado con sus vecinos; los extremos siguen en 0): quita los giros bruscos de una S o de un
// arco muy cerrado y deja la curva continua. (Medido: una S pasa de girar 16,5° cada 20 ms a 6,9°, y el arco conserva casi 3,8 m de desvío.)
function blurPath(path) {
  return path.map((v, i) => (i === 0 || i === path.length - 1 ? 0 : 0.25 * path[i - 1] + 0.5 * v + 0.25 * path[i + 1]));
}
// Interpolación suave (Catmull-Rom) por los puntos del trazo: la curva del balón es continua, sin esquinas ni cambios bruscos.
function smoothPath(path, f) {
  const n = path.length - 1;
  const at = Math.min(n, Math.max(0, f * n));
  const i = Math.min(n - 1, Math.floor(at));
  const u = at - i;
  const p0 = path[Math.max(0, i - 1)];
  const p1 = path[i];
  const p2 = path[i + 1];
  const p3 = path[Math.min(n, i + 2)];
  return 0.5 * (2 * p1 + (p2 - p0) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (3 * p1 - p0 - 3 * p2 + p3) * u * u * u);
}
export function flightOffset(scene, time) {
  const { curve = 0, kind = "power", path = null } = scene.fx ?? {};
  if (time <= scene.contact || time >= scene.arrival) return 0;
  const f = (time - scene.contact) / Math.max(1, scene.arrival - scene.contact);
  const side = scene.runId === "rival" ? -1 : 1; // el rival mira al revés: su derecha es nuestra izquierda
  // Si hay trazo del dedo, el balón se desvía siguiendo su forma (hasta PATH_REACH, 4 m, con la curva más fuerte que se puede dibujar); si no, un arco sencillo del lado del efecto.
  let bulge;
  if (Array.isArray(path) && path.length > 1) {
    bulge = smoothPath(blurPath(path), f) * PATH_REACH;
  } else {
    bulge = curve * 0.05 * Math.sin(Math.PI * f);
  }
  const wobble = kind === "float" ? 0.012 * Math.sin(f * 22) * Math.sin(Math.PI * Math.min(1, f * 1.15)) : 0;
  return side * (bulge + wobble);
}

// Recibir arrastrando: el jugador va pegado al dedo, a la misma velocidad que lo mueves (sin límite de velocidad: por muy rápido que
// vayas, te sigue). Solo se suaviza un instante (35 ms) para que los pasos no den saltos en la pantalla.
export const FOLLOW_MS = 35;
/** Un paso de `ms` ms: `state` = { pos (pizarra, de 0 a 1), vel (m/s, solo para la animación) }; sin `target` se queda donde está. */
export function follow(state, target, ms) {
  if (!target) return { pos: state.pos, vel: { x: 0, y: 0 } };
  const k = 1 - Math.exp(-Math.max(0, ms) / FOLLOW_MS);
  const pos = { x: state.pos.x + (target.x - state.pos.x) * k, y: state.pos.y + (target.y - state.pos.y) * k };
  const dt = Math.max(1, ms) / 1000;
  return { pos, vel: { x: ((pos.x - state.pos.x) * 10) / dt, y: ((pos.y - state.pos.y) * 19) / dt } };
}

// El rectángulo de recepción que lleva el dedo (en la pizarra, medio ancho y medio largo): lo que mide en el campo del que saca
// (RECEIVE_HALF_*) pasado a la pizarra (el ancho del campo es 0,9 de la pizarra; el largo, 90/190).
export const receiveBox = (kind = "power") => {
  const scale = kind === "float" ? 0.8 : 1;
  return { halfX: 0.09 * 0.9 * scale, halfY: (0.06 * 90) / 190 * scale };
};
