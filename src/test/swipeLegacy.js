// COPIA EXACTA de src/app/swipe.js tal como estaba al guardar el commit 3134048 (antes de la fase A del saque tipo Perfect Kick).
// Solo sirve a swipeMetrics.test.js para comprobar que lo que usa el juego no ha cambiado con gestos limpios. No se usa en la app.
// El saque deslizando (como en los juegos de tirar con el dedo): se desliza desde el balón y el gesto decide el saque.
//  · hacia dónde (el ángulo del deslizamiento) → la dirección, de lado a lado de la pista;
//  · lo rápido (el momento más rápido del gesto, no la media: así no cuenta cuánto tardó el dedo en arrancar ni en frenar) → la fuerza:
//    lento se queda corto o en la red, muy rápido se va fuera;
//  · lo curvado → el efecto, hacia el lado al que se curva el dedo;
//  · lento, corto y recto → flotante.
// Todo se mide con la altura de la pantalla (en una tableta o un móvil grande el mismo gesto da el mismo saque).
// También devuelve `path`: la forma del trazo (cuánto se aparta a un lado en 8 puntos del recorrido), para que el balón vuele siguiendo tu línea.
// Devuelve { aim, power, curve, kind, path } (lo que acepta el servidor) o null si no se puede leer (muy corto, hacia atrás…).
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
};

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
 * `points`: [{ x, y, t }] (px y ms) del dedo. `height`: el alto de la pantalla en px. Con `preview` se acepta un gesto más corto (para
 * enseñar lo que saldría mientras el dedo aún se mueve).
 */
export function analyzeSwipe(points, { height = REFERENCE_HEIGHT, preview = false } = {}) {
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

/** Lo que saldría con lo que lleva el dedo (para enseñarlo mientras se desliza), o null si aún es muy corto. */
export const previewSwipe = (points, height) => analyzeSwipe(points, { height, preview: true });

/** Qué tan rápido va el dedo ahora (de 0 a 1), para colorear el rastro: lento = azul, medio = blanco, muy rápido = rojo. */
export function fingerSpeed(points, height = REFERENCE_HEIGHT) {
  if (!points || points.length < 2) return 0;
  const scale = Math.max(0.5, height / REFERENCE_HEIGHT);
  return clamp((peakSpeed(points.slice(-8)) / scale - SWIPE.slowSpeed) / (SWIPE.fastSpeed - SWIPE.slowSpeed), 0, 1);
}
