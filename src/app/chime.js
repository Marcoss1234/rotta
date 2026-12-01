// Un sonido corto y alegre al conseguir algo (sin archivos: se genera). Respeta el interruptor de sonido del personaje.
// Usa el audio ya desbloqueado de la app (boardSounds): en el iPhone, uno nuevo creado después de esperar al servidor nacería mudo.
import { soundOutputReady } from "@/app/components/board/boardSounds.js";
import { isVoiceOn } from "@/app/speech.js";

// Notas en Hz: un arpegio que sube; si es de estrellas, termina con una nota aguda más.
const NOTES = [523.25, 659.25, 783.99, 1046.5];
const STAR_NOTES = [...NOTES, 1318.5];

export async function playChime({ star = false } = {}) {
  if (!isVoiceOn()) return;
  try {
    const output = await soundOutputReady();
    if (!output) return;
    const { context, master } = output;
    (star ? STAR_NOTES : NOTES).forEach((frequency, index) => {
      const start = context.currentTime + index * 0.09;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = "triangle";
      oscillator.frequency.value = frequency;
      // Entra y sale suave y bajito: que anime, no que moleste.
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.09, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);
      oscillator.connect(gain).connect(master);
      oscillator.start(start);
      oscillator.stop(start + 0.4);
    });
  } catch {
    // Sin sonido no pasa nada: la animación sigue.
  }
}
