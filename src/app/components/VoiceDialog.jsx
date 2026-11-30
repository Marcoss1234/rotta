import { useEffect, useState } from "react";
import { Check, Volume2 } from "lucide-react";
import { Dialog } from "@/app/ui/index.js";
import { PITCH_RANGE, RATE_RANGE, VOICE_STYLES, getVoiceConfig, isVoiceOn, onVoicesChanged, setVoiceConfig, setVoiceOn, spanishVoices, speak } from "@/app/speech.js";

const SAMPLE = "¡Hola! Así sueno yo. ¿Vamos a entrenar?";

// Ajustes de la voz de tu personaje: encenderla o apagarla, el estilo (tono y ritmo) y la voz del móvil.
export default function VoiceDialog({ onClose, onChange }) {
  const [on, setOn] = useState(isVoiceOn);
  const [config, setConfig] = useState(getVoiceConfig);
  const [voices, setVoices] = useState(spanishVoices);
  useEffect(() => onVoicesChanged(() => setVoices(spanishVoices())), []);

  const update = (changes, { sample = true } = {}) => {
    setVoiceConfig(changes);
    setConfig(getVoiceConfig());
    // Se oye al momento, para elegir a oído.
    if (sample) setTimeout(() => speak(SAMPLE), 0);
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
  const toggle = () => {
    const next = !on;
    setVoiceOn(next);
    setOn(next);
    onChange?.(next);
    if (next) setTimeout(() => speak(SAMPLE), 0);
  };
  const chip = (selected) =>
    `inline-flex min-h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-ui ${selected ? "bg-club text-on-club" : "bg-raised text-ink hover:bg-ink/10"}`;
  const current = config.voiceURI && voices.some((voice) => voice.voiceURI === config.voiceURI) ? config.voiceURI : voices[0]?.voiceURI;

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
                    onClick={() => update({ voiceURI: voice.voiceURI })}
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
            <p className="text-xs text-ink-muted">Las voces que dicen «natural», «mejorada» o «Google» suelen sonar mejor.</p>
          </section>
        </div>
      </div>
    </Dialog>
  );
}
