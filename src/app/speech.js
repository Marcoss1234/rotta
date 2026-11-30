// Voz del personaje: usa la voz del propio móvil (sin servicios externos ni coste).
// Se puede silenciar con el altavoz de la tarjeta; la elección se guarda en el móvil.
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

export function stopSpeaking() {
  current += 1;
  setSpeaking(false);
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

function spanishVoice() {
  const voices = window.speechSynthesis.getVoices();
  return voices.find((voice) => voice.lang === "es-ES") ?? voices.find((voice) => voice.lang.toLowerCase().startsWith("es")) ?? null;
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
function speakOnNextTouch(text) {
  waiting = text;
  const go = () => {
    window.removeEventListener("pointerdown", go);
    const pending = waiting;
    waiting = null;
    if (pending && isVoiceOn()) speak(pending, { retry: false });
  };
  window.addEventListener("pointerdown", go, { once: true });
}

export function speak(text, { retry = true } = {}) {
  if (!canSpeak() || !isVoiceOn() || !text) return;
  try {
    const synth = window.speechSynthesis;
    synth.cancel();
    const mine = ++current;
    const utterance = new SpeechSynthesisUtterance(spokenText(text));
    utterance.lang = "es-ES";
    const voice = spanishVoice();
    if (voice) utterance.voice = voice;
    utterance.rate = 1.05;
    utterance.pitch = 1.1;
    utterance.onstart = () => mine === current && setSpeaking(true);
    utterance.onend = () => mine === current && setSpeaking(false);
    utterance.onerror = (event) => {
      if (mine === current) setSpeaking(false);
      if (retry && event.error === "not-allowed") speakOnNextTouch(text);
    };
    synth.speak(utterance);
  } catch {
    // Si la voz falla, el texto del bocadillo sigue ahí.
  }
}
