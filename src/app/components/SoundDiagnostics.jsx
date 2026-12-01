import { useState } from "react";
import { Dialog } from "@/app/ui/index.js";
import { soundEvents, soundReport, testAudioElement, testRenderedAudio, testWebAudio } from "@/app/components/board/boardSounds.js";

// Para saber por qué no suena: enseña cómo está el audio y deja probar los dos caminos (Web Audio y un <audio> normal).
// Se puede copiar el texto y mandármelo.
export default function SoundDiagnostics({ onClose }) {
  const [, refresh] = useState(0);
  const [results, setResults] = useState({});
  const run = async (key, test) => {
    const result = await test();
    setResults((current) => ({ ...current, [key]: result }));
    refresh((value) => value + 1);
  };
  const report = soundReport();
  const text = [
    ...Object.entries(report).map(([name, value]) => `${name}: ${value}`),
    ...Object.entries(results).map(([name, value]) => `Prueba ${name}: ${value}`),
    "Sucesos:",
    ...soundEvents(),
  ].join("\n");
  const button = "inline-flex min-h-11 items-center justify-center rounded-full bg-club px-5 text-sm font-bold text-on-club transition-ui hover:opacity-90";
  return (
    <Dialog title="Diagnóstico de sonido" description="Pulsa cada prueba y di qué oyes." onClose={onClose} placement="auto">
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} onClick={() => run("Web Audio", testWebAudio)}>
            Prueba 1 (pitido agudo)
          </button>
          <button type="button" className={button} onClick={() => run("audio normal", testAudioElement)}>
            Prueba 2 (pitido grave)
          </button>
          <button type="button" className={button} onClick={() => run("sonido fabricado", testRenderedAudio)}>
            Prueba 3 (pitido muy agudo)
          </button>
        </div>
        <p className="text-xs text-ink-muted">Dime cuáles oyes (1, 2, 3) o si no oyes ninguna. Mira también que el interruptor de silencio del lateral no esté en naranja.</p>
        <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-control bg-raised p-3 text-[11px] leading-snug text-ink">{text}</pre>
        <div className="flex gap-2">
          <button type="button" className={button} onClick={() => refresh((value) => value + 1)}>
            Actualizar
          </button>
          <button type="button" className={button} onClick={() => navigator.clipboard?.writeText(text).catch(() => {})}>
            Copiar
          </button>
        </div>
      </div>
    </Dialog>
  );
}
