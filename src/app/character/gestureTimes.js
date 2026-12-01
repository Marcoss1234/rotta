// Ritmo de cada gesto: qué postura clave toca en cada momento (de 0 a 1), cuánto dura y cómo es el salto.
// Sin Three.js: lo usan el muñeco, el jugador real, la grabación de jugadas y el editor de gestos.
// Los tiempos que ajustes en el editor se guardan en gesture-times.json y mandan sobre estos.
import savedTimes from "@/app/character/gesture-times.json";
import savedCaptures from "@/app/character/captured-gestures.json";

export const ACTION_KEYS = {
  // Saque en salto en potencia: lanza, batida agachado, brazos adelante al despegar, arco, golpe (0,7772) y caída.
  saque: { keys: [[0, "stand"], [0.1, "serveReady"], [0.2, "serveReady"], [0.31, "serveLift"], [0.46, "serveLift"], [0.54, "serveLoad"], [0.62, "serveRise"], [0.7, "serveArm"], [0.7772, "serveHit"], [0.86, "serveFollow"], [0.93, "land"], [1, "stand"]], jump: [0.62, 0.9, 0.9] },
  // El toque cae a los 360 ms (0,48 de 750): coincide con CONTACT_MS de boardRecording.js, que es lo que usa la pizarra.
  recepcion: { keys: [[0, "ready"], [0.2, "receptionLoad"], [0.48, "reception"], [0.7, "receptionFollow"], [1, "ready"]] },
  colocacion: { keys: [[0, "ready"], [0.18, "set"], [0.38, "set"], [0.48, "setPush"], [0.66, "setFollow"], [1, "ready"]], jump: [0.5, 0.8, 0.08] },
  remate: { keys: [[0, "ready"], [0.12, "spikeLoad"], [0.22, "spikeRise"], [0.32, "spikeArm"], [0.46, "spikeArm"], [0.53, "spikeHit"], [0.7, "spikeFollow"], [0.88, "land"], [1, "ready"]], jump: [0.16, 0.88, 0.8] },
  bloqueo: { keys: [[0, "ready"], [0.12, "blockLoad"], [0.2, "blockRise"], [0.36, "block"], [0.5, "blockReach"], [0.66, "block"], [0.86, "land"], [1, "ready"]], jump: [0.16, 0.86, 0.55] },
  // El toque cae a los 360 ms (0,4235 de 850), con el cuerpo ya estirado hacia el balón; después, la plancha, el giro y se levanta.
  defensa: { keys: [[0, "ready"], [0.14, "digLow"], [0.29, "digReach"], [0.4235, "digDive"], [0.58, "digDive"], [0.74, "digRoll"], [0.9, "digUp"], [1, "ready"]] },
  // Las del perfil.
  toques: { keys: [[0, "bumpReady"], [0.42, "bumpHit"], [0.56, "bumpHit"], [1, "bumpReady"]] },
  dedos: { keys: [[0, "set"], [0.4, "setPush"], [0.56, "setPush"], [1, "set"]] },
  brazos: { keys: [[0, "ready"], [0.2, "blockLoad"], [0.42, "cheer"], [0.78, "cheer"], [0.9, "land"], [1, "ready"]], jump: [0.22, 0.86, 0.5] },
  puno: { keys: [[0, "ready"], [0.18, "fistLoad"], [0.34, "fistPump"], [0.5, "fistLoad"], [0.66, "fistPump"], [0.82, "fistLoad"], [1, "ready"]] },
  // Baile: el peso de un lado a otro con un brazo arriba, cambiando al ritmo.
  baile: { keys: [[0, "ready"], [0.12, "danceA"], [0.25, "danceB"], [0.38, "danceA"], [0.5, "danceB"], [0.62, "danceA"], [0.75, "danceB"], [0.88, "danceA"], [1, "ready"]] },
  // Avión: brazos en cruz, inclinándose a un lado y a otro.
  avion: { keys: [[0, "ready"], [0.15, "planeLevel"], [0.3, "planeA"], [0.5, "planeB"], [0.7, "planeA"], [0.85, "planeLevel"], [1, "ready"]] },
  // Salto con giro: se agacha, salta con los brazos arriba dando una vuelta entera y cae.
  giro: { keys: [[0, "ready"], [0.18, "blockLoad"], [0.38, "cheer"], [0.72, "cheer"], [0.86, "land"], [1, "ready"]], jump: [0.2, 0.84, 0.45] },
};

// Duración de cada gesto si no se ha ajustado (en milisegundos).
export const DEFAULT_DURATIONS = {
  saque: 1000, recepcion: 750, colocacion: 750, remate: 950, bloqueo: 850, defensa: 850,
  toques: 1000, dedos: 950, remate_perfil: 1700, brazos: 1500, puno: 1500, baile: 1700, avion: 1800, giro: 1300,
};

// El editor cambia este objeto en vivo mientras ajustas, para verlo al reproducir.
export const customTimes = { ...savedTimes };

// En el ordenador, al guardar tiempos desde el editor se actualizan aquí sin recargar ninguna página.
if (import.meta.hot) {
  import.meta.hot.accept("./gesture-times.json", (updated) => {
    if (!updated) return;
    Object.keys(customTimes).forEach((key) => delete customTimes[key]);
    Object.assign(customTimes, updated.default);
  });
}

// Gestos sacados de un vídeo (herramienta de captura): una postura por fotograma. Si existe, manda sobre
// las posturas hechas a mano. Formato: { duration (ms), hit (0-1, momento del toque), frames: [postura…] }.
export const capturedGestures = { ...savedCaptures };
if (import.meta.hot) {
  import.meta.hot.accept("./captured-gestures.json", (updated) => {
    if (!updated) return;
    Object.keys(capturedGestures).forEach((key) => delete capturedGestures[key]);
    Object.assign(capturedGestures, updated.default);
  });
}
export const capturedOf = (action) => (capturedGestures[action]?.frames?.length ? capturedGestures[action] : null);

export const gesturePlan = (action) => customTimes[action] ?? ACTION_KEYS[action];

// Las posturas que añades en el editor: de cuál de serie parten y cómo se llaman.
export function baseOf(name) {
  for (const plan of Object.values(customTimes)) {
    if (plan?.bases?.[name]) return plan.bases[name];
  }
  return null;
}
export function labelOf(name) {
  for (const plan of Object.values(customTimes)) {
    if (plan?.labels?.[name]) return plan.labels[name];
  }
  return null;
}
// Las posturas de un gesto, en orden y sin repetir.
export const gestureKeys = (action) => [...new Set(gesturePlan(action).keys.map(([, name]) => name))];
export const gestureDuration = (action, fallback) =>
  capturedOf(action)?.duration ?? customTimes[action]?.duration ?? fallback ?? DEFAULT_DURATIONS[action] ?? 800;

// La postura en la que se toca el balón: con tiempos propios, el contacto cae en ese momento.
const HIT_KEY = { remate: "spikeHit", saque: "serveHit", colocacion: "setPush", recepcion: "reception", bloqueo: "blockReach", defensa: "digDive" };
export function hitFraction(action) {
  const captured = capturedOf(action);
  if (captured && Number.isFinite(captured.hit)) return captured.hit;
  const plan = customTimes[action];
  if (!plan) return null;
  const key = plan.keys.find(([, name]) => name === HIT_KEY[action] || plan.bases?.[name] === HIT_KEY[action]);
  return key ? key[0] : null;
}

// En qué momento del gesto (0-1) deja el suelo, o null si no salta.
export function takeoffFraction(action) {
  const captured = capturedOf(action);
  if (captured) return Number.isFinite(captured.takeoff) ? captured.takeoff : null;
  const jump = gesturePlan(action)?.jump;
  return jump && jump[2] > 0 ? jump[0] : null;
}

// Altura del salto en este momento.
export function jumpAt(plan, progress) {
  const [start, end, height] = plan.jump ?? [0, 1, 0];
  const air = Math.min(1, Math.max(0, (progress - start) / (end - start)));
  // Una parábola (subida que frena y bajada que acelera, como con gravedad): 4·t·(1−t). `hang` por debajo de 1 aguanta más arriba.
  return height * Math.pow(4 * air * (1 - air), plan.hang ?? 1);
}

// Cuánto gira el cuerpo entero hacia la derecha (radianes) en cada momento de un gesto, para lo que las posturas no pueden hacer
// (no giran hombros y caderas por separado). El saque en salto: la cadera y el pecho se abren a la derecha para el arco
// (brazo izquierdo al balón, derecho armado atrás) y se desenroscan al golpear.
const BODY_TURNS = {
  saque: { max: 0.62, keys: [[0.52, 0], [0.64, 0.25], [0.7, 1], [0.745, 1], [0.7772, 0.45], [0.86, 0.1], [0.93, 0]] },
};
export function bodyTurn(action, progress) {
  const turn = BODY_TURNS[action];
  if (!turn) return 0;
  const { keys, max } = turn;
  if (progress <= keys[0][0] || progress >= keys.at(-1)[0]) return 0;
  const next = keys.findIndex(([at]) => at >= progress);
  const [t0, v0] = keys[next - 1];
  const [t1, v1] = keys[next];
  const f = (progress - t0) / (t1 - t0);
  return max * (v0 + (v1 - v0) * f * f * (3 - 2 * f));
}
