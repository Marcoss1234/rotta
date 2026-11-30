// Voces de Rotta: voces neuronales gratuitas (Piper) que se generan en el propio móvil.
// Nada de esto se carga hasta que alguien pide descargar una voz (panel del altavoz): el modelo de la voz (15 o 22 MB)
// se guarda en el móvil y el programa que convierte texto en sonido se baja de una dirección pública la primera vez.
// Si algo falla, quien llama usa la voz del móvil: aquí nunca se bloquea la app.
//
// Créditos y licencias (se enseñan también en el panel de voz):
//  - Sharvard (hombre y mujer): Universidad de Edimburgo, licencia CC BY 3.0.
//  - Ligera: dominio público (comprimida por Rotta).
//  - Piper: MIT. El conversor de texto a sonido usa espeak-ng (GPL-3.0): se carga desde su dirección pública, no va
//    dentro de la app.

// `local`: va en la propia app (public/voces); `path`: se baja de Hugging Face.
// Las dos van comprimidas (8 bits): Sharvard de 77 a 22 MB y Ligera de 28 a 15 MB. Marcos las oyó y le valen; la Ligera
// comprimida tiene un ruidillo de fondo (pendiente de mejorar si se quiere algo más profesional).
export const PIPER_MODELS = {
  sharvard: { local: "voces/es_ES-sharvard-medium-q8", sizeMB: 22 },
  carlfm: { local: "voces/es_ES-carlfm-x_low-q8", sizeMB: 15 },
};

// `speaker`: la voz de Sharvard trae dos (0 = hombre, 1 = mujer).
export const PIPER_VOICES = [
  { id: "rotta-mujer", name: "Rotta · Mujer", model: "sharvard", speaker: 1 },
  { id: "rotta-hombre", name: "Rotta · Hombre", model: "sharvard", speaker: 0 },
  { id: "rotta-ligera", name: "Rotta · Ligera", model: "carlfm", speaker: 0 },
];

export const piperVoice = (id) => PIPER_VOICES.find((voice) => voice.id === id) ?? null;

const settings = {
  // La propia app (vacío = el mismo sitio donde está la app).
  appBase: "",
  // Dónde están los modelos, el conversor de texto a sonido y el motor de cálculo (ONNX). Se pueden cambiar (pruebas).
  modelsBase: "https://huggingface.co/rhasspy/piper-voices/resolve/main",
  phonemizeBase: "https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize",
  ortBase: "https://cdnjs.cloudflare.com/ajax/libs/onnxruntime-web/1.18.0/",
};

export function configurePiper(changes) {
  Object.assign(settings, changes);
}
// Gancho para pruebas: una página puede fijar `window.__ROTTA_PIPER__` antes de cargar para usar otras direcciones.
if (typeof window !== "undefined" && window.__ROTTA_PIPER__) configurePiper(window.__ROTTA_PIPER__);

export const canUsePiper = () =>
  typeof window !== "undefined" && typeof caches !== "undefined" && typeof WebAssembly !== "undefined" && typeof Audio !== "undefined";

const MODELS_CACHE = "rotta-piper-modelos-v1";
const AUDIO_CACHE = "rotta-piper-audios-v1";
const AUDIO_LIMIT = 120;
const urlsOf = (model) => {
  const entry = PIPER_MODELS[model];
  const base = entry.local ? `${settings.appBase}/${entry.local}` : `${settings.modelsBase}/${entry.path}`;
  return { onnx: `${base}.onnx`, json: `${base}.onnx.json` };
};

// ---------- Modelos guardados en el móvil (Cache API: vale también en iPhone) ----------

export async function installedModels() {
  if (!canUsePiper()) return [];
  try {
    const cache = await caches.open(MODELS_CACHE);
    const found = [];
    for (const model of Object.keys(PIPER_MODELS)) {
      const { onnx, json } = urlsOf(model);
      if ((await cache.match(onnx)) && (await cache.match(json))) found.push(model);
    }
    return found;
  } catch {
    return [];
  }
}

// Descarga un modelo (con el avance de 0 a 1) y lo guarda. Lanza un error si falla; no deja medio descargado.
export async function downloadModel(model, onProgress) {
  const { onnx, json } = urlsOf(model);
  const cache = await caches.open(MODELS_CACHE);
  try {
    const config = await fetch(json);
    if (!config.ok) throw new Error(`No se pudo bajar la voz (${config.status})`);
    await cache.put(json, config);
    const response = await fetch(onnx);
    if (!response.ok || !response.body) throw new Error(`No se pudo bajar la voz (${response.status})`);
    const total = Number(response.headers.get("Content-Length")) || PIPER_MODELS[model].sizeMB * 1024 * 1024;
    const reader = response.body.getReader();
    const chunks = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      loaded += value.length;
      onProgress?.(Math.min(1, loaded / total));
    }
    await cache.put(onnx, new Response(new Blob(chunks), { headers: { "Content-Type": "application/octet-stream" } }));
    onProgress?.(1);
  } catch (error) {
    await Promise.all([cache.delete(onnx), cache.delete(json)]).catch(() => {});
    throw error;
  }
}

export async function removeModel(model) {
  const { onnx, json } = urlsOf(model);
  const cache = await caches.open(MODELS_CACHE);
  await Promise.all([cache.delete(onnx), cache.delete(json)]);
  if (loaded?.model === model) loaded = null;
}

// ---------- Texto a sonido ----------

let ortPromise = null;
const loadOrt = () => {
  ortPromise ??= import("onnxruntime-web").then((ort) => {
    ort.env.wasm.wasmPaths = settings.ortBase;
    // Sin cabeceras especiales del servidor no hay hilos en paralelo: un solo hilo (vale igual para frases cortas).
    ort.env.wasm.numThreads = 1;
    return ort;
  });
  return ortPromise;
};

let phonemizerPromise = null;
const loadPhonemizer = () => {
  phonemizerPromise ??= new Promise((resolve, reject) => {
    if (window.createPiperPhonemize) {
      resolve(window.createPiperPhonemize);
      return;
    }
    const script = document.createElement("script");
    script.src = `${settings.phonemizeBase}.js`;
    script.onload = () => (window.createPiperPhonemize ? resolve(window.createPiperPhonemize) : reject(new Error("Conversor de voz no disponible")));
    script.onerror = () => reject(new Error("No se pudo cargar el conversor de voz"));
    document.head.appendChild(script);
  }).catch((error) => {
    phonemizerPromise = null;
    throw error;
  });
  return phonemizerPromise;
};

// El texto a los números que entiende la voz (usa espeak-ng, por eso va aparte).
async function phonemeIds(text, language) {
  const create = await loadPhonemizer();
  return new Promise((resolve, reject) => {
    create({
      print: (line) => {
        try {
          resolve(JSON.parse(line).phoneme_ids);
        } catch (error) {
          reject(error);
        }
      },
      printErr: (line) => reject(new Error(line)),
      locateFile: (file) => (file.endsWith(".wasm") ? `${settings.phonemizeBase}.wasm` : file.endsWith(".data") ? `${settings.phonemizeBase}.data` : file),
    })
      .then((module) => module.callMain(["-l", language, "--input", JSON.stringify([{ text: text.trim() }]), "--espeak_data", "/espeak-ng-data"]))
      .catch(reject);
  });
}

// Se guarda la voz cargada para no volver a leer 15-22 MB en cada frase.
let loaded = null;
async function loadModel(model) {
  if (loaded?.model === model) return loaded;
  const ort = await loadOrt();
  const cache = await caches.open(MODELS_CACHE);
  const { onnx, json } = urlsOf(model);
  const [modelResponse, configResponse] = await Promise.all([cache.match(onnx), cache.match(json)]);
  if (!modelResponse || !configResponse) throw new Error("La voz no está descargada");
  const config = await configResponse.json();
  const session = await ort.InferenceSession.create(new Uint8Array(await modelResponse.arrayBuffer()), { executionProviders: ["wasm"] });
  loaded = { model, ort, config, session };
  return loaded;
}

export function wavFrom(samples, sampleRate) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (offset, value) => [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) => view.setInt16(44 + index * 2, Math.max(-1, Math.min(1, sample)) * 32767, true));
  return new Blob([view.buffer], { type: "audio/wav" });
}

// Una clave corta para recordar el audio de cada frase.
function hashOf(text) {
  let h = 5381;
  for (let index = 0; index < text.length; index += 1) h = ((h << 5) + h + text.charCodeAt(index)) >>> 0;
  return h.toString(36);
}

async function remember(cache, key, blob) {
  await cache.put(key, new Response(blob, { headers: { "Content-Type": "audio/wav" } }));
  const keys = await cache.keys();
  // Si se acumulan demasiadas frases, se borran las más antiguas.
  await Promise.all(keys.slice(0, Math.max(0, keys.length - AUDIO_LIMIT)).map((request) => cache.delete(request)));
}

// Genera el audio (WAV) de una frase con una de las voces de Rotta. Las frases ya generadas salen al instante.
export async function synthesize(text, voiceId) {
  const voice = piperVoice(voiceId);
  if (!voice) throw new Error("Voz desconocida");
  const audios = await caches.open(AUDIO_CACHE);
  const key = `https://rotta.local/piper/${voice.id}/${hashOf(text)}`;
  const saved = await audios.match(key);
  if (saved) return saved.blob();

  const { ort, config, session } = await loadModel(voice.model);
  const ids = await phonemeIds(text, config.espeak.voice);
  const inputs = {
    input: new ort.Tensor("int64", BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
    input_lengths: new ort.Tensor("int64", BigInt64Array.from([BigInt(ids.length)])),
    scales: new ort.Tensor("float32", Float32Array.from([config.inference.noise_scale, config.inference.length_scale, config.inference.noise_w])),
  };
  if (Object.keys(config.speaker_id_map ?? {}).length) inputs.sid = new ort.Tensor("int64", BigInt64Array.from([BigInt(voice.speaker)]));
  const { output } = await session.run(inputs);
  const blob = wavFrom(output.data, config.audio.sample_rate);
  remember(audios, key, blob).catch(() => {});
  return blob;
}
