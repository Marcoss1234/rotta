// Física del saque (fase B): un vuelo calculado paso a paso (gravedad, rozamiento del aire, efecto Magnus y temblor del flotante).
// Está AISLADA: no la usa nadie hasta que el duelo se crea con `sim.on`. Misma cuenta que backend/serve_sim.py (se comprueban
// con los mismos casos de referencia: backend/tests/data/serve_sim_vectors.json).
//
// Ejes (en metros, desde quien saca): u = a su derecha (0 = centro de la pista), s = hacia delante (0 = la red, negativo = su campo),
// h = altura del balón (la misma «altura sobre el suelo» que enseña el motor 3D, sin el radio).
// Campo (lo que ya usa el duelo): x = (u + 4,5) / 9, depth = s / 9 (0 en la red, 1 al fondo).

export const SIM_VERSION = 1;
export const G = 9.81;
export const NET_H = 2.43;
export const COURT_W = 9;
export const COURT_L = 9; // un lado del campo
// De dónde sale el balón: el punto de golpeo del saque (SERVE_CONTACT en duelScene.js: 0,45 m a la derecha del centro y a 8,645 m de la red) y su altura.
export const START = { u: 0.45, s: -8.645, h: 2.11 };

// Parámetros (todos configurables al crear el duelo; estos son los de serie).
export const SIM_DEFAULTS = {
  on: false, // false = vuelo de siempre
  arcade: 1.4, // exageración global de los efectos (1 = más real)
  pull: 0.6, // cuánto se corrige hacia donde dibujaste (0 = nada, 1 = clava el sitio)
  depth: "length", // «length»: la longitud del trazo manda en lo lejos que cae; «speed»: la velocidad del dedo (como hasta ahora)
  timeScale: 1.35, // el vuelo se enseña así de lento respecto a lo real
  drag: 0.0346, // rozamiento del aire (1/m)
  magnusTop: 0.09, // efecto Magnus (1/m) del efecto de arriba/abajo a 1
  magnusSide: 0.55, // y del efecto de lado
  knuckle: 22, // temblor máximo del flotante (m/s²)
  windMs: 30, // metros por segundo de aire por cada unidad de viento del duelo
  speeds: { power: [19, 27], float: [14, 19] }, // velocidad de salida (m/s) según la velocidad del dedo
};
export const SIM_LIMITS = { arcade: [0.5, 3], pull: [0, 1], timeScale: [0.8, 2.5] };

const DT = 0.008;
const SAMPLE_EVERY = 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const round = (v, n) => Math.round(v * 10 ** n) / 10 ** n;

export function simConfig(over = {}) {
  const merged = { ...SIM_DEFAULTS, ...over, speeds: { ...SIM_DEFAULTS.speeds, ...(over.speeds ?? {}) } };
  merged.on = !!merged.on;
  merged.arcade = clamp(Number(merged.arcade) || SIM_DEFAULTS.arcade, ...SIM_LIMITS.arcade);
  merged.pull = clamp(Number(merged.pull) >= 0 ? Number(merged.pull) : SIM_DEFAULTS.pull, ...SIM_LIMITS.pull);
  merged.timeScale = clamp(Number(merged.timeScale) || SIM_DEFAULTS.timeScale, ...SIM_LIMITS.timeScale);
  merged.depth = merged.depth === "speed" ? "speed" : "length";
  return merged;
}

// ---- Azar con semilla (mulberry32): el temblor del flotante sale de aquí, así que es el mismo para los dos y siempre.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Temblor del flotante: tres ondas lentas (0,9–2,5 Hz) por eje, con fase de la semilla. Devuelve (t) → [u, h] entre -1 y 1.
export function knuckleNoise(seed) {
  const rand = mulberry32(seed);
  const axes = [0, 1].map(() => [0, 1, 2].map(() => ({ f: 0.9 + rand() * 1.6, phase: rand() * 2 * Math.PI })));
  const weights = [1, 0.6, 0.4];
  return (t) => axes.map((waves) => waves.reduce((sum, wave, i) => sum + (weights[i] * Math.sin(2 * Math.PI * wave.f * t + wave.phase)) / 2, 0));
}

// Un vuelo entero con una salida dada. `spin` = { top, side } (de -1 a 1: top > 0 baja el balón; side > 0 lo curva a la derecha).
// Devuelve el aterrizaje y las muestras cada 16 ms (reales, sin escalar el tiempo).
function fly(launch, spin, flutter, wind, cfg, record = false) {
  const { speed, theta, psi } = launch;
  let p = [START.u, START.s, START.h];
  const horizontal = speed * Math.cos(theta);
  let v = [horizontal * Math.sin(psi), horizontal * Math.cos(psi), speed * Math.sin(theta)];
  const W = [-spin.top * cfg.magnusTop, 0, -spin.side * cfg.magnusSide];
  const km = cfg.arcade;
  const samples = record ? [[0, p[0], p[1], p[2]]] : null;
  let t = 0;
  let net = null;
  for (let step = 1; step < 700; step += 1) {
    const rel = [v[0] - wind[0], v[1] - wind[1], v[2]];
    const air = Math.hypot(rel[0], rel[1], rel[2]);
    const cross = [W[1] * v[2] - W[2] * v[1], W[2] * v[0] - W[0] * v[2], W[0] * v[1] - W[1] * v[0]];
    const a = [-cfg.drag * air * rel[0] + km * cross[0], -cfg.drag * air * rel[1] + km * cross[1], -G - cfg.drag * air * rel[2] + km * cross[2]];
    if (flutter) {
      const [nu, nh] = flutter.noise(t);
      const ramp = Math.min(1, t / 0.15);
      a[0] += cfg.knuckle * cfg.arcade * flutter.amount * ramp * nu;
      a[2] += cfg.knuckle * cfg.arcade * flutter.amount * ramp * nh;
    }
    v = [v[0] + a[0] * DT, v[1] + a[1] * DT, v[2] + a[2] * DT];
    const q = [p[0] + v[0] * DT, p[1] + v[1] * DT, p[2] + v[2] * DT];
    t += DT;
    // Cruza la red: si pasa por debajo de la cinta, se queda en la red.
    if (p[1] < 0 && q[1] >= 0) {
      const f = -p[1] / (q[1] - p[1]);
      const h = p[2] + (q[2] - p[2]) * f;
      if (h < NET_H) {
        net = { t: t - DT * (1 - f), u: p[0] + (q[0] - p[0]) * f, h };
        if (samples) samples.push([net.t, net.u, 0, h]);
        return { land: { u: net.u, s: 0 }, t: net.t, net: true, samples };
      }
    }
    if (q[2] <= 0) {
      const f = p[2] / (p[2] - q[2]);
      const land = { u: p[0] + (q[0] - p[0]) * f, s: p[1] + (q[1] - p[1]) * f };
      const tl = t - DT * (1 - f);
      if (samples) samples.push([tl, land.u, land.s, 0]);
      return { land, t: tl, net: false, samples };
    }
    p = q;
    if (samples && step % SAMPLE_EVERY === 0) samples.push([t, p[0], p[1], p[2]]);
  }
  return { land: { u: p[0], s: p[1] }, t, net: false, samples };
}

// Altura a la que pasa por la red (para comprobar que no la roza); null si no la cruza.
function heightAtNet(launch, spin, wind, cfg) {
  const result = fly(launch, spin, null, wind, cfg, true);
  const pts = result.samples;
  for (let i = 1; i < pts.length; i += 1) {
    if (pts[i - 1][2] < 0 && pts[i][2] >= 0) {
      const f = -pts[i - 1][2] / (pts[i][2] - pts[i - 1][2]);
      return pts[i - 1][3] + (pts[i][3] - pts[i - 1][3]) * f;
    }
  }
  return null;
}

// La salida que, solo con gravedad y rozamiento del aire (sin efecto, sin viento), cae justo en `target` ({u, s}) a la velocidad pedida.
// Si con esa velocidad no llega, sube la velocidad; si no pasa la red, la baja (el balón sube más).
export function solveLaunch(target, speed0, cfg) {
  const noWind = [0, 0];
  const noSpin = { top: 0, side: 0 };
  const dx = target.u - START.u;
  const dy = target.s - START.s;
  const psi = Math.atan2(dx, dy);
  const D = Math.hypot(dx, dy);
  const range = (speed, theta) => {
    const r = fly({ speed, theta, psi }, noSpin, null, noWind, cfg);
    return Math.hypot(r.land.u - START.u, r.land.s - START.s);
  };
  let speed = speed0;
  for (let guard = 0; guard < 40 && range(speed, 0.65) < D; guard += 1) speed *= 1.06;
  const solve = (v) => {
    let lo = -0.35;
    let hi = 0.65;
    for (let i = 0; i < 28; i += 1) {
      const mid = (lo + hi) / 2;
      if (range(v, mid) < D) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  let theta = solve(speed);
  // Que pase la red con holgura (si apunta más allá de la red): si no, más lento = más arco.
  if (target.s > 0.5) {
    for (let guard = 0; guard < 14; guard += 1) {
      const h = heightAtNet({ speed, theta, psi }, noSpin, noWind, cfg);
      if (h === null || h >= NET_H + 0.12) break;
      speed *= 0.95;
      for (let up = 0; up < 40 && range(speed, 0.65) < D; up += 1) speed *= 1.02;
      theta = solve(speed);
    }
  }
  return { speed, theta, psi };
}

/**
 * Simula un saque entero.
 * `shot`: { aim, power, curve, kind, vel?, top? } (`power` es lo lejos que cae, de 0 a 1; `vel`, la velocidad del dedo, de 0 a 1, para la salida).
 * `wind`: { x, d } del duelo (en fracciones de campo); `seed`: del duelo y del saque. Devuelve el vuelo guardable.
 */
export function simulateServe(shot, wind, seed, over = {}) {
  const cfg = simConfig(over);
  const kind = shot.kind === "float" ? "float" : "power";
  const aim = -0.15 + shot.aim * 1.3;
  const depth = -0.2 + shot.power * 1.45;
  const target = { u: (aim - 0.5) * COURT_W, s: depth * COURT_L };
  const vel = clamp(shot.vel ?? shot.power ?? 0.5, 0, 1);
  const [lo, hi] = cfg.speeds[kind];
  const speed0 = lo + (hi - lo) * vel;
  const spin = kind === "float"
    ? { top: 0, side: clamp(shot.curve ?? 0, -1, 1) * 0.15 }
    : { top: clamp(shot.top ?? 0.15 + 0.4 * vel, -1, 1), side: clamp(shot.curve ?? 0, -1, 1) };
  const flutter = kind === "float" ? { noise: knuckleNoise(seed), amount: 1 } : null;
  const air = [(wind?.x ?? 0) * cfg.windMs, (wind?.d ?? 0) * cfg.windMs];

  // 1. Dónde cae con efectos y temblor si se apunta justo a lo dibujado (la desviación natural `miss`).
  // 2. Se busca la salida con la que cae a `pull` de camino de corregirla: el sitio dibujado + (1 - pull) de la desviación.
  const here = (aimed) => fly(solveLaunch(aimed, speed0, cfg), spin, flutter, [0, 0], cfg).land;
  const natural = here(target);
  const goal = { u: target.u + (1 - cfg.pull) * (natural.u - target.u), s: target.s + (1 - cfg.pull) * (natural.s - target.s) };
  let aimed = { ...target };
  for (let i = 0; i < 7; i += 1) {
    const land = here(aimed);
    aimed = { u: aimed.u + (goal.u - land.u), s: aimed.s + (goal.s - land.s) };
  }
  const launch = solveLaunch(aimed, speed0, cfg);
  let result = fly(launch, spin, flutter, air, cfg, true);
  // Ayuda en la red: si iba a entrar y el efecto lo deja en la cinta, se levanta un poco la salida (hasta 15 veces) para que pase.
  let assisted = 0;
  while (result.net && target.s > 0.3 && assisted < 15) {
    assisted += 1;
    launch.theta += 0.012;
    result = fly(launch, spin, flutter, air, cfg, true);
  }

  const k = cfg.timeScale * 1000;
  const samples = result.samples.map(([t, u, s, h]) => [Math.round(t * k), Math.round(u * 100), Math.round(s * 100), Math.round(h * 100)]);
  return {
    v: SIM_VERSION,
    seed: seed >>> 0,
    ms: Math.round(result.t * k),
    k: samples,
    // En la red: depth -0,01 (falta, como un saque que no llega a la red).
    land: { x: round((result.land.u + COURT_W / 2) / COURT_W, 4), depth: result.net ? -0.01 : round(result.land.s / COURT_L, 4) },
    net: result.net,
    spin: { top: round(spin.top, 3), side: round(spin.side, 3) },
    speed: round(launch.speed, 2),
    angle: round((launch.theta * 180) / Math.PI, 2),
    assisted,
  };
}

// Dónde está el balón (u, s, h en metros) a los `ms` del vuelo guardado, por interpolación entre muestras. Es lo que se reproduce: no depende de nada más.
export function flightAt(flight, ms) {
  const pts = flight.k;
  if (ms <= pts[0][0]) return { u: pts[0][1] / 100, s: pts[0][2] / 100, h: pts[0][3] / 100 };
  const last = pts[pts.length - 1];
  if (ms >= last[0]) return { u: last[1] / 100, s: last[2] / 100, h: last[3] / 100 };
  let i = 1;
  while (pts[i][0] < ms) i += 1;
  const [t0, u0, s0, h0] = pts[i - 1];
  const [t1, u1, s1, h1] = pts[i];
  const f = (ms - t0) / Math.max(1, t1 - t0);
  return { u: (u0 + (u1 - u0) * f) / 100, s: (s0 + (s1 - s0) * f) / 100, h: (h0 + (h1 - h0) * f) / 100 };
}
