import { describe, expect, it } from "vitest";
import { TUTORIAL_STEPS, reactionFor, welcomeLines } from "@/app/welcomeMessage.js";

describe("welcomeLines", () => {
  it("sin datos solo saluda", () => {
    expect(welcomeLines({ hour: 9 })).toEqual(["¡Buenos días!"]);
  });

  it("dice el entreno y pide respuesta si no has contestado", () => {
    const lines = welcomeLines({ hour: 16, training: { known: true, title: "Mañana, 20:45" } });
    expect(lines[1]).toBe("El próximo entreno es mañana a las 20:45.");
    expect(lines[2]).toMatch(/¿Voy\?/);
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

describe("tutorial", () => {
  it("tiene pasos cortos, en primera persona y con el último que anima a jugar", () => {
    expect(TUTORIAL_STEPS.length).toBeGreaterThanOrEqual(5);
    TUTORIAL_STEPS.forEach((step) => expect(step.length).toBeLessThan(120));
    expect(TUTORIAL_STEPS.at(-1)).toMatch(/jugar/);
  });
});
