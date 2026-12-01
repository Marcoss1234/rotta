import { describe, expect, it } from "vitest";
import { ACTION_KEYS, gestureDuration, gesturePlan, jumpAt, takeoffFraction } from "@/app/character/gestureTimes.js";
import { actionDuration, contactTime, takeoffTime } from "@/app/boardRecording.js";
import { keyPose, posePoints, strideAdvance } from "@/app/character/character3D.js";

// En qué momento (0-1) del gesto está la postura clave que toca el balón.
const keyAt = (action, name) => gesturePlan(action).keys.find(([, key]) => key === name)?.[0];

describe("los gestos y la pizarra", () => {
  it("el toque cae donde lo espera la pizarra (mano y balón siguen alineados)", () => {
    // action, postura del toque, milisegundos hasta el toque (los que ya usaban las jugadas guardadas).
    [["recepcion", "reception"], ["colocacion", "setPush"], ["defensa", "digDive"], ["saque", "serveHit"], ["bloqueo", "blockReach"]].forEach(([action, name]) => {
      const at = keyAt(action, name);
      expect(at, `${action} no tiene la postura ${name}`).toBeGreaterThan(0);
      expect(Math.abs(at * gestureDuration(action, actionDuration(action)) - contactTime(action)), action).toBeLessThan(6);
    });
  });

  it("el saque y el bloqueo mantienen la duración y el golpe de las jugadas ya guardadas", () => {
    expect(actionDuration("saque")).toBe(2400);
    expect(contactTime("saque")).toBeCloseTo(1865, 0);
    expect(actionDuration("bloqueo")).toBe(850);
    expect(contactTime("bloqueo")).toBeCloseTo(425, 0);
    // El bloqueo despega a los 136 ms, como antes (la carrera de la pizarra acaba ahí).
    expect(takeoffTime("bloqueo")).toBeCloseTo(136, 0);
  });

  it("cada postura de cada gesto existe (sin erratas que caigan en «ready»)", () => {
    const actions = [...new Set([...Object.keys(ACTION_KEYS)])];
    actions.forEach((action) => {
      gesturePlan(action).keys.forEach(([time, name]) => {
        expect(time).toBeGreaterThanOrEqual(0);
        expect(time).toBeLessThanOrEqual(1);
        if (name !== "ready") expect(keyPose(name), `${action}: ${name}`).not.toBe(keyPose("ready"));
      });
      // Los tiempos de las posturas van en orden.
      const times = gesturePlan(action).keys.map(([time]) => time);
      expect([...times].sort((a, b) => a - b)).toEqual(times);
    });
  });

  it("el golpe del saque y del bloqueo ocurre en el aire, cerca de lo más alto del salto", () => {
    [["saque", "serveHit"], ["bloqueo", "blockReach"]].forEach(([action, name]) => {
      const plan = gesturePlan(action);
      const hit = keyAt(action, name);
      const [start, end, height] = plan.jump;
      expect(hit).toBeGreaterThan(start);
      expect(hit).toBeLessThan(end);
      // Al menos el 85 % de la altura máxima en el momento del golpe.
      expect(jumpAt(plan, hit)).toBeGreaterThan(height * 0.85);
    });
  });

  it("el salto es una parábola: parte del suelo, sube hasta la altura pedida y vuelve", () => {
    const plan = { jump: [0.2, 0.8, 0.5] };
    expect(jumpAt(plan, 0.1)).toBe(0);
    expect(jumpAt(plan, 0.2)).toBeCloseTo(0, 5);
    expect(jumpAt(plan, 0.5)).toBeCloseTo(0.5, 5);
    expect(jumpAt(plan, 0.8)).toBeCloseTo(0, 5);
    // Simétrico, y a un cuarto del vuelo lleva el 75 % (parábola; con un seno sería el 71 %).
    expect(jumpAt(plan, 0.35)).toBeCloseTo(jumpAt(plan, 0.65), 5);
    expect(jumpAt(plan, 0.35)).toBeCloseTo(0.375, 3);
    expect(takeoffFraction("bloqueo")).toBeCloseTo(0.16, 5);
  });

  it("la defensa termina levantándose: plancha, giro, de rodillas y de pie", () => {
    const names = gesturePlan("defensa").keys.map(([, name]) => name);
    expect(names).toEqual(["ready", "digLow", "digReach", "digDive", "digDive", "digRoll", "digUp", "ready"]);
  });
});

describe("los pasos según hacia dónde se mueve", () => {
  const at = (phase, run, dirX, dirZ) => posePoints(new Map(), { stride: Math.sin(phase), run, amount: 1, phase, dirX, dirZ, action: null, time: 1000 });

  it("en el paso lateral los pies y las rodillas no se cruzan nunca (izquierda siempre a la izquierda)", () => {
    for (let phase = 0; phase < Math.PI * 2; phase += 0.2) {
      [1, -1].forEach((dirX) => {
        const points = at(phase, 0.5, dirX, 0);
        // x < 0 es el lado izquierdo del cuerpo.
        expect(points.feet[0].x, `pies ${phase}`).toBeLessThan(points.feet[1].x - 0.15);
        expect(points.knees[0].x, `rodillas ${phase}`).toBeLessThan(points.knees[1].x - 0.12);
      });
    }
  });

  it("en el paso lateral el cuerpo va bajo (postura de espera); corriendo de frente, erguido e inclinado", () => {
    const side = at(0.7, 0.5, 1, 0);
    const forward = at(0.7, 1, 0, -1);
    expect(side.pelvis.y).toBeLessThan(forward.pelvis.y);
    // La carrera echa el pecho hacia delante (z menor = más adelante) y el paso lateral casi no.
    expect(forward.chest.z).toBeLessThan(side.chest.z - 0.08);
  });

  it("hacia atrás, los pies siguen el movimiento: el apoyado va hacia delante respecto al cuerpo", () => {
    // De frente el pie apoyado va hacia atrás; yendo hacia atrás, hacia delante. Se ve en el signo del avance de un pie en media zancada.
    const frontA = at(0.3, 0.5, 0, -1).feet[0].z;
    const frontB = at(1.3, 0.5, 0, -1).feet[0].z;
    const backA = at(0.3, 0.5, 0, 1).feet[0].z;
    const backB = at(1.3, 0.5, 0, 1).feet[0].z;
    expect(Math.sign(frontB - frontA)).toBe(-Math.sign(backB - backA));
  });

  it("el paso lateral es más corto que el de frente: a la misma velocidad, la zancada avanza más deprisa (no patina)", () => {
    const forward = strideAdvance(1, 0.5, 1, 0, -1);
    const side = strideAdvance(1, 0.5, 1, 1, 0);
    const back = strideAdvance(1, 0.5, 1, 0, 1);
    expect(side).toBeGreaterThan(forward * 1.5);
    expect(back).toBeGreaterThan(forward);
    // Sin dirección se comporta como siempre (hacia delante).
    expect(strideAdvance(1, 0.5, 1)).toBeCloseTo(forward, 8);
  });
});

// Cuánto resbala el pie apoyado respecto a lo que avanza el cuerpo, moviéndose en una dirección del cuerpo.
// Mueve al personaje por el mundo con su zancada (strideAdvance) y mide el pie apoyado.
function slipTowards(dirX, dirZ, run) {
  const store = new Map();
  const fps = 60;
  const dt = 1000 / fps;
  const speed = 1.4 + run * 2.2;
  let phase = 0;
  let body = 0;
  let slid = 0;
  let travelled = 0;
  let previous = null;
  for (let frame = 0; frame < fps * 3; frame += 1) {
    const step = (speed * dt) / 1000;
    body += step;
    phase += strideAdvance(step, run, 1, dirX, dirZ);
    const points = posePoints(store, { stride: Math.sin(phase), phase, run, amount: 1, dirX, dirZ, action: null, time: frame * dt });
    const stance = points.feet[0].y < points.feet[1].y ? 0 : 1;
    // Posición del pie en el mundo, en la dirección del movimiento: lo que ha avanzado el cuerpo más la posición del pie
    // respecto al cuerpo (producto con la dirección: x a la derecha, z hacia atrás).
    const foot = points.feet[stance];
    const world = body + dirX * foot.x + dirZ * foot.z;
    if (frame > fps && previous && previous.stance === stance) {
      slid += Math.abs(world - previous.world);
      travelled += step;
    }
    previous = { stance, world };
  }
  return slid / travelled;
}

describe("los pies no patinan en ninguna dirección", () => {
  [["de frente", 0, -1], ["de lado a la derecha", 1, 0], ["de lado a la izquierda", -1, 0], ["hacia atrás", 0, 1]].forEach(([name, dirX, dirZ]) => {
    [0.2, 0.5, 0.8].forEach((run) => {
      it(`${name}, velocidad ${run}`, () => {
        const ratio = slipTowards(dirX, dirZ, run);
        // 0 = el pie apoyado se queda clavado; 1 = resbala tanto como avanza el cuerpo.
        expect(ratio, `${name} ${run}`).toBeLessThan(0.35);
      });
    });
  });
});
