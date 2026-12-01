// El saque del duelo: el balón va por la línea que dibujas sobre la pista y cae justo donde levantas el dedo.
//
// La línea se dibuja con el dedo sobre la pantalla y el visor la pasa al suelo (cada punto, dónde toca el suelo de la pista).
// Esa línea en el suelo es el recorrido del balón visto desde arriba: sale del punto de golpeo, sigue tu curva y cae al final.
// La velocidad del dedo da la fuerza: rápido = saque tenso y corto de tiempo; lento = bombeado. Siempre pasa la red si la línea
// acaba al otro lado (si hace falta, el balón sube un poco más). Sin viento ni azar: lo que dibujas es lo que pasa, y los dos
// móviles calculan exactamente el mismo vuelo con los mismos datos (`points` y `speed`, que es lo único que viaja).
//
// Coordenadas de la pizarra (de 0 a 1; 10 m de ancho y 19 m de largo), vistas desde quien saca: su campo abajo (y > 0,5), el del
// rival arriba (y < 0,5), la red en y = 0,5. Quien recibe lo ve en espejo (`mirror`).

export const G = 9.81;
export const NET_Y = 0.5;
export const NET_TOP = 2.43; // altura de la red (m)
export const NET_CLEAR = NET_TOP + 0.35; // el balón pasa la red con al menos esto (m)
export const H0 = 2.11; // altura del balón al golpearlo (m, sin el radio: la misma cuenta que el motor 3D), medida en la animación del saque
// Las líneas del campo en la pizarra: 9 m de ancho (de 0,5 a 9,5 de 10) y 9 m a cada lado de la red (0,5 m de margen al fondo).
export const COURT = { left: 0.05, right: 0.95, far: 0.5 / 19, near: NET_Y };
const BALL_ON_LINE = { x: 0.11 / 10, y: 0.11 / 19 }; // el balón que pisa la línea es buena (radio del balón)
// Fuerza: velocidad del balón por el suelo (m/s) y cuánto «baja» el balón (efecto de arriba) según la velocidad del dedo (0 a 1).
export const SPEED_MIN = 11;
export const SPEED_MAX = 24;
const TOPSPIN = 1.5; // con el dedo a tope, el balón cae como con 2,5 veces la gravedad (saque tenso que baja de golpe)
export const APEX_MAX = 6.5; // lo más alto que sube el balón (m): un saque bombeado no se va al techo
export const MIN_MS = 550;
export const MAX_MS = 2600;
const STEPS = 48; // puntos del recorrido del balón (repartidos por la línea, sin cambiar su forma)
export const MAX_POINTS = 64; // lo que se manda de la línea como mucho

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const round4 = (value) => Math.round(value * 1e4) / 1e4;
const meters = (a, b) => Math.hypot((b.x - a.x) * 10, (b.y - a.y) * 19);

/** El trazo en el suelo, limpio y corto para mandarlo: sin puntos repetidos ni raros y como mucho MAX_POINTS (repartidos). */
export function packLine(points) {
  const clean = [];
  for (const point of points ?? []) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const spot = { x: round4(clamp(point.x, -0.5, 1.5)), y: round4(clamp(point.y, -0.5, 1.5)) };
    const last = clean.at(-1);
    if (!last || meters(last, spot) > 0.05) clean.push(spot);
  }
  if (clean.length <= MAX_POINTS) return clean;
  const picked = [];
  for (let i = 0; i < MAX_POINTS; i += 1) picked.push(clean[Math.round((i * (clean.length - 1)) / (MAX_POINTS - 1))]);
  return picked;
}

// Repartir la línea en `n` puntos a la misma distancia (por la longitud del recorrido).
function resample(points, n) {
  const lengths = [0];
  for (let i = 1; i < points.length; i += 1) lengths.push(lengths[i - 1] + meters(points[i - 1], points[i]));
  const total = lengths.at(-1);
  if (total <= 0) return Array.from({ length: n }, () => ({ ...points[0] }));
  const out = [];
  let j = 1;
  for (let i = 0; i < n; i += 1) {
    const want = (total * i) / (n - 1);
    while (j < points.length - 1 && lengths[j] < want) j += 1;
    const span = lengths[j] - lengths[j - 1] || 1;
    const f = clamp((want - lengths[j - 1]) / span, 0, 1);
    out.push({ x: points[j - 1].x + (points[j].x - points[j - 1].x) * f, y: points[j - 1].y + (points[j].y - points[j - 1].y) * f });
  }
  return out;
}

// La línea se dibuja EN VIVO con sus límites (pedido por Marcos: «la línea que ves es la que se pone»; nada se recoloca después):
// - empieza en el balón y solo crece hacia delante: cada punto nuevo tiene que estar más lejos del balón que el anterior (ir hacia atrás o
//   hacer un rosco no la mueve);
// - hasta dónde llega depende de lo rápido que mueves el dedo (la velocidad media del trazo, `strokeLevel`): de REACH_MIN m a
//   REACH_MAX m. Si te pasas, la línea se para en el tope (si frenas, el tope baja: lo dibujado se queda, pero ya no crece).
export const REACH_MIN = 9.5;
export const REACH_MAX = 21;
export const reachFor = (level) => REACH_MIN + (REACH_MAX - REACH_MIN) * clamp(level, 0, 1);
const STEP_MIN = 0.35; // m entre dos puntos de la línea
// El efecto (pedido por Marcos: «quita el efecto tan dramático»): un solo efecto por saque. En cuanto la línea gira hacia un lado más de
// SPIN_SETTLE, ya no puede girar hacia el otro (sigue recta), y en total gira como mucho MAX_TURN (un cuarto de vuelta): luego, recta.
export const MAX_TURN = (120 * Math.PI) / 180; // pedido por Marcos: «que le puedas dar más efecto»
const SPIN_SETTLE = (10 * Math.PI) / 180;
const BACKWARDS = (100 * Math.PI) / 180;
const wrapAngle = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));
const headingOf = (a, b) => Math.atan2((b.y - a.y) * 19, (b.x - a.x) * 10);
// El efecto se mide desde que el dedo ha recorrido LAUNCH m: el primer tramo (del balón a donde empezó el dedo, que casi nunca está justo
// encima del balón) sale torcido y no cuenta. La dirección de salida es la del dedo en ese primer trozo.
const LAUNCH = 1.5;
const launchIndex = (line) => (line.length < 2 ? -1 : line.findIndex((spot, i) => i > 1 && meters(line[1], spot) >= LAUNCH));
/** Cuánto ha girado ya la línea desde la salida (radianes, con signo) y hacia dónde va su último tramo. */
function spinState(line) {
  const at = launchIndex(line);
  if (at < 0) return null;
  let heading = headingOf(line[1], line[at]); // tu dirección: desde donde empezó el dedo
  let turn = 0;
  for (let i = at + 1; i < line.length; i += 1) {
    const next = headingOf(line[i - 1], line[i]);
    turn += wrapAngle(next - heading);
    heading = next;
  }
  return { turn, heading };
}
/** Cuánto ha girado ya la línea (radianes, con signo). */
export const lineTurn = (line) => spinState(line)?.turn ?? 0;
// Contra el «flick» (doblar la línea de golpe al final): la línea gira como mucho TURN_PER_METER por cada metro que avanza (90° necesitan
// 6 m de curva). Y siempre hacia delante: como mucho FORWARD_CONE a un lado de la dirección recta hacia la red.
export const TURN_PER_METER = (22 * Math.PI) / 180;
export const FORWARD_CONE = (65 * Math.PI) / 180;
export const SPIN_FADE = 16;
const FORWARD = -Math.PI / 2; // hacia la red (y menor)
// El punto nuevo, girado si hace falta para respetar el efecto: mismo largo de tramo, con el giro permitido.
function spinLimited(line, point) {
  const last = line.at(-1);
  const length = meters(last, point);
  if (length < 1e-6) return point;
  const wanted = headingOf(last, point);
  let heading = wanted;
  const state = spinState(line);
  if (state) {
    const turned = state.turn;
    const want = wrapAngle(wanted - state.heading);
    if (Math.abs(want) > BACKWARDS) return null; // el dedo va hacia atrás: no cuenta
    let allowed = want;
    // Ya hay efecto hacia un lado: hacia el otro, nada.
    if (Math.abs(turned) > SPIN_SETTLE && Math.sign(want) !== Math.sign(turned)) allowed = 0;
    // Curva poco a poco (no más de TURN_PER_METER por metro) y cada vez menos según se aleja del balón: a SPIN_FADE m ya no gira. El
    // efecto sale del golpe; no se puede inventar al final de la línea.
    const fade = Math.max(0, 1 - meters(line[0], last) / SPIN_FADE);
    const step = TURN_PER_METER * length * fade;
    allowed = clamp(allowed, -step, step);
    // Sin pasar del giro total.
    const total = turned + allowed;
    if (Math.abs(total) > MAX_TURN) allowed = Math.sign(total) * MAX_TURN - turned;
    heading = state.heading + allowed;
  }
  // Siempre hacia delante.
  const off = wrapAngle(heading - FORWARD);
  if (Math.abs(off) > FORWARD_CONE) heading = FORWARD + Math.sign(off) * FORWARD_CONE;
  if (Math.abs(wrapAngle(heading - wanted)) < 1e-9) return point;
  return { x: last.x + (Math.cos(heading) * length) / 10, y: last.y + (Math.sin(heading) * length) / 19 };
}

/** La línea con un punto más del dedo (`point`, en el suelo), con lo rápido que vas (`level`, de 0 a 1). Devuelve la misma si no crece. */
export function extendLine(line, point, level) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return line;
  // Lo que queda por detrás del balón (hacia tu fondo) no cuenta: la línea empieza cuando el dedo pasa por delante.
  if (point.y > line[0].y - 0.01) return line;
  point = spinLimited(line, point);
  if (!point) return line;
  const start = line[0];
  const last = line.at(-1);
  const reach = reachFor(level);
  const lastDistance = meters(start, last);
  const distance = meters(start, point);
  if (distance <= lastDistance + 0.1 || lastDistance >= reach - 0.01) return line;
  let next = point;
  if (distance > reach) {
    // Hasta el tope, por el camino del dedo.
    let low = 0;
    let high = 1;
    for (let i = 0; i < 24; i += 1) {
      const mid = (low + high) / 2;
      const spot = { x: last.x + (point.x - last.x) * mid, y: last.y + (point.y - last.y) * mid };
      if (meters(start, spot) > reach) high = mid;
      else low = mid;
    }
    next = { x: last.x + (point.x - last.x) * low, y: last.y + (point.y - last.y) * low };
  }
  if (meters(last, next) < STEP_MIN && meters(start, next) < reach - 0.01) return line;
  return [...line, { x: round4(next.x), y: round4(next.y) }];
}

// El círculo del que recibe según cómo sacas (idea de Marcos): cuanto más tardas en dibujar y más efecto le das, más grande. Una recta
// rapidísima deja un círculo pequeño (CIRCLE_MIN); una curva enorme, aunque sea rápida, o una línea lenta, lo abren. Lo calcula el
// servidor con la misma cuenta (`circle_size`) y lo manda a los dos.
export const CIRCLE_MIN = 0.75;
export const CIRCLE_MAX = 1.9;
const CIRCLE_PER_SECOND = 0.4; // lo que crece por cada segundo de más dibujando (desde 0,25 s)
const CIRCLE_PER_SPIN = 0.75; // lo que crece con el efecto máximo
/** Lo que mide el círculo del que recibe (1 = el normal) por la línea: `turn` (radianes de efecto) y `drawMs` (lo que tardaste en dibujar). */
export function circleSize(turn, drawMs) {
  const seconds = Math.max(0, (Number(drawMs) || 0) / 1000 - 0.25);
  const spin = Math.min(1, Math.abs(turn) / MAX_TURN);
  return Math.round(clamp(CIRCLE_MIN + CIRCLE_PER_SECOND * seconds + CIRCLE_PER_SPIN * spin, CIRCLE_MIN, CIRCLE_MAX) * 1000) / 1000;
}

// Saque al límite: cae dentro pero a menos de EDGE_METERS de una línea (igual que backend/duels.py, `is_edge`).
export const EDGE_METERS = 1.0;
export function isEdge(land) {
  if (verdictAt(land) !== "in") return false;
  return Math.min((land.x - COURT.left) * 10, (COURT.right - land.x) * 10, (land.y - COURT.far) * 19) < EDGE_METERS;
}
// En llamas: el saque va más rápido (igual en los dos móviles: el servidor dice si va en llamas).
export const FIRE_BOOST = 1.25;
export const FIRE_DROP = 1.5;

/** ¿Qué pasa con un saque que cae en `land`? «in» (dentro), «out» (fuera) o «net» (no pasa la red). La misma cuenta en backend/duels.py. */
export function verdictAt(land) {
  if (land.y >= NET_Y) return "net";
  const inside = land.x >= COURT.left - BALL_ON_LINE.x && land.x <= COURT.right + BALL_ON_LINE.x && land.y >= COURT.far - BALL_ON_LINE.y;
  return inside ? "in" : "out";
}

/**
 * El vuelo entero a partir del trazo (`points`, en el suelo) y la velocidad del dedo (`speed`, de 0 a 1), saliendo de `start`.
 * Devuelve { path (los puntos por el suelo), ms (lo que dura), g, land, verdict, netAt (fracción del recorrido en la red o null) }.
 */
export function lineShot(points, speed, start, { fire = false } = {}) {
  let line = packLine(points);
  if (line.length && meters(line[0], start) > 0.05) line = [start, ...line]; // la línea sale del balón
  if (line.length < 2) return null;
  const s = clamp(Number(speed) || 0, 0, 1);
  // El recorrido es tu línea tal cual (solo repartida en puntos a la misma distancia): cae justo donde acaba.
  const path = resample(line, STEPS);
  const land = path.at(-1);
  let distance = 0;
  const along = [0];
  for (let i = 1; i < path.length; i += 1) {
    distance += meters(path[i - 1], path[i]);
    along.push(distance);
  }
  // Dónde pasa la red (fracción del recorrido), si la pasa.
  let netAt = null;
  for (let i = 1; i < path.length; i += 1) {
    if (path[i - 1].y >= NET_Y && path[i].y < NET_Y) {
      const f = (path[i - 1].y - NET_Y) / (path[i - 1].y - path[i].y || 1);
      netAt = (along[i - 1] + (along[i] - along[i - 1]) * f) / Math.max(0.01, distance);
      break;
    }
  }
  const g = G * (1 + TOPSPIN * s) * (fire ? FIRE_DROP : 1); // en llamas, más efecto hacia abajo: pasa la red y cae antes
  const velocity = (SPEED_MIN + (SPEED_MAX - SPEED_MIN) * s) * (fire ? FIRE_BOOST : 1);
  // Lo que tarda: lo largo del recorrido a la velocidad del dedo, pero sin pasar del tiempo que lo subiría por encima de APEX_MAX
  // (la altura máxima es más o menos H0/2 + g·T²/8): una línea muy larga y lenta va más rápida por el suelo, no más alta.
  const highest = Math.sqrt((8 * (APEX_MAX - H0 / 2)) / g);
  let seconds = Math.min(distance / velocity, highest);
  // Que pase la red: la altura en la fracción f del vuelo es H0·(1 − f) + ½·g·T²·f·(1 − f) (sale de H0 y cae al suelo en T).
  if (netAt !== null && netAt > 0 && netAt < 1) {
    const need = NET_CLEAR - H0 * (1 - netAt);
    if (need > 0) seconds = Math.max(seconds, Math.sqrt((2 * need) / (g * netAt * (1 - netAt))));
  }
  const ms = Math.round(clamp(seconds * 1000, MIN_MS, MAX_MS));
  return {
    path: path.map((point) => ({ x: round4(point.x), y: round4(point.y) })),
    along: along.map((value) => value / Math.max(0.01, distance)),
    ms,
    g,
    land: { x: round4(land.x), y: round4(land.y) },
    verdict: verdictAt(land),
    edge: isEdge(land),
    fire,
    netAt,
  };
}

/** La altura del balón (m) en la fracción `f` del vuelo. */
export function heightAt(shot, f) {
  const T = shot.ms / 1000;
  const u = clamp(f, 0, 1);
  return Math.max(0, H0 * (1 - u) + 0.5 * shot.g * T * T * u * (1 - u));
}

/** Dónde está el balón `time` ms después del golpe: { x, y (pizarra), h (m), f (fracción del vuelo) }. Velocidad constante por el suelo. */
export function ballAt(shot, time) {
  const f = clamp(time / Math.max(1, shot.ms), 0, 1);
  const { path, along } = shot;
  let i = 1;
  while (i < path.length - 1 && along[i] < f) i += 1;
  const span = along[i] - along[i - 1] || 1;
  const k = clamp((f - along[i - 1]) / span, 0, 1);
  return { x: path[i - 1].x + (path[i].x - path[i - 1].x) * k, y: path[i - 1].y + (path[i].y - path[i - 1].y) * k, h: heightAt(shot, f), f };
}

/** Lo mismo visto desde el otro campo (quien recibe tiene su campo abajo). */
export const mirror = (spot) => ({ ...spot, x: 1 - spot.x, y: 1 - spot.y });

/** La velocidad MEDIA del dedo en todo el trazo, de 0 a 1 (lo que manda en hasta dónde llega y en la fuerza): recorrido en la pantalla entre
 * el tiempo desde que tocaste. Un tirón rápido y luego dibujar despacio da una media baja: si quieres llegar lejos, rápido todo el rato. */
export function strokeLevel(samples, screenHeight) {
  if (!samples || samples.length < 2) return 0;
  let travel = 0;
  for (let i = 1; i < samples.length; i += 1) travel += Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y);
  const seconds = Math.max(0.08, (samples.at(-1).t - samples[0].t) / 1000);
  return clamp((travel / Math.max(1, screenHeight) / seconds - 0.4) / 2.6, 0, 1);
}

/** La velocidad del dedo de 0 a 1 (la media de los últimos 120 ms del trazo, en alturas de pantalla por segundo). */
export function fingerLevel(samples, screenHeight) {
  if (!samples || samples.length < 2) return 0;
  const end = samples.at(-1).t;
  const recent = samples.filter((sample) => sample.t >= end - 120);
  const from = recent.length >= 2 ? recent[0] : samples[0];
  const to = samples.at(-1);
  const seconds = Math.max(0.016, (to.t - from.t) / 1000);
  const perSecond = Math.hypot(to.x - from.x, to.y - from.y) / Math.max(1, screenHeight) / seconds;
  // 0,4 pantallas por segundo es lento del todo; 3 pantallas por segundo, a tope.
  return clamp((perSecond - 0.4) / 2.6, 0, 1);
}
