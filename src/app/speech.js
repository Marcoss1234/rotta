// Voz del personaje: usa la voz del propio móvil (sin servicios externos ni coste) o, si la persona las ha descargado,
// una de las voces de Rotta (src/app/piper). Se puede silenciar con el altavoz de la tarjeta; la elección se guarda en el móvil.
import { playVoiceBlob } from "@/app/components/board/boardSounds.js";
import { installedModels, piperVoice, synthesize } from "@/app/piper/piperEngine.js";

const KEY = "rotta-voz";

export const canSpeak = () => typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";

export function isVoiceOn() {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setVoiceOn(on) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // Sin almacenamiento: vale solo hasta que se cierre la app.
  }
  if (!on) stopSpeaking();
}

// Estilos de voz: la misma voz del móvil con otro tono y ritmo (hay para escoger, y cada móvil trae sus voces).
export const VOICE_STYLES = [
  { id: "normal", label: "Normal", rate: 1, pitch: 1 },
  { id: "divertida", label: "Divertida", rate: 1.12, pitch: 1.5 },
  { id: "campeon", label: "Campeón/a", rate: 0.95, pitch: 0.7 },
  { id: "comentarista", label: "Comentarista", rate: 1.3, pitch: 1.05 },
  { id: "tranquila", label: "Tranquila", rate: 0.88, pitch: 1.1 },
];
const CONFIG_KEY = "rotta-voz-config";

// Límites de los deslizadores (la voz del navegador admite de 0 a 2 de tono y de 0,1 a 10 de velocidad).
export const PITCH_RANGE = { min: 0.4, max: 1.8, step: 0.05 };
export const RATE_RANGE = { min: 0.6, max: 1.6, step: 0.05 };
const clamp = (value, { min, max }, fallback) => (Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback);

// Estilo + tono y velocidad (los deslizadores). Sin ajuste propio, valen los del estilo.
export function getVoiceConfig() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? "{}") ?? {};
  } catch {
    saved = {};
  }
  const style = VOICE_STYLES.find((item) => item.id === saved.style) ?? VOICE_STYLES[0];
  return {
    voiceURI: typeof saved.voiceURI === "string" ? saved.voiceURI : null,
    // Voz de Rotta (descargada, mejor calidad) elegida; null = una voz del móvil.
    piperVoice: typeof saved.piperVoice === "string" ? saved.piperVoice : null,
    style: saved.style === "personalizado" ? "personalizado" : style.id,
    pitch: clamp(saved.pitch, PITCH_RANGE, style.pitch),
    rate: clamp(saved.rate, RATE_RANGE, style.rate),
  };
}

// Al escoger un estilo, se ponen su tono y su velocidad; al mover un deslizador, se queda el valor y el estilo pasa a «personalizado».
export function setVoiceConfig(changes) {
  const current = getVoiceConfig();
  let next = { ...current, ...changes };
  const style = VOICE_STYLES.find((item) => item.id === changes.style);
  if (style) next = { ...next, pitch: style.pitch, rate: style.rate };
  else if ("pitch" in changes || "rate" in changes) next = { ...next, style: "personalizado" };
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(next));
  } catch {
    // Sin almacenamiento: vale hasta que se cierre la app.
  }
}

// Qué modelos de las voces de Rotta están descargados (se apunta al descargar o quitar, y se comprueba al abrir el panel).
const INSTALLED_KEY = "rotta-piper-instalados";
export function installedModelFlags() {
  try {
    const list = JSON.parse(localStorage.getItem(INSTALLED_KEY) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
export function setInstalledModelFlags(models) {
  try {
    localStorage.setItem(INSTALLED_KEY, JSON.stringify(models));
  } catch {
    // Sin almacenamiento: se vuelve a comprobar la próxima vez.
  }
}

// Qué tan buena suena una voz: las «naturales», «neuronales» o «mejoradas» ganan a las robóticas de siempre.
function voiceScore(voice) {
  const name = `${voice.name} ${voice.voiceURI}`.toLowerCase();
  let score = 0;
  if (/natural|neural|premium|enhanced|mejorada|online|wavenet/.test(name)) score += 20;
  if (/google/.test(name)) score += 8;
  if (/compact|espeak|robot/.test(name)) score -= 10;
  if (voice.lang === "es-ES") score += 3;
  else if (/^es[-_](mx|us|419|ar|co)/i.test(voice.lang)) score += 2;
  if (voice.localService === false) score += 1;
  return score;
}

// Las voces en español del móvil, de mejor a peor.
export function spanishVoices() {
  if (!canSpeak()) return [];
  return window.speechSynthesis
    .getVoices()
    .filter((voice) => voice.lang.toLowerCase().startsWith("es"))
    .sort((a, b) => voiceScore(b) - voiceScore(a) || a.name.localeCompare(b.name));
}

// Las voces llegan con retraso en algunos móviles: avisa cuando cambian.
export function onVoicesChanged(listener) {
  if (!canSpeak()) return () => {};
  window.speechSynthesis.addEventListener("voiceschanged", listener);
  return () => window.speechSynthesis.removeEventListener("voiceschanged", listener);
}

let currentAudio = null;
function stopAudio() {
  if (!currentAudio) return;
  currentAudio.stop();
  currentAudio = null;
}

export function stopSpeaking() {
  current += 1;
  setSpeaking(false);
  stopAudio();
  if (canSpeak()) window.speechSynthesis.cancel();
}

// Lo que se lee en voz alta: «+10» se dice «más 10», sin signos raros.
export const spokenText = (text) =>
  text
    .replace(/\n+/g, " ")
    .replace(/\+(\d+)/g, "más $1")
    .replace(/[−-](\d+)/g, "menos $1")
    .replace(/…/g, "...")
    .replace(/\s+/g, " ")
    .trim();

// La que has elegido; si no, la que mejor suena.
function chosenVoice() {
  const voices = spanishVoices();
  const { voiceURI } = getVoiceConfig();
  return voices.find((voice) => voice.voiceURI === voiceURI) ?? voices[0] ?? null;
}

// Quién quiere saber si está hablando (para mover la boca del personaje mientras suena la voz).
let speakingNow = false;
let current = 0;
const listeners = new Set();
const setSpeaking = (value) => {
  if (speakingNow === value) return;
  speakingNow = value;
  listeners.forEach((listener) => listener(value));
};
export function subscribeSpeaking(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

let waiting = null;

// El móvil no deja hablar hasta que la persona toca algo: si se bloquea, se dice en el primer toque.
// En el iPhone solo cuenta como «toque» el momento de levantar el dedo (touchend, pointerup, click) o una tecla: con
// pointerdown el navegador sigue sin dejar sonar.
const TOUCH_EVENTS = ["touchend", "pointerup", "click", "keydown"];
function speakOnNextTouch(text) {
  waiting = text;
  const go = () => {
    TOUCH_EVENTS.forEach((name) => window.removeEventListener(name, go, true));
    const pending = waiting;
    waiting = null;
    if (pending && isVoiceOn()) speak(pending, { retry: false });
  };
  TOUCH_EVENTS.forEach((name) => window.addEventListener(name, go, { capture: true, passive: true }));
}

// Voz de Rotta (Piper): se genera en el móvil y suena por el audio de la app (el que se desbloqueó con un toque: en el iPhone
// un <audio> nuevo, que arranca después de generar la frase, lo bloquea el navegador). Si falla, habla la voz del móvil.
async function speakWithPiper(text, config, mine, retry) {
  try {
    if (!piperVoice(config.piperVoice)) throw new Error("Voz desconocida");
    const blob = await synthesize(spokenText(text), config.piperVoice);
    // Mientras se generaba, ha empezado otra frase o se ha silenciado: esta ya no se dice.
    if (mine !== current || !isVoiceOn()) return;
    const playing = await playVoiceBlob(blob, config.rate, () => mine === current && setSpeaking(true));
    if (mine !== current) {
      playing?.stop();
      return;
    }
    if (!playing) {
      // El audio aún no está desbloqueado (nadie ha tocado la pantalla): se dice en el primer toque.
      if (retry) speakOnNextTouch(text);
      return;
    }
    currentAudio = playing;
    playing.ended.then(() => {
      if (currentAudio === playing) currentAudio = null;
      if (mine === current) setSpeaking(false);
    });
  } catch {
    if (mine !== current) return;
    // La voz no está o falla: se comprueba qué hay descargado y habla la voz del móvil.
    installedModels().then(setInstalledModelFlags).catch(() => {});
    speakWithDevice(text, mine, retry);
  }
}

// Calienta la voz de Rotta elegida (carga el modelo y el motor) para que la primera frase no tarde tanto.
export function prepareVoice() {
  const config = getVoiceConfig();
  if (!isVoiceOn() || !config.piperVoice) return;
  const voice = piperVoice(config.piperVoice);
  if (voice && installedModelFlags().includes(voice.model)) synthesize("Hola.", voice.id).catch(() => {});
}

function speakWithDevice(text, mine, retry) {
  if (!canSpeak()) return;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    // En el iPhone, tras una llamada o una interrupción, la voz puede quedarse en pausa para siempre: se reanuda.
    synth.resume?.();
    let started = false;
    const utterance = new SpeechSynthesisUtterance(spokenText(text));
    utterance.lang = "es-ES";
    const voice = chosenVoice();
    if (voice) {
      // Si el móvil no acepta esa voz, habla con la de por defecto en vez de quedarse callado.
      try {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      } catch {
        utterance.lang = "es-ES";
      }
    }
    const { rate, pitch } = getVoiceConfig();
    utterance.rate = rate;
    utterance.pitch = pitch;
    utterance.onstart = () => {
      started = true;
      if (mine === current) setSpeaking(true);
    };
    utterance.onend = () => mine === current && setSpeaking(false);
    utterance.onerror = (event) => {
      if (mine === current) setSpeaking(false);
      if (retry && event.error === "not-allowed") speakOnNextTouch(text);
    };
    synth.speak(utterance);
    // El móvil a veces no avisa de que ha bloqueado la voz (sobre todo al abrir la app, sin tocar nada): si no ha
    // empezado a sonar, se dice en el primer toque.
    if (retry) setTimeout(() => !started && mine === current && isVoiceOn() && speakOnNextTouch(text), 1500);
  } catch {
    // Si la voz falla, el texto del bocadillo sigue ahí.
  }
}

export function speak(text, { retry = true } = {}) {
  if (!isVoiceOn() || !text) return;
  const config = getVoiceConfig();
  const chosen = piperVoice(config.piperVoice);
  const usePiper = Boolean(chosen) && installedModelFlags().includes(chosen.model);
  if (!usePiper && !canSpeak()) return;
  waiting = null;
  stopAudio();
  if (canSpeak()) window.speechSynthesis.cancel();
  const mine = ++current;
  if (usePiper) speakWithPiper(text, config, mine, retry);
  else speakWithDevice(text, mine, retry);
}
