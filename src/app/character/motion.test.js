import { describe, expect, it } from "vitest";
import { posePoints, strideAdvance } from "@/app/character/character3D.js";

// Cómo se mueve el muñeco: pies sin patinar, igual a 30 que a 60 fotogramas, fundido entre acciones y espera viva.

// Corre en línea recta (hacia -z, como lo mueve la pizarra) y mide cuánto resbala el pie apoyado.
function slip(speed, run, advance, { fps = 60, withPhase = true } = {}) {
  const store = new Map();
  const dt = 1000 / fps;
  let phase = 0;
  let bodyZ = 0;
  let slid = 0;
  let travelled = 0;
  let previous = null;
  for (let frame = 0; frame < fps * 3; frame += 1) {
    const step = (speed * dt) / 1000;
    bodyZ -= step;
    phase += advance(step, run);
    const points = posePoints(store, { stride: Math.sin(phase), phase: withPhase ? phase : undefined, run, amount: 1, action: null, time: frame * dt });
    const stance = points.feet[0].y < points.feet[1].y ? 0 : 1;
    const footZ = bodyZ + points.feet[stance].z;
    if (frame > fps && previous && previous.stance === stance) {
      slid += Math.abs(footZ - previous.footZ);
      travelled += step;
    }
    previous = { stance, footZ };
  }
  return slid / travelled;
}

describe("movimiento del muñeco", () => {
  it("el pie apoyado apenas resbala al andar y al correr", () => {
    const now = (meters, run) => strideAdvance(meters, run);
    // Antes la zancada avanzaba fija (0,7 + 0,6 · correr por cada 10 cm) y el pie apoyado iba y volvía: resbalaba
    // 3,1 veces lo que avanzaba el cuerpo. Ahora, un 3 % corriendo y un 1 % andando (medido el 30-11-2026).
    const before = (meters, run) => meters * 10 * (0.7 + run * 0.6);
    expect(slip(1.8, 1, now)).toBeLessThan(0.1);
    expect(slip(0.6, 0, now)).toBeLessThan(0.1);
    expect(slip(1.8, 1, now)).toBeLessThan(slip(1.8, 1, before, { withPhase: false }) / 2);
  });

  it("se mueve igual a 30 que a 60 fotogramas por segundo", () => {
    const at = (fps) => {
      const store = new Map();
      const dt = 1000 / fps;
      let points = null;
      for (let time = 0; time <= 400; time += dt) {
        const action = time >= 100 ? { action: "recepcion", progress: Math.min(1, (time - 100) / 900) } : null;
        points = posePoints(store, { stride: 0, run: 0, amount: 0, action, time });
      }
      return points;
    };
    const slow = at(30);
    const fast = at(60);
    expect(slow.pelvis.distanceTo(fast.pelvis)).toBeLessThan(0.02);
    expect(slow.hands[0].distanceTo(fast.hands[0])).toBeLessThan(0.04);
  });

  it("al empezar una acción se funde desde la postura anterior, sin saltos", () => {
    const store = new Map();
    let previous = null;
    let biggest = 0;
    for (let frame = 0; frame < 90; frame += 1) {
      const time = frame * (1000 / 60);
      const action = frame >= 30 ? { action: "remate", progress: (frame - 30) / 60 } : null;
      const points = posePoints(store, { stride: 0, run: 0, amount: 0, action, time });
      if (previous && frame >= 30 && frame < 36) biggest = Math.max(biggest, points.pelvis.distanceTo(previous.pelvis), points.knees[0].distanceTo(previous.knees[0]));
      previous = points;
    }
    expect(biggest).toBeLessThan(0.03);
  });

  it("en espera cada jugador lleva su ritmo y la cabeza se mueve menos que la cadera", () => {
    const watch = () => {
      const store = new Map();
      const track = [];
      for (let time = 0; time < 8000; time += 50) {
        const points = posePoints(store, { stride: 0, run: 0, amount: 0, action: null, time });
        track.push(points);
      }
      return track;
    };
    const one = watch();
    const two = watch();
    const differs = one.some((points, index) => Math.abs(points.pelvis.x - two[index].pelvis.x) > 0.005);
    expect(differs).toBe(true);
    const spread = (values) => Math.max(...values) - Math.min(...values);
    const pelvisSway = spread(one.map((points) => points.pelvis.x));
    const headSway = spread(one.map((points) => points.head.x));
    expect(pelvisSway).toBeGreaterThan(0.01);
    expect(headSway).toBeLessThan(pelvisSway);
    expect(one.every((points) => Number.isFinite(points.pelvis.y) && Number.isFinite(points.hands[1].z))).toBe(true);
  });
});
