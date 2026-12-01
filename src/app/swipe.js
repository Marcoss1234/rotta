// El saque deslizando (como en los juegos de tirar con el dedo): se desliza desde el balón y el gesto decide el saque.
//  · hacia dónde (el ángulo del deslizamiento) → la dirección, de lado a lado de la pista;
//  · lo rápido → la fuerza: lento se queda corto o en la red, muy rápido se va fuera;
//  · lo curvado → el efecto, hacia el lado al que se curva el dedo;
//  · lento, corto y recto → flotante.
// Devuelve { aim, power, curve, kind } (lo que acepta el servidor) o null si no se puede leer (muy corto, hacia atrás…).
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export const SWIPE = {
  minLength: 36, // px: menos es un toque, no un deslizamiento
  maxAngle: 32, // grados a cada lado de «recto hacia la red» que cubren de lado a lado de la pista
  slowSpeed: 260, // px/s: por debajo, el saque sale muy corto
  fastSpeed: 2400, // px/s: a partir de aquí, la fuerza es la máxima
  floatSpeed: 700, // px/s: más lento que esto (y recto) es un flotante
  floatCurve: 0.25,
  curveFull: 0.2, // la curvatura (flecha / cuerda) que cuenta como efecto máximo
};

/** `points`: [{ x, y, t }] (px y ms) del dedo, de que toca el balón a que lo suelta. */
export function analyzeSwipe(points) {
  if (!points || points.length < 3) return null;
  const first = points[0];
  const last = points.at(-1);
  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const chord = Math.hypot(dx, dy);
  const duration = Math.max(16, last.t - first.t);
  // Hacia la red es hacia arriba en la pantalla; un deslizamiento hacia abajo o casi plano no vale.
  if (chord < SWIPE.minLength || dy > -SWIPE.minLength * 0.4) return null;

  // La dirección: el ángulo respecto a «recto hacia arriba».
  const angle = (Math.atan2(dx, -dy) * 180) / Math.PI;
  const aim = clamp(0.5 + angle / (2 * SWIPE.maxAngle), 0, 1);

  // La velocidad media del deslizamiento (la parte útil: se ignoran los últimos instantes en que el dedo se frena al soltar).
  const speed = (chord / duration) * 1000;
  const norm = clamp((speed - SWIPE.slowSpeed) / (SWIPE.fastSpeed - SWIPE.slowSpeed), 0, 1);

  // La curvatura con signo: cuánto se aparta el punto más lejano de la cuerda (positivo = curva a la derecha del recorrido).
  let sagitta = 0;
  for (const point of points) {
    const side = ((point.x - first.x) * dy - (point.y - first.y) * dx) / chord; // positivo: a la izquierda de la dirección de avance
    if (Math.abs(side) > Math.abs(sagitta)) sagitta = side;
  }
  // Con y hacia abajo en la pantalla, el signo se invierte: positivo = el dedo se curva a la derecha.
  const curve = clamp(sagitta / chord / SWIPE.curveFull, -1, 1) * -1;

  if (speed < SWIPE.floatSpeed && Math.abs(curve) < SWIPE.floatCurve) {
    // Flotante: siempre dentro de la pista y sin potencia (llega a mitad o al fondo).
    return { aim, power: round(0.52 + norm * 0.4), curve: 0, kind: "float" };
  }
  return { aim, power: round(0.22 + norm * 0.78), curve: round(curve), kind: "power" };
}
const round = (value) => Math.round(value * 1000) / 1000;
