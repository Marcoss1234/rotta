import { describe, expect, it } from "vitest";
import { TIPS, nextTip, pickTip, reactionFor, welcomeLines } from "@/app/welcomeMessage.js";

describe("welcomeLines", () => {
  it("sin datos solo saluda", () => {
    expect(welcomeLines({ hour: 9 })).toEqual(["¡Buenos días!"]);
  });

  it("dice el entreno y pide respuesta si no has contestado", () => {
    const lines = welcomeLines({ hour: 16, training: { known: true, title: "Mañana, 20:45" } });
    expect(lines[1]).toBe("El próximo entreno es mañana a las 20:45.");
    expect(lines[2]).toMatch(/Contesta/);
  });

  it("reacciona a lo que ya contestaste y al entreno en curso", () => {
    const training = { known: true, title: "Jueves, 20:45" };
    expect(welcomeLines({ training, trainingMine: "going" })[2]).toMatch(/apuntado/);
    expect(welcomeLines({ training, trainingMine: "not_going" })[2]).toMatch(/me lo pierdo/);
    expect(welcomeLines({ training: { known: true, inProgress: true, title: "En curso" } })[1]).toMatch(/ahora mismo/);
  });

  it("menciona el próximo partido", () => {
    const tomorrow = new Date(Date.now() + 86400000).toLocaleDateString("sv-SE");
    const lines = welcomeLines({ match: { opponent: "Club Sur", date: tomorrow, time: "18:00" } });
    expect(lines.at(-1)).toBe("Tenemos partido mañana a las 18:00 contra Club Sur.");
  });
});

describe("reactionFor", () => {
  it("celebra el «voy» y no el «no voy»", () => {
    expect(reactionFor("going", [1000], 0, 1000).gesture).toBe(true);
    expect(reactionFor("not_going", [1000], 0, 1000).gesture).toBe(false);
    expect(reactionFor("both", [1000], 0, 1000).gesture).toBe(true);
    expect(reactionFor("match_going", [1000], 0, 1000).gesture).toBe(true);
  });

  it("pone cara según lo que contestas", () => {
    expect(reactionFor("going", [1000], 0, 1000).emotion).toBe("happy");
    expect(reactionFor("not_going", [1000], 0, 1000).emotion).toBe("sad");
    expect(reactionFor("going", [998, 999, 1000], 0, 1000).emotion).toBe("annoyed");
  });

  it("si contestas muchas veces seguidas, se impacienta cada vez más", () => {
    const now = 100000;
    expect(reactionFor("going", [now - 2000, now - 1000, now], 0, now).text).toBe("Eh, ¿te aclaras?");
    expect(reactionFor("going", [now - 3000, now - 2000, now - 1000, now], 0, now).text).toBe("¡Decídete ya, tío!");
    // Respuestas antiguas no cuentan.
    expect(reactionFor("going", [now - 60000, now - 50000, now], 0, now).text).not.toMatch(/aclaras|Decídete/);
  });
});

describe("consejos", () => {
  it("hay muchos, cortos, distintos y sin hablar por ti en primera persona", () => {
    expect(TIPS.length).toBeGreaterThanOrEqual(25);
    expect(new Set(TIPS).size).toBe(TIPS.length);
    TIPS.forEach((tip) => {
      expect(tip.length, tip).toBeLessThan(125);
      // Quien contesta, compra y mira el ranking eres tú, no el personaje.
      expect(tip, tip).not.toMatch(/\b(contesto|gano|pierdo|me compro|miro mi)\b/);
    });
  });

  it("no repite ninguno hasta haberlos dicho todos, y al reiniciar no empieza por el último", () => {
    const tips = ["a", "b", "c", "d"];
    let seen = [];
    const said = [];
    for (let i = 0; i < 4; i += 1) {
      const picked = pickTip(tips, seen, () => 0);
      said.push(picked.tip);
      seen = picked.seen;
    }
    expect([...said].sort()).toEqual(tips);
    const next = pickTip(tips, seen, () => 0);
    expect(next.tip).not.toBe(said[3]);
    expect(next.seen).toEqual([next.tip]);
  });

  it("recuerda los que ya ha dicho en el móvil", () => {
    localStorage.removeItem("rotta-consejos-vistos");
    const first = nextTip(() => 0);
    const second = nextTip(() => 0);
    expect(second).not.toBe(first);
  });
});
