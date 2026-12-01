import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { START, flightAt, knuckleNoise, mulberry32, simConfig, simulateServe } from "@/app/serveSim.js";

const vectors = JSON.parse(readFileSync(resolve(process.cwd(), "backend/tests/data/serve_sim_vectors.json"), "utf8"));
const shot = (over = {}) => ({ aim: 0.5, power: 0.7, curve: 0, kind: "power", vel: 0.5, ...over });
const calm = { x: 0, d: 0 };

describe("física del saque", () => {
  it("da exactamente los casos de referencia que usa también el servidor", () => {
    vectors.forEach((c) => expect(JSON.parse(JSON.stringify(simulateServe(c.shot, c.wind, c.seed, { on: true, ...c.cfg }))), c.name).toEqual(c.result));
  });

  it("el generador de la semilla es el mismo que el del servidor", () => {
    const rand = mulberry32(12345);
    expect([0, 1, 2].map(() => Math.round(rand() * 1e6) / 1e6)).toEqual([0.979728, 0.306752, 0.484205]);
  });

  it("es determinista: misma semilla, mismo vuelo (también el temblor del flotante); otra semilla, otro temblor", () => {
    const float = shot({ kind: "float" });
    expect(simulateServe(float, calm, 5, { on: true })).toEqual(simulateServe(float, calm, 5, { on: true }));
    expect(simulateServe(float, calm, 6, { on: true }).k).not.toEqual(simulateServe(float, calm, 5, { on: true }).k);
    const noise = knuckleNoise(9);
    expect(noise(0.4)).toEqual(knuckleNoise(9)(0.4));
  });

  it("sale del punto de golpeo, llega al suelo y el tiempo solo avanza", () => {
    const flight = simulateServe(shot(), calm, 1, { on: true });
    expect(flight.k[0]).toEqual([0, Math.round(START.u * 100), Math.round(START.s * 100), Math.round(START.h * 100)]);
    expect(flight.k.at(-1)[3]).toBe(0);
    expect(flight.k.at(-1)[0]).toBe(flight.ms);
    flight.k.slice(1).forEach((p, i) => expect(p[0]).toBeGreaterThan(flight.k[i][0]));
    expect(flight.ms).toBeGreaterThan(900);
    expect(flight.ms).toBeLessThan(2600);
  });

  it("con el efecto máximo hay una curva visible; sin efecto, recto", () => {
    const bulge = (f) => {
      const [a, b] = [f.k[0], f.k.at(-1)];
      return Math.max(...f.k.map((p) => Math.abs(p[1] - a[1] - ((b[1] - a[1]) * (p[2] - a[2])) / (b[2] - a[2]))));
    };
    expect(bulge(simulateServe(shot({ curve: 1 }), calm, 1, { on: true }))).toBeGreaterThan(100); // más de 1 m (cm)
    expect(bulge(simulateServe(shot(), calm, 1, { on: true }))).toBeLessThan(5);
  });

  it("el flotante tiembla (se desvía del camino recto) y el potente no", () => {
    const wobble = (f) => {
      const [a, b] = [f.k[0], f.k.at(-1)];
      return Math.max(...f.k.map((p) => Math.abs(p[1] - a[1] - ((b[1] - a[1]) * (p[2] - a[2])) / (b[2] - a[2]))));
    };
    expect(wobble(simulateServe(shot({ kind: "float" }), calm, 7, { on: true }))).toBeGreaterThan(10);
  });

  it("comparación de la corrección: 0, 30, 60 y 100 % acercan el balón a lo dibujado", () => {
    const miss = (pull) => Math.abs(simulateServe(shot({ curve: 1 }), calm, 1, { on: true, pull }).land.x - 0.5);
    const table = [0, 0.3, 0.6, 1].map(miss);
    console.log("fallo en x (campo) con corrección 0/30/60/100 %:", table.map((v) => v.toFixed(3)).join(" / "));
    expect(table).toEqual([...table].sort((a, b) => b - a));
    expect(table[3]).toBeLessThan(0.01);
    // Con el 60 % de serie, el fallo es el 40 % del que habría sin corrección.
    expect(table[2] / table[0]).toBeGreaterThan(0.3);
    expect(table[2] / table[0]).toBeLessThan(0.5);
  });

  it("el factor arcade exagera los efectos", () => {
    const sideAt = (arcade) => Math.abs(simulateServe(shot({ curve: 1 }), calm, 1, { on: true, arcade, pull: 0 }).land.x - 0.5);
    expect(sideAt(2)).toBeGreaterThan(sideAt(1));
  });

  it("más velocidad del dedo, salida más plana", () => {
    const slow = simulateServe(shot({ vel: 0 }), calm, 1, { on: true });
    const fast = simulateServe(shot({ vel: 1 }), calm, 1, { on: true });
    expect(fast.angle).toBeLessThan(slow.angle);
  });

  it("pasa la red cuando apunta a campo contrario y cae donde pidió (sin viento)", () => {
    [0.5, 0.7, 0.9].forEach((power) => {
      [0.2, 0.5, 0.8].forEach((aim) => {
        const f = simulateServe(shot({ power, aim }), calm, 3, { on: true, pull: 1 });
        expect(f.net).toBe(false);
        expect(Math.abs(f.land.depth - (-0.2 + power * 1.45))).toBeLessThan(0.03);
        expect(Math.abs(f.land.x - (-0.15 + aim * 1.3))).toBeLessThan(0.03);
      });
    });
  });

  it("límite conocido: un saque muy corto no cae más cerca de la red de lo que permite pasarla desde 2,1 m de altura", () => {
    const f = simulateServe(shot({ power: 0.3 }), calm, 3, { on: true, pull: 1 });
    expect(f.land.depth).toBeGreaterThan(0.3);
    expect(f.net).toBe(false);
  });

  it("apuntar a la red o a antes de la red es falta", () => {
    expect(simulateServe(shot({ power: 0.1 }), calm, 1, { on: true }).land.depth).toBeLessThan(0);
  });

  it("la reproducción interpola el vuelo guardado sin recalcular nada", () => {
    const f = simulateServe(shot(), calm, 1, { on: true });
    expect(flightAt(f, 0).h).toBeCloseTo(START.h, 1);
    expect(flightAt(f, f.ms + 500).h).toBe(0);
    const mid = flightAt(f, f.ms / 2);
    expect(mid.h).toBeGreaterThan(1);
    expect(mid.s).toBeGreaterThan(START.s);
  });

  it("la configuración se limita y por defecto está apagada", () => {
    expect(simConfig().on).toBe(false);
    expect(simConfig({ arcade: 99, pull: 7 })).toMatchObject({ arcade: 3, pull: 1 });
    expect(simConfig({ pull: 0 }).pull).toBe(0);
    expect(simConfig({ depth: "speed" }).depth).toBe("speed");
  });
});
