import { describe, expect, it } from "vitest";
import { spokenText } from "@/app/speech.js";

describe("spokenText", () => {
  it("dice los coins y las pausas de forma natural", () => {
    expect(spokenText("Si voy, gano +10 coins; si no contesto, pierdo −10.")).toBe("Si voy, gano más 10 coins; si no contesto, pierdo menos 10.");
    expect(spokenText("¡Hola!\nEl entreno es mañana…")).toBe("¡Hola! El entreno es mañana...");
  });
});

describe("voz: ajustes", () => {
  it("guarda el estilo y la voz elegidos y ignora estilos que no existen", async () => {
    const { VOICE_STYLES, getVoiceConfig, setVoiceConfig } = await import("@/app/speech.js");
    expect(VOICE_STYLES.length).toBeGreaterThanOrEqual(4);
    expect(getVoiceConfig()).toMatchObject({ voiceURI: null, style: "normal", pitch: 1, rate: 1 });
    setVoiceConfig({ style: "campeon", voiceURI: "es-ES-Natural" });
    expect(getVoiceConfig()).toMatchObject({ voiceURI: "es-ES-Natural", style: "campeon", pitch: 0.7 });
    localStorage.setItem("rotta-voz-config", JSON.stringify({ style: "inventado" }));
    expect(getVoiceConfig().style).toBe("normal");
  });

  it("los deslizadores cambian el tono y la velocidad y dejan el estilo en «personalizado»", async () => {
    const { getVoiceConfig, setVoiceConfig } = await import("@/app/speech.js");
    setVoiceConfig({ style: "normal" });
    setVoiceConfig({ pitch: 0.5 });
    expect(getVoiceConfig()).toMatchObject({ style: "personalizado", pitch: 0.5, rate: 1 });
    // Fuera de los límites se recorta.
    setVoiceConfig({ pitch: 9, rate: 0 });
    expect(getVoiceConfig()).toMatchObject({ pitch: 1.8, rate: 0.6 });
  });
});
