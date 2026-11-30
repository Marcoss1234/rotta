import { describe, expect, it } from "vitest";
import { PIPER_MODELS, PIPER_VOICES, piperVoice, wavFrom } from "@/app/piper/piperEngine.js";

describe("voces de Rotta", () => {
  it("cada voz apunta a un modelo que existe y la de Sharvard tiene hombre y mujer", () => {
    PIPER_VOICES.forEach((voice) => expect(PIPER_MODELS[voice.model], voice.id).toBeTruthy());
    const sharvard = PIPER_VOICES.filter((voice) => voice.model === "sharvard").map((voice) => voice.speaker).sort();
    expect(sharvard).toEqual([0, 1]);
    expect(piperVoice("rotta-mujer")).toMatchObject({ model: "sharvard", speaker: 1 });
    expect(piperVoice("no-existe")).toBeNull();
  });

  it("wavFrom crea un WAV válido y recorta lo que se pasa de volumen", async () => {
    const blob = wavFrom(Float32Array.from([0, 0.5, -0.5, 2, -2]), 22050);
    // jsdom no trae Blob.arrayBuffer: se lee con FileReader.
    const buffer = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsArrayBuffer(blob);
    });
    const view = new DataView(buffer);
    const text = (offset) => String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
    expect(text(0)).toBe("RIFF");
    expect(text(8)).toBe("WAVE");
    expect(view.getUint32(24, true)).toBe(22050);
    expect(view.getUint32(40, true)).toBe(10);
    expect(view.getInt16(44 + 3 * 2, true)).toBe(32767);
    expect(view.getInt16(44 + 4 * 2, true)).toBe(-32767);
  });
});
