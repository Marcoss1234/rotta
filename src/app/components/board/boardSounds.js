// Sonidos de la pizarra 3D, hechos al vuelo con Web Audio (no hay archivos que descargar):
// golpes al balón, botes en el suelo y pasos. Suenan en un "pabellón" con algo de eco.
const STORAGE_KEY = "pizarra-sonido";

// Últimos sucesos del audio (para el diagnóstico de sonido): qué ha pasado y cuándo.
const events = [];
const startedAt = typeof performance !== "undefined" ? performance.now() : 0;
export function soundLog(text) {
  const seconds = typeof performance !== "undefined" ? Math.round((performance.now() - startedAt) / 100) / 10 : 0;
  events.push(`${seconds} s · ${text}`);
  if (events.length > 25) events.shift();
}

let context = null;
let master = null;
let room = null;
let noise = null;

export function soundEnabled() {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundEnabled(on) {
  try {
    localStorage.setItem(STORAGE_KEY, on ? "on" : "off");
  } catch {
    // Sin almacenamiento: vale solo para esta vez.
  }
  if (on) resetSound();
  else stopSilentLoop();
}

// En el iPhone, el modo silencio apaga los sonidos de las webs. Para que suenen igual (como los de un vídeo):
// - en iOS 17 o más, se le dice al navegador que son sonidos de "reproducción" (`audioSession`);
// - y, para los demás, un audio mudo que se queda sonando en bucle mientras la app está abierta: mientras
//   suena, el móvil está en modo "reproducción" y deja oír el resto. Si se parara, volvería a silenciarlo.
// Se para al salir de la app (para que no salga en la pantalla de bloqueo) y vuelve con el siguiente toque.
const SILENT_AUDIO = "data:audio/wav;base64,UklGRt0BAABXQVZFZm10IBAAAAABAAEARKwAAESsAAABAAgAZGF0YbkBAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIA=";

let silentLoop = null;
function setPlaybackSession() {
  try {
    if (navigator.audioSession && navigator.audioSession.type !== "playback") navigator.audioSession.type = "playback";
  } catch {
    // Navegador sin esta opción: vale el audio mudo.
  }
}
if (typeof navigator !== "undefined" && soundEnabled()) setPlaybackSession();
// iOS 17 avisa cuando otra app le quita el audio a esta (state "interrupted") y cuando lo devuelve: se da el audio por viejo.
try {
  if (typeof navigator !== "undefined" && navigator.audioSession) navigator.audioSession.onstatechange = () => markStale(`audioSession: ${navigator.audioSession.state}`);
} catch {
  // Sin este aviso, vale con los demás.
}
function soundEvenOnSilentMode() {
  if (!soundEnabled()) return;
  setPlaybackSession();
  try {
    if (!silentLoop) {
      silentLoop = new window.Audio(SILENT_AUDIO);
      silentLoop.loop = true;
      silentLoop.setAttribute("x-webkit-airplay", "deny");
      silentLoop.setAttribute("playsinline", "");
      silentLoop.addEventListener("pause", () => soundLog("audio mudo en bucle: pausado"));
      silentLoop.addEventListener("error", () => soundLog(`audio mudo en bucle: error ${silentLoop?.error?.code ?? "?"}`));
    }
    if (silentLoop.paused) {
      silentLoop.play().then(
        () => soundLog("audio mudo en bucle: sonando"),
        (error) => soundLog(`audio mudo en bucle rechazado: ${error?.name ?? "error"}`),
      );
    }
  } catch {
    // Si no se puede, al menos suena con el móvil sin silencio.
  }
}
function stopSilentLoop() {
  silentLoop?.pause();
}
// El iPhone, al bloquear la pantalla, recibir una llamada o cambiar de app, corta el audio de la web. Al volver, a veces
// el audio dice "running" pero ya no suena (un fallo conocido de Safari). Por eso, al salir de la app el audio se da por
// viejo y el siguiente toque crea uno nuevo, en lugar de fiarse del anterior.
let stale = false;
const markStale = (why = "aviso del sistema") => {
  stale = true;
  soundLog(`audio dado por viejo (${why})`);
};
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      stopSilentLoop();
      markStale("app en segundo plano");
    }
  });
  window.addEventListener("pagehide", () => {
    stopSilentLoop();
    markStale("pagehide");
  });
  window.addEventListener("pageshow", () => markStale("pageshow"));
}

// Comprueba que el audio avanza de verdad: si dice "running" pero su reloj no se mueve, está muerto.
let lastCheck = null;
let lastResume = 0;
let lastTap = -1000;
let resumeTries = 0;
function looksDead() {
  if (!context || context.state !== "running") return false;
  const now = typeof performance !== "undefined" ? performance.now() : 0;
  const dead = Boolean(lastCheck && now - lastCheck.at > 400 && context.currentTime === lastCheck.time);
  if (!lastCheck || now - lastCheck.at > 400) lastCheck = { at: now, time: context.currentTime };
  return dead;
}

function dropContext() {
  soundLog("audio tirado");
  // El audio mudo en bucle también puede quedarse atascado tras una interrupción: se hace uno nuevo.
  try {
    silentLoop?.pause();
  } catch {
    // Nada que parar.
  }
  silentLoop = null;
  try {
    context?.close?.().catch?.(() => {});
  } catch {
    // Ya estaba cerrado.
  }
  context = null;
  master = null;
  room = null;
  noise = null;
  lastCheck = null;
}

// El navegador solo deja sonar después de que la persona toque algo: se llama al pulsar.
export function unlockSound() {
  if (typeof window === "undefined") return null;
  soundEvenOnSilentMode();
  const Audio = window.AudioContext ?? window.webkitAudioContext;
  if (!Audio) return null;
  // Un toque dispara tres eventos seguidos (touchend, pointerup, click): el audio se despierta una sola vez por toque.
  const tapAt = typeof performance !== "undefined" ? performance.now() : 0;
  if (context && context.state !== "closed" && !stale && tapAt - lastTap < 350) return context;
  lastTap = tapAt;
  // Audio viejo (se salió de la app) o muerto, o cerrado por el sistema: se tira y se crea uno nuevo con este toque.
  // También si en el toque anterior se intentó despertar y sigue sin arrancar (otra app se ha quedado con el audio).
  const now = typeof performance !== "undefined" ? performance.now() : 0;
  if (context && context.state !== "running" && context.state !== "closed" && now - lastResume > 700) {
    if (resumeTries >= 1) {
      dropContext();
      resumeTries = 0;
    } else {
      resumeTries += 1;
    }
    lastResume = now;
  } else if (context?.state === "running") {
    resumeTries = 0;
  }
  if (context && (stale || context.state === "closed" || looksDead())) dropContext();
  stale = false;
  if (!context) {
    context = new Audio();
    // Si el sistema lo corta mientras se usa la app (llamada, otra app con audio), el siguiente toque lo rehace.
    soundLog("audio nuevo creado");
    const born = context;
    let lastState = context.state;
    context.onstatechange = () => {
      if (born !== context) return;
      const was = lastState;
      lastState = born.state;
      soundLog(`estado del audio: ${was} → ${born.state}`);
      // Solo cuenta como corte si estaba sonando (un audio recién creado nace parado, y eso no es un corte).
      if (was === "running" && born.state !== "running" && typeof document !== "undefined" && document.visibilityState === "visible") markStale("el sistema cortó el audio");
    };
    master = context.createGain();
    master.gain.value = 0.8;
    // Compresor al final: el remate puede sonar muy fuerte sin que cruja el altavoz.
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 6;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.2;
    master.connect(limiter).connect(context.destination);
    // Eco corto de pabellón.
    room = context.createConvolver();
    room.buffer = impulse(context, 0.9, 3.2);
    const wet = context.createGain();
    wet.gain.value = 0.22;
    room.connect(wet).connect(master);
    noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const data = noise.getChannelData(0);
    for (let index = 0; index < data.length; index += 1) data[index] = Math.random() * 2 - 1;
  }
  // El iPhone deja el sonido "suspended" o "interrupted" (tras una llamada, otra app con audio o volver de
  // segundo plano): con cualquiera de los dos, el siguiente toque lo vuelve a encender.
  if (context.state !== "running") {
    wake(context);
    // El desbloqueo clásico del iPhone: dentro del toque, se hace sonar un instante de silencio por el audio.
    try {
      const source = context.createBufferSource();
      source.buffer = context.createBuffer(1, 1, 22050);
      source.connect(context.destination);
      source.start(0);
    } catch {
      // Si no se puede, queda el resume().
    }
  }
  return context;
}

// Despierta un audio parado y lo vigila: si medio segundo después sigue parado, reactiva la sesión de audio del iPhone
// (bajarla y volverla a poner en "playback") y lo intenta otra vez.
function wake(audio) {
  audio.resume().then(
    () => soundLog(`resume() aceptado → ${audio.state}`),
    (error) => soundLog(`resume() falló: ${error?.name ?? "error"}`),
  );
  setTimeout(() => {
    if (audio !== context || audio.state === "running" || audio.state === "closed") return;
    soundLog(`medio segundo después sigue ${audio.state}: se reactiva la sesión de audio`);
    try {
      if (navigator.audioSession) {
        navigator.audioSession.type = "auto";
        navigator.audioSession.type = "playback";
      }
    } catch {
      // Sin sesión de audio del sistema, solo se reintenta.
    }
    audio.resume().then(
      () => soundLog(`segundo resume() aceptado → ${audio.state}`),
      (error) => soundLog(`segundo resume() falló: ${error?.name ?? "error"}`),
    );
  }, 500);
}

// Para el botón «¿No suena?»: tira el audio y lo crea de nuevo con este toque.
export function resetSound() {
  dropContext();
  stale = false;
  const audio = unlockSound();
  return audio;
}

function impulse(audio, seconds, decay) {
  const length = Math.floor(audio.sampleRate * seconds);
  const buffer = audio.createBuffer(2, length, audio.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let index = 0; index < length; index += 1) data[index] = (Math.random() * 2 - 1) * (1 - index / length) ** decay;
  }
  return buffer;
}

const ready = () => context && context.state === "running" && soundEnabled();

// El audio ya desbloqueado de la app, para otros sonidos (el de comprar, la voz del personaje). En el iPhone un audio nuevo,
// creado fuera de un toque (por ejemplo, después de esperar al servidor), nace mudo; este, que se desbloqueó con un toque
// de verdad, sigue sonando. Devuelve null si aún no hay (nadie ha tocado nada) o si está parado.
// Igual, pero espera (un instante) a que un audio parado arranque: justo al tocar, el audio tarda un momento en pasar
// a "running", y sin esperar la voz o el sonido de comprar se perdían.
export async function soundOutputReady() {
  if (!context) return null;
  if (context.state !== "running") {
    await Promise.race([context.resume().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 600))]);
  }
  return context.state === "running" ? { context, master } : null;
}

export function soundOutput() {
  if (!context) return null;
  if (context.state !== "running") {
    context.resume().catch(() => {});
    return null;
  }
  return { context, master };
}

// Reproduce un archivo de sonido (WAV) por ese audio, a la velocidad que se pida. Devuelve { stop, ended } o null si el
// audio no está listo (quien llama lo intenta de otra forma o espera al siguiente toque).
export async function playVoiceBlob(blob, rate = 1, onStart = () => {}) {
  const output = await soundOutputReady();
  if (!output || !soundEnabled()) return null;
  const { context: audio, master: out } = output;
  const bytes = await (blob.arrayBuffer ? blob.arrayBuffer() : new Response(blob).arrayBuffer());
  // Safari antiguo no devuelve una promesa: se admiten las dos formas.
  const buffer = await new Promise((resolve, reject) => {
    const maybe = audio.decodeAudioData(bytes, resolve, reject);
    if (maybe && typeof maybe.then === "function") maybe.then(resolve, reject);
  });
  if (audio.state !== "running") return null;
  const source = audio.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = rate;
  source.connect(out);
  const ended = new Promise((resolve) => {
    source.onended = resolve;
  });
  source.start();
  onStart();
  return {
    ended,
    stop() {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // Ya había terminado.
      }
    },
  };
}

// "Plup": una burbujita al tocar un botón de la app. Corta y suave, sin eco.
export function playTap() {
  if (!ready()) return;
  const now = context.currentTime;
  const bubble = context.createOscillator();
  bubble.type = "sine";
  bubble.frequency.setValueAtTime(360, now);
  bubble.frequency.exponentialRampToValueAtTime(950, now + 0.065);
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.18, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
  bubble.connect(gain).connect(master);
  bubble.start(now);
  bubble.stop(now + 0.14);
}

// Salida de un sonido: volumen y lado (izquierda/derecha), y una parte al eco.
function output(volume, pan) {
  const gain = context.createGain();
  gain.gain.value = volume;
  const panner = context.createStereoPanner ? context.createStereoPanner() : null;
  if (panner) {
    panner.pan.value = Math.max(-1, Math.min(1, pan));
    gain.connect(panner);
    panner.connect(master);
    panner.connect(room);
  } else {
    gain.connect(master);
    gain.connect(room);
  }
  return gain;
}

// Golpe sordo: un tono que cae de `from` a `to` Hz.
function thump(destination, at, { from, to, length, level }) {
  const osc = context.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + length);
  const env = context.createGain();
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(level, at + 0.004);
  env.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(env).connect(destination);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

// Chasquido de ruido filtrado: la piel contra el balón, la suela contra el suelo.
function slap(destination, at, { type, frequency, q = 1, length, level }) {
  const source = context.createBufferSource();
  source.buffer = noise;
  source.playbackRate.value = 0.9 + Math.random() * 0.2;
  const filter = context.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = frequency;
  filter.Q.value = q;
  const env = context.createGain();
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(level, at + 0.002);
  env.gain.exponentialRampToValueAtTime(0.0001, at + length);
  source.connect(filter).connect(env).connect(destination);
  source.start(at, Math.random() * 0.5);
  source.stop(at + length + 0.02);
}

// Cada toque suena distinto: el remate y el saque, un "¡pum!" seco; la recepción, más sordo;
// la colocación, un toque corto de dedos; el bloqueo, un manotazo.
const HITS = {
  remate: { thump: { from: 190, to: 55, length: 0.16, level: 0.9 }, slap: { type: "highpass", frequency: 900, length: 0.09, level: 0.85 } },
  saque: { thump: { from: 170, to: 55, length: 0.14, level: 0.75 }, slap: { type: "highpass", frequency: 1000, length: 0.08, level: 0.7 } },
  recepcion: { thump: { from: 140, to: 60, length: 0.13, level: 0.6 }, slap: { type: "lowpass", frequency: 1100, length: 0.07, level: 0.45 } },
  defensa: { thump: { from: 150, to: 60, length: 0.12, level: 0.62 }, slap: { type: "lowpass", frequency: 1300, length: 0.07, level: 0.5 } },
  colocacion: { thump: { from: 240, to: 120, length: 0.06, level: 0.28 }, slap: { type: "bandpass", frequency: 1700, q: 1.2, length: 0.045, level: 0.3 } },
  bloqueo: { thump: { from: 160, to: 60, length: 0.12, level: 0.7 }, slap: { type: "highpass", frequency: 700, length: 0.09, level: 0.7 } },
};

// Saturación para que el remate "rompa" como un disparo.
let crunch = null;
function distortion() {
  if (crunch) return crunch;
  crunch = new Float32Array(1024);
  for (let index = 0; index < crunch.length; index += 1) {
    const x = (index / (crunch.length - 1)) * 2 - 1;
    crunch[index] = Math.tanh(x * 3.2);
  }
  return crunch;
}

// El remate: un estampido. Golpe grave que retumba, chasquido seco encima y una cola larga de pabellón.
function playSpike(volume, pan, power) {
  const at = context.currentTime + 0.005;
  const out = output(volume * power, pan);
  const shaper = context.createWaveShaper();
  shaper.curve = distortion();
  shaper.oversample = "4x";
  const drive = context.createGain();
  drive.gain.value = 0.9;
  drive.connect(shaper).connect(out);
  // Bombo grave que baja hasta casi no oírse: el "¡PUM!".
  thump(drive, at, { from: 140, to: 32, length: 0.42, level: 1 });
  thump(drive, at, { from: 70, to: 28, length: 0.5, level: 0.9 });
  // Chasquido: la palma contra el balón, muy corto y muy fuerte.
  slap(drive, at, { type: "highpass", frequency: 1500, length: 0.03, level: 0.7 });
  // Explosión de ruido ancho que se apaga rápido (la "pólvora").
  slap(drive, at, { type: "lowpass", frequency: 2600, length: 0.22, level: 0.55 });
  // Retumbe extra en el eco del pabellón.
  const tail = context.createGain();
  tail.gain.value = 0.35 * volume * power;
  tail.connect(room);
  slap(tail, at + 0.01, { type: "lowpass", frequency: 500, length: 0.6, level: 0.9 });
}

export function playHit(action, { volume = 1, pan = 0 } = {}) {
  if (!ready()) return;
  if (action === "remate") {
    playSpike(Math.min(0.42, volume * 0.6), pan, 1);
    return;
  }
  if (action === "saque") {
    playSpike(Math.min(0.32, volume * 0.45), pan, 0.65);
    return;
  }
  const sound = HITS[action] ?? HITS.recepcion;
  const at = context.currentTime + 0.005;
  const out = output(volume, pan);
  thump(out, at, sound.thump);
  slap(out, at, sound.slap);
}

// ---------- Sonidos de los efectos de la tienda (suenan encima del golpe normal) ----------
// Un tono que va de `from` a `to` Hz y se apaga.
function tone(destination, at, { type = "sine", from, to = from, length, level, attack = 0.004 }) {
  const osc = context.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + length);
  const env = context.createGain();
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(level, at + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(env).connect(destination);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

// Ruido con un filtro que puede moverse (un soplido que sube, un chisporroteo…).
function hiss(destination, at, { type, from, to = from, q = 0.8, length, level, attack = 0.003 }) {
  const source = context.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const filter = context.createBiquadFilter();
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, at);
  if (to !== from) filter.frequency.exponentialRampToValueAtTime(to, at + length);
  const env = context.createGain();
  env.gain.setValueAtTime(0.0001, at);
  env.gain.exponentialRampToValueAtTime(level, at + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, at + length);
  source.connect(filter).connect(env).connect(destination);
  source.start(at, Math.random() * 0.5);
  source.stop(at + length + 0.02);
}

// Campanita metálica (moneda, hielo): el tono y sus armónicos "de campana", que se apagan rápido.
function bell(destination, at, frequency, level, length = 0.35) {
  [[1, 1], [2.76, 0.45], [5.4, 0.2]].forEach(([ratio, share]) => tone(destination, at, { from: frequency * ratio, length: length / ratio ** 0.3, level: level * share, attack: 0.002 }));
}

const random = (low, high) => low + Math.random() * (high - low);

const FX_SOUNDS = {
  // Eléctrico: chisporroteo de descargas y un "zzzap" que cae.
  rayo(out, at, power) {
    for (let index = 0; index < 10; index += 1) {
      const when = at + index * 0.03 + random(0, 0.02);
      tone(out, when, { type: "sawtooth", from: random(90, 220), to: 50, length: 0.045, level: 0.22 * power });
      hiss(out, when, { type: "highpass", from: random(3000, 6500), length: 0.025, level: 0.4 * power });
    }
    tone(out, at, { type: "square", from: 2200, to: 110, length: 0.3, level: 0.1 * power });
    hiss(out, at, { type: "bandpass", from: 5000, to: 900, q: 3, length: 0.35, level: 0.25 * power });
  },
  // Fuego: llamarada que sube (soplido) y brasas que crepitan.
  fuego(out, at, power) {
    hiss(out, at, { type: "lowpass", from: 260, to: 3400, length: 0.55, level: 0.75 * power, attack: 0.06 });
    tone(out, at, { from: 95, to: 38, length: 0.4, level: 0.5 * power });
    for (let index = 0; index < 16; index += 1) {
      hiss(out, at + random(0.05, 0.75), { type: "highpass", from: random(1800, 4200), length: random(0.01, 0.03), level: random(0.15, 0.4) * power });
    }
  },
  // Galaxia: barrido cósmico que cae, con un brillo de estrellas por encima.
  galaxia(out, at, power) {
    [0, 7, 12, 19].forEach((semitones, index) => {
      const ratio = 2 ** (semitones / 12);
      tone(out, at + index * 0.025, { type: index % 2 ? "triangle" : "sine", from: 900 * ratio, to: 160 * ratio, length: 1, level: 0.11 * power, attack: 0.03 });
    });
    hiss(out, at, { type: "bandpass", from: 6000, to: 400, q: 2, length: 0.9, level: 0.2 * power, attack: 0.05 });
    for (let index = 0; index < 9; index += 1) tone(out, at + random(0.08, 0.7), { from: random(2600, 5200), length: 0.12, level: 0.05 * power });
  },
  // Oro: lluvia de monedas que tintinean.
  oro(out, at, power) {
    const coins = Math.round(8 + power * 8);
    for (let index = 0; index < coins; index += 1) {
      bell(out, at + random(0, 0.55) * (index / coins + 0.3), random(2300, 4300), random(0.08, 0.16) * power);
    }
    hiss(out, at, { type: "highpass", from: 7000, length: 0.12, level: 0.15 * power });
  },
  // Hielo: crujido de cristal y tintineos agudos.
  hielo(out, at, power) {
    hiss(out, at, { type: "highpass", from: 4500, length: 0.07, level: 0.55 * power });
    hiss(out, at + 0.04, { type: "bandpass", from: 7000, to: 2500, q: 1.5, length: 0.35, level: 0.3 * power });
    for (let index = 0; index < 7; index += 1) bell(out, at + random(0.02, 0.4), random(3200, 6400), 0.07 * power, 0.25);
  },
  // Estrellas: arpegio que sube, como un hechizo.
  estrellas(out, at, power) {
    [1320, 1568, 1760, 2093, 2637, 3136].forEach((frequency, index) => {
      tone(out, at + index * 0.055, { type: "triangle", from: frequency, length: 0.35, level: 0.12 * power, attack: 0.006 });
      tone(out, at + index * 0.055, { from: frequency * 2, length: 0.2, level: 0.04 * power });
    });
  },
};

// Sonido del efecto de un golpe: más fuerte en el remate que en la recepción o la colocación.
export function playFx(name, action, { volume = 1, pan = 0 } = {}) {
  if (!ready()) return;
  const recipe = FX_SOUNDS[name];
  if (!recipe) return;
  const power = action === "remate" ? 1 : 0.65;
  const out = output(Math.min(0.55, volume * 0.75), pan);
  recipe(out, context.currentTime + 0.01, power);
}

// El balón bota en el suelo: más fuerte cuanto más rápido llega.
export function playBounce({ strength = 1, volume = 1, pan = 0 } = {}) {
  if (!ready()) return;
  const level = Math.max(0.05, Math.min(1, strength));
  const at = context.currentTime + 0.005;
  const out = output(volume * level, pan);
  thump(out, at, { from: 150, to: 50, length: 0.14, level: 0.85 });
  slap(out, at, { type: "bandpass", frequency: 800, q: 0.8, length: 0.06, level: 0.55 });
}

// Un paso: golpecito de zapatilla y, corriendo, alguna vez el chirrido de la goma en la pista.
export function playStep({ run = 0, volume = 1, pan = 0 } = {}) {
  if (!ready()) return;
  const at = context.currentTime + 0.005;
  const out = output(volume * (0.35 + run * 0.4), pan);
  slap(out, at, { type: "bandpass", frequency: 380 + Math.random() * 160, q: 1.4, length: 0.05, level: 0.5 });
  if (run > 0.6 && Math.random() < 0.18) {
    const osc = context.createOscillator();
    osc.type = "triangle";
    const pitch = 2100 + Math.random() * 900;
    osc.frequency.setValueAtTime(pitch, at);
    osc.frequency.linearRampToValueAtTime(pitch * 1.12, at + 0.07);
    const env = context.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(0.05, at + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.09);
    osc.connect(env).connect(out);
    osc.start(at);
    osc.stop(at + 0.11);
  }
}


// Foto del audio ahora mismo, para enseñarla en pantalla (menú → Diagnóstico de sonido).
export function soundReport() {
  const nav = typeof navigator !== "undefined" ? navigator : {};
  const loop = silentLoop;
  return {
    "Sonido de la app": soundEnabled() ? "encendido" : "apagado",
    "Audio de la app": context ? `${context.state} (reloj ${context.currentTime.toFixed(2)} s)` : "no creado (aún no has tocado nada)",
    "Audio mudo en bucle": loop ? (loop.paused ? "parado" : "sonando") + (loop.error ? ` · error ${loop.error.code}` : "") : "no creado",
    "Sesión de audio del iPhone": nav.audioSession ? `${nav.audioSession.type} · ${nav.audioSession.state ?? "sin estado"}` : "no disponible (iOS anterior a 17)",
    "App instalada": nav.standalone || (typeof matchMedia !== "undefined" && matchMedia("(display-mode: standalone)").matches) ? "sí" : "no (pestaña de Safari)",
    "Pantalla": typeof document !== "undefined" ? document.visibilityState : "?",
    "Sistema": (nav.userAgent ?? "").replace(/^Mozilla\/5.0 /, "").slice(0, 80),
  };
}
export const soundEvents = () => [...events];

// Pruebas para saber qué camino de audio funciona: Web Audio (lo que usan los golpes y la voz de Rotta) y un <audio>
// normal. Cada una suena una vez; se pregunta a la persona cuál oyó.
export async function testWebAudio() {
  const audio = unlockSound();
  if (!audio) return "este navegador no tiene Web Audio";
  if (audio.state !== "running") await Promise.race([audio.resume().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 800))]);
  soundLog(`prueba Web Audio, estado ${audio.state}`);
  if (audio.state !== "running") return `el audio no arranca (estado: ${audio.state})`;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.frequency.value = 660;
  gain.gain.value = 0.25;
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start();
  oscillator.stop(audio.currentTime + 0.45);
  return "enviado";
}

export async function testAudioElement() {
  // Un pitido de 0,45 s hecho a mano (WAV de 8 bits).
  const rate = 8000;
  const count = Math.floor(rate * 0.45);
  const bytes = new Uint8Array(44 + count);
  const view = new DataView(bytes.buffer);
  const text = (offset, value) => [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + count, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, "data");
  view.setUint32(40, count, true);
  for (let index = 0; index < count; index += 1) bytes[44 + index] = 128 + Math.round(70 * Math.sin((2 * Math.PI * 440 * index) / rate));
  const url = URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
  try {
    const element = new window.Audio(url);
    await element.play();
    soundLog("prueba <audio>: play() aceptado");
    element.onended = () => URL.revokeObjectURL(url);
    return "enviado";
  } catch (error) {
    soundLog(`prueba <audio>: ${error?.name ?? "error"}`);
    return `el navegador la ha rechazado (${error?.name ?? "error"})`;
  }
}

// Un audio ya hecho (AudioBuffer) a un archivo WAV de 16 bits, para poder sonar con un <audio> normal.
export function wavFromBuffer(buffer) {
  const samples = buffer.getChannelData(0);
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  const text = (offset, value) => [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) => view.setInt16(44 + index * 2, Math.max(-1, Math.min(1, sample)) * 32767, true));
  return new Blob([bytes], { type: "audio/wav" });
}

// Prueba 3: el sonido se fabrica sin altavoz (OfflineAudioContext) y suena con un <audio>. Si esta se oye y la 1 no, el
// sonido de la app puede ir por aquí cuando Web Audio no arranca.
export async function testRenderedAudio() {
  const Offline = window.OfflineAudioContext ?? window.webkitOfflineAudioContext;
  if (!Offline) return "este navegador no puede fabricar sonidos aparte";
  try {
    const rate = 44100;
    const offline = new Offline(1, Math.floor(rate * 0.45), rate);
    const oscillator = offline.createOscillator();
    const gain = offline.createGain();
    oscillator.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, 0);
    gain.gain.exponentialRampToValueAtTime(0.4, 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, 0.44);
    oscillator.connect(gain).connect(offline.destination);
    oscillator.start();
    const buffer = await offline.startRendering();
    const url = URL.createObjectURL(wavFromBuffer(buffer));
    const element = new window.Audio(url);
    await element.play();
    element.onended = () => URL.revokeObjectURL(url);
    soundLog("prueba 3: sonido fabricado y reproducido");
    return "enviado";
  } catch (error) {
    soundLog(`prueba 3: ${error?.name ?? "error"}`);
    return `no se pudo (${error?.name ?? "error"})`;
  }
}
