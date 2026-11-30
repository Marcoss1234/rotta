import { useEffect, useMemo, useState } from "react";
import { Check, Download, Trash2, Volume2 } from "lucide-react";
import { Dialog } from "@/app/ui/index.js";
import { PIPER_MODELS, PIPER_VOICES, canUsePiper, downloadModel, installedModels, removeModel } from "@/app/piper/piperEngine.js";
import {
  PITCH_RANGE,
  RATE_RANGE,
  VOICE_STYLES,
  getVoiceConfig,
  installedModelFlags,
  isVoiceOn,
  onVoicesChanged,
  setInstalledModelFlags,
  setVoiceConfig,
  setVoiceOn,
  spanishVoices,
  speak,
} from "@/app/speech.js";

const SAMPLE = "¡Hola! Así sueno yo. ¿Vamos a entrenar?";

// Ajustes de la voz de tu personaje: encenderla o apagarla, las voces de Rotta (descarga opcional), el estilo (tono y
// ritmo) y las voces del móvil.
export default function VoiceDialog({ onClose, onChange }) {
  const [on, setOn] = useState(isVoiceOn);
  const [config, setConfig] = useState(getVoiceConfig);
  const [voices, setVoices] = useState(spanishVoices);
  const [installed, setInstalled] = useState(installedModelFlags);
  const [downloading, setDownloading] = useState(null); // { model, progress }
  const [error, setError] = useState("");
  const rottaAvailable = useMemo(canUsePiper, []);
  useEffect(() => onVoicesChanged(() => setVoices(spanishVoices())), []);
  // Lo que hay de verdad en el móvil (por si se han borrado los datos del navegador).
  useEffect(() => {
    installedModels().then((list) => {
      setInstalledModelFlags(list);
      setInstalled(list);
    });
  }, []);

  const update = (changes, { sample = true } = {}) => {
    setVoiceConfig(changes);
    setConfig(getVoiceConfig());
    // Se oye al momento, para elegir a oído.
    if (sample) setTimeout(() => speak(SAMPLE), 0);
  };
  const toggle = () => {
    const next = !on;
    setVoiceOn(next);
    setOn(next);
    onChange?.(next);
    if (next) setTimeout(() => speak(SAMPLE), 0);
  };
  const refreshInstalled = async () => {
    const list = await installedModels();
    setInstalledModelFlags(list);
    setInstalled(list);
  };
  const download = async (model) => {
    setError("");
    setDownloading({ model, progress: 0 });
    try {
      await downloadModel(model, (progress) => setDownloading({ model, progress }));
      await refreshInstalled();
    } catch {
      setError("No se ha podido descargar la voz. Comprueba la conexión y vuelve a intentarlo.");
    } finally {
      setDownloading(null);
    }
  };
  const remove = async (model) => {
    await removeModel(model).catch(() => {});
    await refreshInstalled();
    // Si estaba usando una voz de ese modelo, vuelve a la del móvil.
    if (PIPER_VOICES.find((voice) => voice.id === config.piperVoice)?.model === model) update({ piperVoice: null }, { sample: false });
  };

  // Los deslizadores cambian el valor al moverlos y se oye al soltarlos (si no, hablaría cien veces por segundo).
  const slider = (label, field, range, low, high) => (
    <label className="block space-y-1">
      <span className="flex items-baseline justify-between text-sm">
        <span className="font-bold text-ink">{label}</span>
        <span className="text-xs text-ink-muted">{Math.round(config[field] * 100)} %</span>
      </span>
      <input
        type="range"
        min={range.min}
        max={range.max}
        step={range.step}
        value={config[field]}
        onChange={(event) => update({ [field]: Number(event.target.value) }, { sample: false })}
        onPointerUp={() => speak(SAMPLE)}
        onKeyUp={() => speak(SAMPLE)}
        className="h-8 w-full accent-[rgb(var(--c-club-ui))]"
      />
      <span className="flex justify-between text-xs text-ink-muted">
        <span>{low}</span>
        <span>{high}</span>
      </span>
    </label>
  );
  const chip = (selected) =>
    `inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-ui ${selected ? "bg-club text-on-club" : "bg-raised text-ink hover:bg-ink/10"}`;
  const usingRotta = Boolean(config.piperVoice) && installed.includes(PIPER_VOICES.find((voice) => voice.id === config.piperVoice)?.model);
  const current = !usingRotta && config.voiceURI && voices.some((voice) => voice.voiceURI === config.voiceURI) ? config.voiceURI : usingRotta ? null : voices[0]?.voiceURI;

  return (
    <Dialog title="La voz de mi personaje" description="Elige cómo suena. Cada cambio se oye al momento." onClose={onClose} placement="auto">
      <div className="space-y-5">
        <button type="button" role="switch" aria-checked={on} onClick={toggle} className="flex min-h-12 w-full items-center justify-between gap-3 rounded-card bg-raised px-4 text-left font-semibold text-ink">
          <span>Que hable en voz alta</span>
          <span aria-hidden="true" className={`relative h-7 w-12 rounded-full transition-ui ${on ? "bg-club" : "bg-ink/20"}`}>
            <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white transition-ui ${on ? "left-[1.4rem]" : "left-0.5"}`} />
          </span>
        </button>

        <div className={on ? "space-y-5" : "pointer-events-none space-y-5 opacity-40"}>
          {rottaAvailable && (
            <section aria-label="Voces de Rotta" className="space-y-2">
              <h3 className="text-sm font-bold text-ink">Voces de Rotta</h3>
              <p className="text-xs text-ink-muted">Suenan mucho más naturales que las del móvil. Se descargan una vez, se guardan en tu móvil y no gastan datos después.</p>
              <div className="space-y-1.5">
                {PIPER_VOICES.map((voice) => {
                  const ready = installed.includes(voice.model);
                  const selected = usingRotta && config.piperVoice === voice.id;
                  const busy = downloading?.model === voice.model;
                  return (
                    <div key={voice.id} className={`flex min-h-12 items-center gap-2 rounded-control px-3 ${selected ? "bg-club-soft" : "bg-raised"}`}>
                      <button
                        type="button"
                        disabled={!ready}
                        aria-pressed={selected}
                        onClick={() => update({ piperVoice: voice.id })}
                        className={`flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left text-sm ${selected ? "font-bold text-club-ui" : "text-ink"} disabled:opacity-60`}
                      >
                        <span className="truncate">{voice.name}</span>
                        {selected && <Volume2 aria-hidden="true" className="h-4 w-4 shrink-0" />}
                      </button>
                      {ready ? (
                        <button type="button" onClick={() => remove(voice.model)} aria-label={`Quitar ${voice.name} de mi móvil`} className="flex h-9 w-9 items-center justify-center rounded-full text-ink-muted transition-ui hover:bg-ink/10 hover:text-ink">
                          <Trash2 aria-hidden="true" className="h-4 w-4" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(downloading)}
                          onClick={() => download(voice.model)}
                          className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full bg-club px-3 text-xs font-bold text-on-club transition-ui hover:opacity-90 disabled:opacity-50"
                        >
                          <Download aria-hidden="true" className="h-4 w-4" />
                          {busy ? `${Math.round((downloading.progress ?? 0) * 100)} %` : `Descargar · ${PIPER_MODELS[voice.model].sizeMB} MB`}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              {error && <p role="alert" className="text-xs font-semibold text-danger-text">{error}</p>}
              <p className="text-xs text-ink-muted">Mujer y Hombre comparten la misma descarga. La primera frase tarda unos segundos en prepararse. Mejor con wifi.</p>
            </section>
          )}

          {usingRotta ? (
            <section aria-label="Velocidad" className="space-y-3">
              <h3 className="text-sm font-bold text-ink">A tu gusto</h3>
              {slider("Velocidad", "rate", RATE_RANGE, "Más lenta", "Más rápida")}
            </section>
          ) : (
            <>
              <section aria-label="Estilo" className="space-y-2">
                <h3 className="text-sm font-bold text-ink">Estilo</h3>
                <div className="flex flex-wrap gap-2">
                  {VOICE_STYLES.map((style) => (
                    <button key={style.id} type="button" aria-pressed={config.style === style.id} onClick={() => update({ style: style.id })} className={chip(config.style === style.id)}>
                      {config.style === style.id && <Check aria-hidden="true" className="h-4 w-4" />}
                      {style.label}
                    </button>
                  ))}
                </div>
              </section>

              <section aria-label="Ajustes finos" className="space-y-3">
                <h3 className="text-sm font-bold text-ink">A tu gusto</h3>
                {slider("Tono", "pitch", PITCH_RANGE, "Más grave", "Más aguda")}
                {slider("Velocidad", "rate", RATE_RANGE, "Más lenta", "Más rápida")}
                <p className="text-xs text-ink-muted">Si no notas cambio en el tono, tu móvil no lo permite con esa voz: prueba con otra de la lista.</p>
              </section>
            </>
          )}

          <section aria-label="Voz del móvil" className="space-y-2">
            <h3 className="text-sm font-bold text-ink">Voz del móvil</h3>
            {voices.length === 0 ? (
              <p className="text-sm text-ink-muted">Tu móvil no tiene voces en español instaladas. Puedes añadirlas en los ajustes del móvil (Accesibilidad → Voz).</p>
            ) : (
              <div className="max-h-56 space-y-1.5 overflow-y-auto">
                {voices.map((voice) => (
                  <button
                    key={voice.voiceURI}
                    type="button"
                    aria-pressed={current === voice.voiceURI}
                    onClick={() => update({ voiceURI: voice.voiceURI, piperVoice: null })}
                    className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-control px-3 text-left text-sm transition-ui ${current === voice.voiceURI ? "bg-club-soft font-bold text-club-ui" : "bg-raised text-ink hover:bg-ink/10"}`}
                  >
                    <span className="min-w-0 truncate">{voice.name}</span>
                    <span className="flex shrink-0 items-center gap-1 text-xs text-ink-muted">
                      {voice.lang}
                      {current === voice.voiceURI && <Volume2 aria-hidden="true" className="h-4 w-4" />}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          <p className="text-[11px] leading-snug text-ink-muted">
            Créditos: voces Rotta Mujer y Hombre basadas en Sharvard (Universidad de Edimburgo, licencia CC BY 3.0, comprimida por Rotta); Rotta Ligera, de dominio público y también comprimida. Motor Piper (MIT).
          </p>
        </div>
      </div>
    </Dialog>
  );
}
