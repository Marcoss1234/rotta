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
    expect(getVoiceConfig()).toEqual({ voiceURI: null, style: "normal" });
    setVoiceConfig({ style: "campeon", voiceURI: "es-ES-Natural" });
    expect(getVoiceConfig()).toEqual({ voiceURI: "es-ES-Natural", style: "campeon" });
    setVoiceConfig({ style: "inventado" });
    expect(getVoiceConfig().style).toBe("normal");
  });
});
