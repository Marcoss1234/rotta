import { beforeEach, describe, expect, it, vi } from "vitest";

// Un AudioContext falso: cuenta cuántos se crean y deja controlar su estado y su reloj.
const created = [];
class FakeContext {
  constructor() {
    this.state = "suspended";
    this.currentTime = 0;
    this.sampleRate = 8000;
    this.destination = {};
    created.push(this);
  }
  resume() {
    this.state = "running";
    return Promise.resolve();
  }
  close() {
    this.state = "closed";
    return Promise.resolve();
  }
  createGain() { return { gain: { value: 1 }, connect: (next) => next }; }
  createDynamicsCompressor() { return { threshold: {}, knee: {}, ratio: {}, attack: {}, release: {}, connect: (next) => next }; }
  createConvolver() { return { connect: (next) => next }; }
  createBuffer(channels, length) { return { getChannelData: () => new Float32Array(length) }; }
  createBufferSource() { return { connect: () => {}, start: () => {} }; }
}

describe("el audio de la app en el iPhone", () => {
  beforeEach(() => {
    created.length = 0;
    vi.resetModules();
    window.AudioContext = FakeContext;
    window.HTMLMediaElement.prototype.play = () => Promise.resolve();
    window.HTMLMediaElement.prototype.pause = () => {};
  });

  it("al volver de otra app se crea un audio nuevo en el siguiente toque", async () => {
    const sounds = await import("@/app/components/board/boardSounds.js");
    sounds.unlockSound();
    sounds.unlockSound();
    expect(created).toHaveLength(1);
    // Se sale de la app y se vuelve: el audio de antes ya no es de fiar.
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    sounds.unlockSound();
    expect(created).toHaveLength(2);
    expect(created[0].state).toBe("closed");
    // Y en los toques siguientes se sigue con el nuevo.
    sounds.unlockSound();
    expect(created).toHaveLength(2);
  });

  it("si el sistema cierra el audio, el siguiente toque crea otro", async () => {
    const sounds = await import("@/app/components/board/boardSounds.js");
    sounds.unlockSound();
    created[0].state = "closed";
    sounds.unlockSound();
    expect(created).toHaveLength(2);
  });

  it("espera a que el audio arranque con el toque antes de sonar", async () => {
    const sounds = await import("@/app/components/board/boardSounds.js");
    sounds.unlockSound();
    created[0].state = "suspended";
    const output = await sounds.soundOutputReady();
    expect(output?.context).toBe(created[0]);
    expect(created[0].state).toBe("running");
  });

  it("si el audio sigue parado tras un toque, el siguiente toque crea uno nuevo", async () => {
    const sounds = await import("@/app/components/board/boardSounds.js");
    sounds.unlockSound();
    // Otra app se ha quedado con el audio: no arranca por más que se pida.
    created[0].resume = () => Promise.resolve();
    created[0].state = "interrupted";
    const clock = vi.spyOn(performance, "now");
    clock.mockReturnValue(10000);
    sounds.unlockSound();
    expect(created).toHaveLength(1);
    clock.mockReturnValue(11500);
    sounds.unlockSound();
    expect(created).toHaveLength(2);
    clock.mockRestore();
  });

  it("el botón de reactivar crea un audio nuevo", async () => {
    const sounds = await import("@/app/components/board/boardSounds.js");
    sounds.unlockSound();
    sounds.resetSound();
    expect(created).toHaveLength(2);
    expect(created[0].state).toBe("closed");
  });
});
