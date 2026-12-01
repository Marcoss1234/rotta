// El vuelo del saque con la física nueva, para la pantalla: del gesto al saque que se manda y, al revés, del vuelo guardado al balón.
// Solo se usa si el duelo trae `sim` (los ajustes con los que se creó); sin él, todo sigue como antes (landing en duels.js).
import { START, flightAt, simulateServe } from "@/app/serveSim.js";

const FIG = 1.75 / 24;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** El saque que se manda al servidor a partir del gesto (`analyzeSwipe`): `power` es lo lejos que cae, según el modo (largo del trazo o velocidad). */
export function simShot(raw, sim) {
  const params = raw.params ?? {};
  const power = sim.depth === "speed" ? (params.depthBySpeed ?? raw.power) : (params.depthByLength ?? raw.power);
  const shot = { aim: raw.aim, power: clamp(power, 0, 1), curve: raw.curve, kind: raw.kind, vel: clamp(params.flatness ?? raw.power, 0, 1) };
  if (raw.path) shot.path = raw.path;
  if (raw.kind === "power" && Number.isFinite(params.topspin)) shot.top = clamp(params.topspin, 0, 1);
  return shot;
}

/** El saque completo: lo que se manda más dónde cae (con el vuelo calculado igual que en el servidor). */
export function flownShot(raw, wind, sim) {
  const shot = simShot(raw, sim);
  const flight = simulateServe(shot, wind, wind?.sd ?? 0, sim);
  return { ...shot, x: flight.land.x, depth: flight.land.depth, flight };
}

// Los ejes del vuelo (m, desde quien saca) a la pizarra: quien saca desde abajo (nosotros) o desde arriba (el rival, en espejo).
const board = (point, mine) => (mine ? { x: (point.u + 5) / 10, y: (9.5 - point.s) / 19 } : { x: (5 - point.u) / 10, y: (9.5 + point.s) / 19 });
// La altura de pizarra que da en el motor esa altura en metros (la inversa de la que usa Viewer3D).
const boardHeight = (meters) => ((meters + 0.11) / FIG) * 1.3 - 2;

/** Dónde está el balón en `time` de la jugada ({x, y, h} de pizarra), o null si no está en vuelo. */
export function flightBall(scene, time) {
  const flight = scene.flight;
  if (!flight || time < scene.contact || time > scene.arrival) return null;
  const at = flightAt(flight, time - scene.contact);
  return { ...board(at, scene.runId !== "rival"), h: boardHeight(at.h) };
}

/** Cuánto tarda el balón en llegar a la red (ms desde el golpe): para cortar la jugada justo antes. */
export function flightNetTime(flight) {
  const next = flight.k.findIndex((p) => p[2] >= 0);
  if (next <= 0) return flight.ms;
  const [t0, , s0] = flight.k[next - 1];
  const [t1, , s1] = flight.k[next];
  return t0 + ((t1 - t0) * (0 - s0)) / Math.max(1, s1 - s0);
}

export { START };
