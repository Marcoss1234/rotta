import { buildPlay } from "@/app/boardPlanner.js";
import { actionDuration, contactTime, takeoffTime } from "@/app/boardRecording.js";
import { SERVE_RELEASE } from "@/app/components/board/Board3D.jsx";
import { ballAt, mirror } from "@/app/serveLine.js";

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

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
// La altura del balón en el motor (unidades de la pizarra) a partir de metros (la inversa de la cuenta de Viewer3D).
const FIG = 1.75 / 24;
export const boardHeight = (meters) => ((meters + 0.11) / FIG) * 1.3 - 2;
const DEFAULT_LAND = { x: 0.5, y: 0.25 }; // antes de sacar: hacia dónde mira el saque de muestra (fondo del campo del rival)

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

/** Yo saco. Sin `shot`, el saque de muestra (para ver la carrerilla); con `shot` (de serveLine.js), el de verdad: dura lo que dice
 * y el balón sigue su línea. */
export function serveScene(names, shot = null) {
  const elements = [token("me", SERVE_SPOT, names.me), token("rival", IDLE_RIVAL, names.rival), { ...ball }];
  const target = shot ? shot.land : DEFAULT_LAND;
  const base = finish(elements, [{ playerId: "me", action: "saque", target, ...(shot ? { flightMs: shot.ms } : {}) }]);
  return { ...withApproach(base, "me", { start: SERVE_START, takeoff: SERVE_SPOT, contact: SERVE_CONTACT }), shot, mine: true };
}

/**
 * El rival saca (`shot` visto desde su campo, como lo calcula serveLine.js; aquí se pone en espejo). Sin `shot`, el rival esperando con
 * el balón. Con `reaction` ({ at, spot, received }) yo corro desde ese momento hasta `spot`: si lo he recibido, juego el balón
 * (recepción al colocador); si no, me tiro y no llego.
 */
export function incomingScene(names, shot = null, reaction = null) {
  const elements = [token("rival", FAR_TAKEOFF, names.rival), token("me", HOME, names.me), { ...ball }];
  const landing = shot ? mirror(shot.land) : mirror(DEFAULT_LAND);
  const steps = [{ playerId: "rival", action: "saque", target: landing, ...(shot ? { flightMs: shot.ms } : {}) }];
  if (reaction?.received) steps.push({ playerId: "me", action: "recepcion", target: SETTER });
  const scene = { ...withApproach(finish(elements, steps), "rival", { start: FAR_START, takeoff: FAR_TAKEOFF, contact: FAR_CONTACT }), shot, mine: false };
  if (!reaction) return scene;
  const action = reaction.received ? "recepcion" : "defensa";
  const actionStart = scene.arrival - contactTime(action);
  const runEnd = Math.round(Math.max(reaction.at + 150, Math.min(reaction.at + RUN_MS, actionStart)));
  const from = reaction.from ?? HOME;
  const dest = reaction.spot;
  const run = { id: "me", points: [[0, from.x, from.y], [Math.round(reaction.at), from.x, from.y], [runEnd, dest.x, dest.y]] };
  const actions = reaction.received ? scene.recording.actions : [...scene.recording.actions, { id: "me", t: Math.max(0, Math.round(actionStart)), action }];
  return {
    ...scene,
    recording: { ...scene.recording, tracks: [...scene.recording.tracks.filter((track) => track.id !== "me"), run], actions },
  };
}

/** Dónde va el balón en `time` de la jugada mientras vuela ({ x, y } de la pizarra y `h` en metros), o null si no está volando. */
export function flightSpot(scene, time) {
  if (!scene.shot || time < scene.contact || time > scene.arrival) return null;
  const spot = ballAt(scene.shot, time - scene.contact);
  return scene.mine ? spot : mirror(spot);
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

// Recibir: el jugador va pegado al dedo, al 100 % (pedido por Marcos): está siempre justo donde tienes el dedo, sin límite de velocidad.
/** Un paso de `ms` ms: `state` = { pos (pizarra, de 0 a 1), vel (m/s, solo para la animación) }; sin `target` se queda donde está. */
export function follow(state, target, ms) {
  if (!target) return { pos: state.pos, vel: { x: 0, y: 0 } };
  const pos = { x: clamp(target.x, 0.02, 0.98), y: clamp(target.y, 0.5, 0.99) };
  const dt = Math.max(1, ms) / 1000;
  return { pos, vel: { x: ((pos.x - state.pos.x) * 10) / dt, y: ((pos.y - state.pos.y) * 19) / dt } };
}

// Recibir (pedido por Marcos): donde va a caer el balón aparece un círculo que se cierra mientras baja. Hay que tener a tu jugador DENTRO
// del círculo (RECEIVE_RADIUS m del sitio donde cae) y SOLTAR el dedo justo cuando el círculo se cierra (cuando llega el balón). Igual que
// backend/duels.py. El círculo encoge ante un saque al límite y ante uno en llamas.
export const RECEIVE_RADIUS = 0.85;
// Hay que tener los pies del jugador ENTEROS dentro del círculo (la marca de los pies, PLAYER_RADIUS m): si asoma un poco, se te va.
export const PLAYER_RADIUS = 0.35;
// Margen (m) para que no se escape una recepción por centímetros (el dedo, el redondeo, un fotograma de retraso). Con el círculo pequeño
// los pies enteros casi no caben, así que al menos vale tener el centro en la mitad de dentro del círculo. Igual que `receive_reach` (duels.py).
export const RECEIVE_TOLERANCE = 0.15;
/** Lo lejos (m) del bote que puede estar el centro de mi jugador para recibir, con el círculo a `scale`. */
export const receiveReach = (scale = 1) => {
  const radius = RECEIVE_RADIUS * scale;
  return Math.max(radius - PLAYER_RADIUS, radius * 0.5) + RECEIVE_TOLERANCE;
};
/** ¿Está mi jugador (en `pos`) dentro del círculo de `land` (con el margen)? */
export const insideCircle = (land, pos, scale = 1) => Boolean(pos) && metersBetween(land, pos) <= receiveReach(scale);
export const CIRCLE_MS = 700; // el círculo solo sale en los últimos 0,7 s (pedido por Marcos: «demasiado fácil»)
export const EDGE_SCALE = 0.75;
export const FIRE_SCALE = 0.75;
export const MIN_SCALE = 0.6;
/** Lo que mide el círculo ante este saque (1 = normal). `shot` de serveLine.js (con `edge` y `fire`). */
// (y por cómo sacó el otro: `size`, lo grande que le deja el círculo según lo que tardó en dibujar y el efecto; ver `circleSize`)
export const receiveScale = (shot) => Math.max(MIN_SCALE, (shot?.edge ? EDGE_SCALE : 1) * (shot?.fire ? FIRE_SCALE : 1)) * (shot?.size ?? 1);
// Soltar el dedo: a ±PERFECT_MS de que llegue el balón, «perfect» (recepción perfecta: tu siguiente saque, en llamas); a ±GOOD_MS,
// «good» (recibes); antes, «early»; después o sin soltar, «late» (se te va). Soltar antes de TAP_OPEN_MS no cuenta (solo te paras).
export const PERFECT_MS = 90;
export const GOOD_MS = 220;
export const TAP_OPEN_MS = 450;
/** El clic según cuánto antes (negativo) o después de que llegue el balón se hizo (ms de la jugada). */
export const timingOf = (offsetMs) =>
  Math.abs(offsetMs) <= PERFECT_MS ? "perfect" : Math.abs(offsetMs) <= GOOD_MS ? "good" : offsetMs < 0 ? "early" : "late";
/** Metros entre dos puntos de la pizarra. */
export const metersBetween = (a, b) => Math.hypot((a.x - b.x) * 10, (a.y - b.y) * 19);
/** La recepción con mi jugador en `pos`, el balón cayendo en `land` (los dos en mi campo), el círculo a `scale` y el clic `timing`:
 * «perfect», «received» o «ace». */
export function judgeReception(land, pos, scale = 1, timing = "late") {
  if (!insideCircle(land, pos, scale)) return "ace";
  if (timing === "perfect") return "perfect";
  return timing === "good" ? "received" : "ace";
}
