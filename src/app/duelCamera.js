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
export const SWIPE_CAM = shot([0, 5.9, 13.0], [0, 1.7, 4.0]);
// Durante la batida: la cámara se queda detrás y mira al punto medio entre quien saca y el balón (los dos dentro de la imagen).
const RISE_MS = 520; // lo que tarda en subir la cámara para dejar el balón abajo, justo antes del golpe
const ANIM_POSITION = [0, 5.0, 13.0];
function animShot(subject, ball) {
  if (!subject || !ball || ![...subject, ...ball].every(Number.isFinite)) return SERVE_CAM;
  const [x, y, z] = ANIM_POSITION;
  const lookY = (subject[1] + ball[1]) / 2;
  const lookZ = (subject[2] + ball[2]) / 2;
  // Nunca mira por encima del horizonte (el visor lo recolocaría).
  const lowest = y - Math.tan((4 * Math.PI) / 180) * Math.max(1, z - lookZ);
  return shot([x, y, z], [0, Math.min(lookY, lowest), lookZ]);
}
// Con el tiempo parado en el golpe, la cámara apunta algo por encima del balón para que el balón quede en la parte baja de la pantalla
// (a un 60-65 % de su altura, con quien saca aún a la vista): arriba queda sitio para trazar la línea con el dedo. Para eso la cámara sube a 5,9 m justo en el impacto: con el balón a ~3 m de altura, más abajo no podría dejarlo abajo sin mirar hacia arriba.
const SWIPE_DISTANCE = 9;
const BALL_BELOW_CENTER = (9.5 * Math.PI) / 180; // cuánto por debajo del centro de la imagen queda el balón (con la lente vertical de 68° del móvil)
export function swipeShot(ball) {
  if (!ball || !ball.every(Number.isFinite)) return SWIPE_CAM;
  const [x, y, z] = SWIPE_CAM.position;
  const behind = z - ball[2];
  if (behind < 1) return SWIPE_CAM;
  const pitchToBall = Math.atan2(y - ball[1], behind); // hacia abajo
  // Mira más arriba que el balón, pero nunca hacia arriba del todo: el visor no admite una cámara que mire por encima del horizonte
  // (la recoloca, y el balón sale donde no toca).
  const pitch = Math.max((3 * Math.PI) / 180, pitchToBall - BALL_BELOW_CENTER);
  return shot([x, y, z], [0, y - Math.tan(pitch) * SWIPE_DISTANCE, z - SWIPE_DISTANCE]);
}
export const PLAY_CAM = shot([0, 5.8, 12.9], [0, 0.4, -2.0]); // detrás de nuestro fondo: se ve todo el suelo para tocar
// Sobre el rival antes de que saque, desde nuestro lado de la red (una cámara que cruza la red se llena de red: blanco y negro).
const TOSS_CAM = shot([3.2, 2.7, 4.6], [-0.8, 1.4, -10]);

// La posición de un punto de la pizarra (de 0 a 1) en metros, a la altura `meters` del suelo.
export const worldOf = (element, meters = 0) => [(element.x * 100 - 50) * 0.1, meters, (element.y * 190 - 95) * 0.1];
// El balón: el motor da su altura en unidades de pizarra y el visor la pasa a metros con esta cuenta (la misma que Viewer3D): no es «×0,1».
const FIG = 1.75 / 24;
export const BALL_RADIUS = 0.16;
export const ballMeters = (units, scale = 1) => BALL_RADIUS * scale + Math.max(0, ((units + 2) / 1.3) * FIG - 0.11);
export const ballWorldOf = (element, units = 0, scale = 1) => worldOf(element, ballMeters(units, scale));

/**
 * Dónde está la cámara. `st`: ms desde que empezó este momento; `t`: ms de la jugada; `contact`: cuándo golpea el que
 * saca; `ball`: dónde está el balón y `subject`: dónde está quien saca (metros); `wall`: la hora, para un balanceo suave.
 */
function plannedCamera({ phase, mode, st = 0, t = 0, contact = 0, ball = null, subject = null, wall = 0 }) {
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
    if (phase === "runup") {
      // Casi toda la carrerilla: un plano que enseña a quien saca y el balón lanzado (la animación se ve entera); en el último instante
      // sube la cámara y el balón queda abajo, con sitio para trazar.
      const freeze = Math.max(1, contact - 170);
      const base = blend(SERVE_CAM, animShot(subject, ball), smooth(t / (freeze * 0.3)));
      return blend(base, swipeShot(ball), smooth((t - (freeze - RISE_MS)) / RISE_MS));
    }
    if (phase === "swipe") return sways(swipeShot(ball));
    // Sale el saque: la cámara sigue al balón desde detrás hasta donde cae.
    if (!ball) return swipeShot(null);
    const chase = shot([ball[0] * 0.6, 2.8 + Math.min(ball[1], 3) * 0.3, clamp(ball[2] + 6, 2.5, 13)], [ball[0], ball[1] * 0.8 + 0.3, ball[2] - 1.5]);
    return blend(swipeShot(ball), chase, smooth(t / 700));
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
