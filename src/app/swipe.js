// El saque deslizando (como en los juegos de tirar con el dedo): se desliza desde el balón y el gesto decide el saque.
//  · hacia dónde (el ángulo del deslizamiento) → la dirección, de lado a lado de la pista;
//  · lo rápido (el momento más rápido del gesto, no la media: así no cuenta cuánto tardó el dedo en arrancar ni en frenar) → la fuerza:
//    lento se queda corto o en la red, muy rápido se va fuera;
//  · lo curvado → el efecto, hacia el lado al que se curva el dedo;
//  · lento, corto y recto → flotante.
// Todo se mide con la altura de la pantalla (en una tableta o un móvil grande el mismo gesto da el mismo saque).
// También devuelve `path`: la forma del trazo (cuánto se aparta a un lado en 8 puntos del recorrido), para que el balón vuele siguiendo tu línea.
// Devuelve { aim, power, curve, kind, path } (lo que acepta el servidor) o null si no se puede leer (muy corto, hacia atrás…).
//
// v2 (fase A): lo anterior sale IGUAL que antes con gestos limpios (hay una prueba que lo compara con una copia exacta de la versión previa);
// además se limpia la entrada (horas repetidas o hacia atrás, valores raros) y se mide mucho más del gesto en `metrics` (largo, tangentes
// de salida, giro total, curvatura, velocidad máxima y de suelta, aceleración, golpe seco, parada antes de soltar) y se sacan valores
// continuos en `params` (cuánto de flotante, topspin, efecto lateral, ángulo de salida, profundidad según el largo o según la velocidad).
// Esos valores nuevos aún no los usa el juego: son la base de las siguientes fases.
//
// Convenciones: ángulos en grados, 0 = recto hacia la red (arriba en la pantalla), positivo = hacia la derecha. `curve` y `sidespin` son
// positivos si el trazo se ABULTA a la derecha (empieza yendo a la derecha y vuelve); `turning` es positivo si el trazo GIRA a la derecha
// (el rumbo final está más a la derecha que el inicial): para un trazo que se abulta a la derecha, `turning` sale negativo.
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const round = (value) => Math.round(value * 1000) / 1000;
const REFERENCE_HEIGHT = 844; // el móvil con el que se afinaron los números

export const SWIPE = {
  minLength: 36, // px (a 844 de alto): menos es un toque, no un deslizamiento
  previewLength: 18, // px: a partir de aquí ya se enseña lo que saldría mientras se desliza
  maxAngle: 26, // grados a cada lado de «recto hacia la red» que cubren de lado a lado de la pista
  slowSpeed: 260, // px/s: por debajo, el saque sale muy corto
  fastSpeed: 2400, // px/s: a partir de aquí, la fuerza es la máxima
  floatSpeed: 700, // px/s: más lento que esto (y recto) es un flotante
  floatCurve: 0.25,
  curveFull: 0.12, // la curvatura (flecha / cuerda) que cuenta como efecto máximo (exagerado: una curva moderada ya es el efecto a tope)
  window: 70, // ms: la velocidad es la del tramo más rápido de esta duración
  startDeadzone: 4, // px: lo que el dedo se mueve sin que cuente (temblor al apoyarlo)
  // v2 (medidas nuevas; todavía no cambian el saque):
  smooth: 1, // pasadas de suavizado del trazo (0 = ninguna) antes de medir tangentes y curvatura
  resample: 32, // puntos a distancias iguales con los que se miden tangentes y curvatura (así no depende de cuántos puntos dé el móvil)
  tangentFraction: 0.25, // la parte del trazo (al principio y al final) con la que se mide la tangente de salida
  releaseWindow: 80, // ms: la velocidad de suelta es la de los últimos ms antes de levantar el dedo
  snapFull: 14000, // px/s² (a 844 de alto): aceleración al final que cuenta como golpe seco del todo
  lengthFull: 0.6, // largo del trazo, en alturas de pantalla, que cuenta como «largo del todo»
  turnFull: 60, // grados de giro total que cuentan como efecto lateral máximo
};
const DEFAULTS = { ...SWIPE };

/** Cambia umbrales sin tocar el código (pruebas en el móvil). Solo valen los que ya existen y que sean números. */
export function setSwipeConfig(partial) {
  for (const [key, value] of Object.entries(partial ?? {})) if (key in SWIPE && Number.isFinite(value)) SWIPE[key] = value;
  return SWIPE;
}
export const resetSwipeConfig = () => Object.assign(SWIPE, DEFAULTS);
// En el móvil: localStorage.setItem("rotta-gesto", JSON.stringify({ floatSpeed: 800, curveFull: 0.1 })) y recargar.
try {
  const saved = JSON.parse(globalThis.localStorage?.getItem("rotta-gesto") ?? "null");
  if (saved && typeof saved === "object") setSwipeConfig(saved);
} catch {
  // Sin almacenamiento o con algo que no se lee: los valores de siempre.
}

const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
export const PATH_POINTS = 8;

/** La forma del trazo: cuánto se aparta a un lado de la cuerda en PATH_POINTS puntos del recorrido (de -1 a 1; positivo = a la derecha). */
function pathShape(path, first, dx, dy, chord) {
  const along = path.map((point) => ({
    f: ((point.x - first.x) * dx + (point.y - first.y) * dy) / (chord * chord),
    // positivo = el dedo se aparta a la derecha de su recorrido (con y hacia abajo en la pantalla)
    side: -(((point.x - first.x) * dy - (point.y - first.y) * dx) / chord / chord / SWIPE.curveFull),
  }));
  const shape = Array.from({ length: PATH_POINTS }, (_, k) => {
    const f = k / (PATH_POINTS - 1);
    // El punto del trazo más cercano (por delante y por detrás) en ese tramo, mezclados.
    let before = null;
    let after = null;
    for (const item of along) {
      if (item.f <= f && (!before || item.f > before.f)) before = item;
      if (item.f >= f && (!after || item.f < after.f)) after = item;
    }
    if (!before || !after) return 0;
    const span = after.f - before.f;
    const value = span < 1e-6 ? before.side : before.side + ((after.side - before.side) * (f - before.f)) / span;
    return round(clamp(value, -1, 1));
  });
  // El balón sale y llega por su línea: los extremos no se desvían.
  shape[0] = 0;
  shape[PATH_POINTS - 1] = 0;
  return shape;
}

/** Quita lo que el dedo hace antes de arrancar de verdad (apoyarlo y temblar). */
function trimmed(points, scale) {
  const first = points[0];
  const start = points.findIndex((point) => dist(first, point) > SWIPE.startDeadzone * scale);
  return start <= 0 ? points : [points[start - 1], ...points.slice(start)];
}

/** La velocidad del tramo más rápido del gesto (px/s): ignora lo que tarda en arrancar y en frenar al soltar. */
export function peakSpeed(points) {
  let best = 0;
  let from = 0;
  for (let to = 1; to < points.length; to += 1) {
    // El inicio de la ventana: el punto más reciente que está al menos `window` ms atrás (o el primero).
    while (from < to - 1 && points[to].t - points[from + 1].t >= SWIPE.window) from += 1;
    const elapsed = Math.max(16, points[to].t - points[from].t);
    best = Math.max(best, (dist(points[from], points[to]) / elapsed) * 1000);
  }
  return best;
}

/**
 * El análisis de siempre (dirección, fuerza, curva, tipo y forma del trazo), SIN cambios: `analyzeSwipe` lo usa tal cual y le añade
 * las medidas nuevas. `points`: [{ x, y, t }] (px y ms) del dedo. `height`: el alto de la pantalla en px. Con `preview` se acepta un
 * gesto más corto (para enseñar lo que saldría mientras el dedo aún se mueve).
 */
function legacyAnalyze(points, { height = REFERENCE_HEIGHT, preview = false } = {}) {
  if (!points || points.length < 3) return null;
  const scale = Math.max(0.5, height / REFERENCE_HEIGHT);
  const path = trimmed(points, scale);
  if (path.length < 2) return null;
  const first = path[0];
  const last = path.at(-1);
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const chord = Math.hypot(dx, dy);
  const minLength = (preview ? SWIPE.previewLength : SWIPE.minLength) * scale;
  // Hacia la red es hacia arriba en la pantalla; un deslizamiento hacia abajo o casi plano no vale.
  if (chord < minLength || dy > -minLength * 0.4) return null;

  // La dirección: el ángulo respecto a «recto hacia arriba».
  const angle = (Math.atan2(dx, -dy) * 180) / Math.PI;
  const aim = clamp(0.5 + angle / (2 * SWIPE.maxAngle), 0, 1);

  // La fuerza: la velocidad del tramo más rápido, en la escala del móvil de referencia.
  const speed = peakSpeed(path) / scale;
  const norm = clamp((speed - SWIPE.slowSpeed) / (SWIPE.fastSpeed - SWIPE.slowSpeed), 0, 1);

  // La curvatura con signo: cuánto se aparta el punto más lejano de la cuerda (positivo = el dedo se curva a la derecha del recorrido).
  let sagitta = 0;
  for (const point of path) {
    const side = ((point.x - first.x) * dy - (point.y - first.y) * dx) / chord; // positivo: a la izquierda de la dirección de avance
    if (Math.abs(side) > Math.abs(sagitta)) sagitta = side;
  }
  // Con y hacia abajo en la pantalla, el signo se invierte: positivo = el dedo se curva a la derecha.
  const curve = clamp(sagitta / chord / SWIPE.curveFull, -1, 1) * -1;

  if (speed < SWIPE.floatSpeed && Math.abs(curve) < SWIPE.floatCurve) {
    // Flotante: siempre dentro de la pista y sin potencia (llega a mitad o al fondo).
    return { aim, power: round(0.52 + norm * 0.4), curve: 0, kind: "float", path: null, speed: round(speed / SWIPE.fastSpeed) };
  }
  return { aim, power: round(0.22 + norm * 0.78), curve: round(curve), kind: "power", path: pathShape(path, first, dx, dy, chord), speed: round(speed / SWIPE.fastSpeed) };
}


// ---------- v2: limpiar la entrada y medir el gesto ----------

/** Quita lo que no es un punto de verdad: valores que no son números, horas hacia atrás y horas repetidas (se queda la posición más nueva). */
export function sanitizeSwipe(points) {
  if (!Array.isArray(points)) return [];
  const clean = [];
  for (const point of points) {
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(point.t)) continue;
    const last = clean.at(-1);
    if (last && point.t < last.t) continue;
    if (last && point.t === last.t) clean[clean.length - 1] = point;
    else clean.push(point);
  }
  return clean;
}

/** Suaviza x e y (cada punto con sus vecinos); los extremos no se mueven. */
function smoothXY(points, passes) {
  let current = points;
  for (let pass = 0; pass < passes; pass += 1) {
    current = current.map((point, i) => (i === 0 || i === current.length - 1 ? point : { ...point, x: 0.25 * current[i - 1].x + 0.5 * point.x + 0.25 * current[i + 1].x, y: 0.25 * current[i - 1].y + 0.5 * point.y + 0.25 * current[i + 1].y }));
  }
  return current;
}

/** `n` puntos a distancias iguales a lo largo del trazo (con su hora). Devuelve también el largo total, o null si no se mueve. */
function resample(points, n) {
  const cumulative = [0];
  for (let i = 1; i < points.length; i += 1) cumulative.push(cumulative[i - 1] + dist(points[i - 1], points[i]));
  const total = cumulative.at(-1);
  if (total < 1e-6) return null;
  const out = [];
  let segment = 1;
  for (let k = 0; k < n; k += 1) {
    const at = (k / (n - 1)) * total;
    while (segment < cumulative.length - 1 && cumulative[segment] < at) segment += 1;
    const a = points[segment - 1];
    const b = points[segment];
    const span = cumulative[segment] - cumulative[segment - 1];
    const f = span < 1e-9 ? 1 : clamp((at - cumulative[segment - 1]) / span, 0, 1);
    out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, t: a.t + (b.t - a.t) * f });
  }
  return { points: out, total };
}

const headingOf = (a, b) => (Math.atan2(b.x - a.x, -(b.y - a.y)) * 180) / Math.PI; // 0 = recto hacia arriba, + = derecha
const wrapDegrees = (angle) => ((((angle + 180) % 360) + 360) % 360) - 180;
const smoothstep = (low, high, value) => {
  const x = clamp((value - low) / (high - low), 0, 1);
  return x * x * (3 - 2 * x);
};

/**
 * Todo lo que se puede medir de un gesto (velocidades en px/s y aceleraciones en px/s² del móvil de referencia; largos en px del
 * mismo móvil; ángulos en grados). Devuelve null si no se puede medir.
 */
export function measureSwipe(points, { height = REFERENCE_HEIGHT } = {}) {
  const scale = Math.max(0.5, height / REFERENCE_HEIGHT);
  const clean = sanitizeSwipe(points);
  if (clean.length < 3) return null;
  const raw = trimmed(clean, scale);
  if (raw.length < 3) return null;
  const count = Math.max(8, Math.round(SWIPE.resample));
  // La FORMA (rumbos, curvatura, largo) se mide con el trazo suavizado; la VELOCIDAD, con el trazo sin suavizar: suavizar las posiciones con
  // puntos separados de forma desigual en el tiempo (el último paso del dedo suele ser más corto) falsea la velocidad al final.
  const sampled = resample(smoothXY(raw, Math.max(0, Math.round(SWIPE.smooth))), count);
  const motion = resample(raw, count);
  if (!sampled || !motion) return null;
  const path = sampled.points;
  const n = path.length;
  const first = raw[0];
  const last = raw.at(-1);
  const durationMs = Math.max(1, last.t - first.t);
  const chord = dist(first, last);

  // Tangentes: el rumbo con el que sale el dedo (al principio) y con el que acaba (al final), y cuánto gira entre una y otra.
  const span = Math.max(1, Math.round((n - 1) * SWIPE.tangentFraction));
  const initialHeading = headingOf(path[0], path[span]);
  const finalHeading = headingOf(path[n - 1 - span], path[n - 1]);
  const chordHeading = chord > 1e-6 ? headingOf(first, last) : 0;
  const turning = wrapDegrees(finalHeading - initialHeading);

  // Lo que se abulta el trazo a un lado de la cuerda (positivo = a la derecha), en fracción de la cuerda.
  let bulge = 0;
  if (chord > 1e-6) {
    const dx = last.x - first.x;
    const dy = last.y - first.y;
    for (const point of path) {
      const side = -(((point.x - first.x) * dy - (point.y - first.y) * dx) / chord);
      if (Math.abs(side) > Math.abs(bulge)) bulge = side;
    }
    bulge /= chord;
  }

  // Velocidad a lo largo del trazo (puntos a distancias iguales con su hora), suavizada.
  const rawSpeed = [];
  const middles = [];
  for (let k = 0; k < n - 1; k += 1) {
    const dt = Math.max(1, motion.points[k + 1].t - motion.points[k].t);
    rawSpeed.push((dist(motion.points[k], motion.points[k + 1]) / dt) * 1000);
    middles.push((motion.points[k].t + motion.points[k + 1].t) / 2);
  }
  const speeds = rawSpeed.map((value, i) => (i === 0 || i === rawSpeed.length - 1 ? value : (rawSpeed[i - 1] + 2 * value + rawSpeed[i + 1]) / 4));
  const fastest = Math.max(...speeds, 1e-6);

  // Aceleración: cómo cambia esa velocidad. Al final del trazo, positiva = el dedo sigue acelerando al soltar (golpe seco); negativa = frena.
  const accelerations = [];
  for (let k = 0; k < speeds.length - 1; k += 1) accelerations.push(((speeds[k + 1] - speeds[k]) / Math.max(1, middles[k + 1] - middles[k])) * 1000);
  const tail = accelerations.slice(Math.floor(accelerations.length * (1 - SWIPE.tangentFraction)));
  const endAcceleration = tail.length ? tail.reduce((sum, value) => sum + value, 0) / tail.length : 0;

  // Velocidad de suelta: la de los últimos `releaseWindow` ms.
  let from = raw.length - 1;
  while (from > 0 && last.t - raw[from - 1].t <= SWIPE.releaseWindow) from -= 1;
  const releaseSpeed = (dist(raw[from], last) / Math.max(16, last.t - raw[from].t)) * 1000;

  // Cuánto lleva el dedo parado (sin moverse apenas) justo antes de soltar.
  let lastMoving = speeds.length - 1;
  while (lastMoving > 0 && speeds[lastMoving] < fastest * 0.1) lastMoving -= 1;
  const holdMs = Math.max(0, last.t - motion.points[Math.min(n - 1, lastMoving + 1)].t);

  return {
    points: raw.length,
    durationMs,
    length: sampled.total / scale,
    lengthScreens: sampled.total / height,
    chord: chord / scale,
    straightness: sampled.total > 1e-6 ? chord / sampled.total : 1,
    start: { x: first.x, y: first.y },
    end: { x: last.x, y: last.y },
    chordHeading,
    initialHeading,
    finalHeading,
    turning,
    bulge,
    meanSpeed: (sampled.total / durationMs) * 1000 / scale,
    peakSpeed: peakSpeed(raw) / scale,
    releaseSpeed: releaseSpeed / scale,
    peakAcceleration: Math.max(...accelerations, 0) / scale,
    endAcceleration: endAcceleration / scale,
    snap: clamp(endAcceleration / scale / SWIPE.snapFull, -1, 1),
    holdMs,
  };
}

/** Valores continuos (de 0 a 1, o de -1 a 1 con signo) sacados de las medidas y del análisis de siempre. */
function gestureParams(metrics, legacy) {
  const speedNorm = clamp((metrics.peakSpeed - SWIPE.slowSpeed) / (SWIPE.fastSpeed - SWIPE.slowSpeed), 0, 1);
  const lengthNorm = clamp(metrics.lengthScreens / SWIPE.lengthFull, 0, 1);
  // Cuánto de flotante: lento Y recto (suave, no de golpe: 1 = muy flotante, 0 = nada).
  const slow = 1 - smoothstep(SWIPE.floatSpeed * 0.6, SWIPE.floatSpeed * 1.4, metrics.peakSpeed);
  const straight = 1 - smoothstep(SWIPE.floatCurve * 0.5, SWIPE.floatCurve * 1.5, Math.abs(legacy.curve));
  const floatiness = slow * straight;
  // Topspin: ir rápido y acelerando hasta soltar (golpe seco); un flotante no lleva.
  const topspin = clamp(0.55 * clamp(metrics.snap, 0, 1) + 0.45 * speedNorm, 0, 1) * (1 - floatiness);
  return {
    aimChord: legacy.aim, // la dirección de siempre: la de la cuerda (de dónde a dónde)
    aimTangent: clamp(0.5 + metrics.finalHeading / (2 * SWIPE.maxAngle), 0, 1), // la dirección con la que acaba el dedo (más fiel a «hacia dónde lo lanzo»)
    launchAngle: metrics.finalHeading,
    lengthNorm,
    depthByLength: round(clamp(0.22 + lengthNorm * 0.78, 0, 1)), // la profundidad si dependiera del largo del trazo (en la misma escala que `power`)
    depthBySpeed: legacy.power, // la de siempre: según la velocidad
    flatness: speedNorm, // lo rápido que va: más velocidad = trayectoria más plana
    sidespin: legacy.curve, // efecto lateral de siempre (según lo que se abulta; + a la derecha)
    sidespinTurn: round(clamp(-metrics.turning / SWIPE.turnFull, -1, 1)), // el mismo efecto, medido por cuánto gira el trazo (+ = se abulta a la derecha)
    topspin: round(topspin),
    floatiness: round(floatiness),
  };
}

/**
 * El análisis de siempre más las medidas nuevas: `{ aim, power, curve, kind, path, speed, metrics, params }`. Con `preview` se acepta un
 * gesto más corto. Los campos de siempre salen igual que antes con gestos limpios.
 */
export function analyzeSwipe(points, options = {}) {
  const clean = sanitizeSwipe(points);
  const legacy = legacyAnalyze(clean, options);
  if (!legacy) return null;
  const metrics = measureSwipe(clean, options);
  if (!metrics) return legacy;
  return { ...legacy, metrics, params: gestureParams(metrics, legacy) };
}

/** Lo que saldría con lo que lleva el dedo (para enseñarlo mientras se desliza), o null si aún es muy corto. */
export const previewSwipe = (points, height) => analyzeSwipe(points, { height, preview: true });

/** Qué tan rápido va el dedo ahora (de 0 a 1), para colorear el rastro: lento = azul, medio = blanco, muy rápido = rojo. */
export function fingerSpeed(points, height = REFERENCE_HEIGHT) {
  if (!points || points.length < 2) return 0;
  const scale = Math.max(0.5, height / REFERENCE_HEIGHT);
  return clamp((peakSpeed(points.slice(-8)) / scale - SWIPE.slowSpeed) / (SWIPE.fastSpeed - SWIPE.slowSpeed), 0, 1);
}
