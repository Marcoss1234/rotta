// La cámara del duelo: cada momento tiene su plano y los cambios son suaves (todo en metros; nuestro campo es z > 0,
// el del rival z < 0, y la pizarra va de -5 a 5 de ancho y de -9,5 a 9,5 de largo).
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const smooth = (x) => {
  const v = clamp(x, 0, 1);
  return v * v * (3 - 2 * v);
};
const mix = (a, b, weight) => a.map((value, i) => value + (b[i] - value) * weight);
const shot = (position, target) => ({ position, target });
const blend = (a, b, weight) => shot(mix(a.position, b.position, weight), mix(a.target, b.target, weight));

export const INTRO_MS = 3200; // «tú contra él»
export const DOLLY_MS = 1700; // de ahí a detrás de quien saca
const INTRO_FROM = shot([4.9, 1.35, -2.2], [0, 1.2, 0]);
const INTRO_TO = shot([4.5, 1.5, -1.3], [0, 1.25, 0]);
const DOLLY_FROM = shot([-6, 6.4, 12.4], [0, 1.2, 3]); // dentro del pabellón (el suelo llega a 13 m)
// Al sacar (con quien saca en el centro de la pista, a ~2 m detrás de la línea): primero una cámara alta y cercana detrás de él, que
// lo enseña entero y cómo lanza el balón; al correr la batida sube y se abre para ver al jugador en lo alto y la pista de delante,
// que es donde se desliza el dedo; después sigue al balón. El suelo del pabellón llega a 13 m: la cámara no puede ir más atrás.
export const SERVE_CAM = shot([0, 4.6, 13.0], [0, 0.5, 9.5]);
export const SWIPE_CAM = shot([0, 3.9, 13.0], [0, 1.7, 4.0]);
export const PLAY_CAM = shot([0, 5.8, 12.9], [0, 0.4, -2.0]); // detrás de nuestro fondo: se ve todo el suelo para tocar
// Sobre el rival antes de que saque, desde nuestro lado de la red (una cámara que cruza la red se llena de red: blanco y negro).
const TOSS_CAM = shot([3.2, 2.7, 4.6], [-0.8, 1.4, -10]);

// La posición de un punto de la pizarra (de 0 a 1) en metros; la altura del balón la da el motor en unidades de pizarra (0,1 m).
export const worldOf = (element, height = 0) => [(element.x * 100 - 50) * 0.1, height * 0.1, (element.y * 190 - 95) * 0.1];

/**
 * Dónde está la cámara. `st`: ms desde que empezó este momento; `t`: ms de la jugada; `contact`: cuándo golpea el que
 * saca; `ball`: dónde está el balón (metros); `wall`: la hora, para un balanceo suave.
 */
function plannedCamera({ phase, mode, st = 0, t = 0, contact = 0, ball = null, wall = 0 }) {
  if (phase === "intro") return blend(INTRO_FROM, INTRO_TO, smooth(st / INTRO_MS));
  if (phase === "dolly") return blend(DOLLY_FROM, SERVE_CAM, smooth(st / DOLLY_MS));
  if (phase === "sending" || phase === "done") {
    const angle = -0.9 + st * 0.00032;
    return shot([Math.sin(angle) * 3.9, 1.65 + Math.sin(st / 1500) * 0.15, Math.cos(angle) * 3.9], [0, 1.25, 0]);
  }
  if (mode === "serve") {
    const sway = Math.sin(wall / 1800) * 0.1;
    const sways = (cam) => shot([cam.position[0] + sway, ...cam.position.slice(1)], cam.target);
    if (phase === "start") return sways(SERVE_CAM);
    // La carrerilla: la cámara pasa del plano cercano al que abarca el salto y la pista.
    if (phase === "runup") return blend(SERVE_CAM, SWIPE_CAM, smooth(t / Math.max(1, contact - 170)));
    if (phase === "swipe") return sways(SWIPE_CAM);
    // Sale el saque: la cámara sigue al balón desde detrás hasta donde cae.
    if (!ball) return SWIPE_CAM;
    const chase = shot([ball[0] * 0.6, 2.8 + Math.min(ball[1], 3) * 0.3, clamp(ball[2] + 6, 2.5, 13)], [ball[0], ball[1] * 0.8 + 0.3, ball[2] - 1.5]);
    return blend(SWIPE_CAM, chase, smooth(t / 700));
  }
  // Recibir: primero sobre el rival que va a sacar y, al golpear, se abre al plano de jugar.
  if (phase === "ready") return TOSS_CAM;
  return blend(TOSS_CAM, PLAY_CAM, smooth(t / Math.max(1, contact)));
}

// Lo que se manda a la cámara: si algún número no es válido (NaN por un dato raro), el plano de jugar (nunca una pantalla vacía).
export function cameraFor(args) {
  const camera = plannedCamera(args);
  return [...camera.position, ...camera.target].every(Number.isFinite) ? camera : PLAY_CAM;
}
