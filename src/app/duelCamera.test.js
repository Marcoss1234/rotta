import { describe, expect, it } from "vitest";
import { DOLLY_MS, INTRO_MS, PLAY_CAM, SERVE_CAM, cameraFor, worldOf } from "@/app/duelCamera.js";

const near = (a, b) => a.forEach((value, i) => expect(value).toBeCloseTo(b[i], 5));

describe("duelCamera", () => {
  it("los planos enlazan sin saltos: la dolly acaba donde empieza el saque", () => {
    near(cameraFor({ phase: "dolly", st: DOLLY_MS }).position, SERVE_CAM.position);
    near(cameraFor({ phase: "dolly", st: 0 }).target, cameraFor({ phase: "dolly", st: -50 }).target);
    expect(cameraFor({ phase: "intro", st: INTRO_MS }).position[2]).toBeGreaterThan(cameraFor({ phase: "intro", st: 0 }).position[2]);
  });

  it("al sacar sigue al balón y no cruza la red", () => {
    const start = cameraFor({ phase: "flying", mode: "serve", t: 0, ball: [1, 1, 8] });
    near(start.target, SERVE_CAM.target.map((v, i) => (i === 0 ? 0.3 : v)));
    const end = cameraFor({ phase: "landed", mode: "serve", t: 5000, ball: [-2, 0, -8] });
    expect(end.position[2]).toBeGreaterThanOrEqual(2.5);
    expect(end.target[2]).toBeLessThan(-8);
  });

  it("al recibir pasa del rival al plano de jugar cuando golpea", () => {
    expect(cameraFor({ phase: "ready", mode: "receive" }).target[2]).toBeLessThan(-8);
    near(cameraFor({ phase: "incoming", mode: "receive", t: 1000, contact: 1000 }).position, PLAY_CAM.position);
  });

  it("worldOf pasa de la pizarra a metros", () => {
    near(worldOf({ x: 0.5, y: 0.5 }, 20), [0, 2, 0]);
    expect(worldOf({ x: 0.5, y: 1 })[2]).toBeCloseTo(9.5);
  });

  it("ninguna cámara de jugar cruza la red ni sale del pabellón (se llenaría de red o de grada)", () => {
    const phases = [["dolly", "serve"], ["aim", "serve"], ["power", "serve"], ["flying", "serve"], ["landed", "serve"], ["ready", "receive"], ["incoming", "receive"], ["landed", "receive"]];
    for (const [phase, mode] of phases) {
      for (let step = 0; step <= 40; step += 1) {
        const ball = [(step - 20) * 0.2, step * 0.1, 9 - step * 0.45];
        const { position } = cameraFor({ phase, mode, st: step * 60, t: step * 100, contact: 2265, ball, wall: step * 50 });
        expect(position[2], `${phase} ${mode} ${step}`).toBeGreaterThanOrEqual(2.5);
        expect(position[2]).toBeLessThanOrEqual(13.05);
        expect(Math.abs(position[0])).toBeLessThanOrEqual(8);
        expect(position[1]).toBeGreaterThan(1.5);
        expect(position.every(Number.isFinite)).toBe(true);
      }
    }
  });

  it("la presentación se queda en el lado del rival, lejos de la red", () => {
    for (let step = 0; step <= 20; step += 1) {
      const { position } = cameraFor({ phase: "intro", st: (step / 20) * INTRO_MS });
      expect(position[2]).toBeLessThanOrEqual(-1);
      expect(Math.abs(position[0])).toBeLessThanOrEqual(5);
    }
  });

  it("con datos raros (NaN, balón sin posición) la cámara nunca se queda con números inválidos", () => {
    for (const phase of ["flying", "landed", "incoming", "ready", "runup", "swipe"]) {
      for (const mode of ["serve", "receive"]) {
        const { position, target } = cameraFor({ phase, mode, st: NaN, t: NaN, contact: 0, ball: [NaN, NaN, NaN], wall: NaN });
        expect([...position, ...target].every(Number.isFinite)).toBe(true);
      }
    }
  });
});
