import { describe, expect, it } from "vitest";
import { spokenText } from "@/app/speech.js";

describe("spokenText", () => {
  it("dice los coins y las pausas de forma natural", () => {
    expect(spokenText("Si voy, gano +10 coins; si no contesto, pierdo −10.")).toBe("Si voy, gano más 10 coins; si no contesto, pierdo menos 10.");
    expect(spokenText("¡Hola!\nEl entreno es mañana…")).toBe("¡Hola! El entreno es mañana...");
  });
});
