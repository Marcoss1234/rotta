// Mantiene el sonido encendido en el iPhone: el navegador lo deja «suspendido» o «interrumpido» (llamada, otra app con
// audio, volver de segundo plano) y solo se reactiva con un toque de verdad (al levantar el dedo, no al apoyarlo).
import { unlockSound } from "@/app/components/board/boardSounds.js";

const GESTURES = ["touchend", "pointerup", "click", "keydown"];
let installed = false;

export function installAudioUnlock(target = typeof window === "undefined" ? null : window) {
  if (installed || !target) return;
  installed = true;
  const unlock = () => {
    try {
      unlockSound();
    } catch {
      // Sin sonido no pasa nada.
    }
  };
  GESTURES.forEach((name) => target.addEventListener(name, unlock, { capture: true, passive: true }));
}

export function resetAudioUnlockForTests() {
  installed = false;
}
