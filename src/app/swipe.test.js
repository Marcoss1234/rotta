import { describe, expect, it } from "vitest";
import { analyzeSwipe, fingerSpeed, peakSpeed, previewSwipe } from "@/app/swipe.js";

// Un deslizamiento de (x0, y0) a (x1, y1) en `ms` ms, con `bend` px de arco hacia la derecha (positivo) o izquierda.
function swipe(x0, y0, x1, y1, ms, bend = 0) {
  const steps = 12;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const f = i / steps;
    const arc = bend * Math.sin(Math.PI * f);
    return { x: x0 + (x1 - x0) * f + arc, y: y0 + (y1 - y0) * f, t: f * ms };
  });
}

describe("analyzeSwipe", () => {
  it("recto y rápido: al centro y potente", () => {
    const shot = analyzeSwipe(swipe(200, 600, 200, 300, 150));
    expect(shot.kind).toBe("power");
    expect(shot.aim).toBeCloseTo(0.5, 2);
    expect(shot.power).toBeGreaterThan(0.85);
    expect(Math.abs(shot.curve)).toBeLessThan(0.05);
  });

  it("la dirección del dedo decide de lado a lado", () => {
    const left = analyzeSwipe(swipe(200, 600, 90, 300, 200));
    const right = analyzeSwipe(swipe(200, 600, 310, 300, 200));
    expect(left.aim).toBeLessThan(0.3);
    expect(right.aim).toBeGreaterThan(0.7);
    expect(analyzeSwipe(swipe(200, 600, 600, 300, 200)).aim).toBe(1); // se pasa de lado: fuera
  });

  it("más rápido, más fuerza", () => {
    const slow = analyzeSwipe(swipe(200, 600, 200, 300, 700));
    const fast = analyzeSwipe(swipe(200, 600, 200, 300, 160));
    expect(fast.power).toBeGreaterThan(slow.power + 0.2);
  });

  it("el arco del dedo es el efecto: a la derecha positivo, a la izquierda negativo", () => {
    expect(analyzeSwipe(swipe(200, 600, 200, 300, 250, 50)).curve).toBeGreaterThan(0.6);
    expect(analyzeSwipe(swipe(200, 600, 200, 300, 250, -50)).curve).toBeLessThan(-0.6);
    expect(analyzeSwipe(swipe(200, 600, 200, 300, 250, 4)).curve).toBeLessThan(0.3);
  });

  it("lento y recto es un flotante, siempre dentro de la pista y sin efecto; con arco no", () => {
    const float = analyzeSwipe(swipe(200, 600, 200, 400, 600));
    expect(float.kind).toBe("float");
    expect(float.curve).toBe(0);
    expect(float.power).toBeGreaterThan(0.5);
    expect(float.power).toBeLessThan(0.95);
    expect(analyzeSwipe(swipe(200, 600, 200, 400, 600, 45)).kind).toBe("power");
  });

  it("lo que no es un deslizamiento hacia la red no vale", () => {
    expect(analyzeSwipe(null)).toBeNull();
    expect(analyzeSwipe(swipe(200, 600, 203, 590, 80))).toBeNull(); // un toque
    expect(analyzeSwipe(swipe(200, 300, 200, 600, 200))).toBeNull(); // hacia atrás
    expect(analyzeSwipe(swipe(200, 600, 420, 590, 200))).toBeNull(); // casi plano
  });

  it("cuenta el tramo más rápido, no la media: apoyar el dedo y frenar al soltar no le quitan fuerza", () => {
    const quick = swipe(200, 600, 200, 300, 150);
    // El mismo gesto, pero con el dedo apoyado 300 ms antes (temblando) y 200 ms parado al final.
    const dwell = [
      { x: 200, y: 600, t: -300 }, { x: 201, y: 601, t: -200 }, { x: 200, y: 600, t: -100 },
      ...quick,
      { x: 200, y: 300, t: 250 }, { x: 200, y: 300, t: 350 },
    ];
    expect(analyzeSwipe(dwell).power).toBeCloseTo(analyzeSwipe(quick).power, 1);
    expect(analyzeSwipe(dwell).kind).toBe("power");
    expect(peakSpeed(quick)).toBeGreaterThan(1800);
  });

  it("el temblor al apoyar el dedo no cambia la dirección", () => {
    const shaky = [{ x: 200, y: 600, t: 0 }, { x: 207, y: 596, t: 30 }, { x: 196, y: 598, t: 60 }, ...swipe(200, 598, 200, 300, 160).map((p) => ({ ...p, t: p.t + 90 }))];
    expect(analyzeSwipe(shaky).aim).toBeCloseTo(0.5, 1);
  });

  it("el mismo gesto da el mismo saque en una pantalla más grande (la escala es la altura de la pantalla)", () => {
    const phone = analyzeSwipe(swipe(200, 600, 200, 300, 200), { height: 844 });
    const tablet = analyzeSwipe(swipe(400, 1200, 400, 600, 200), { height: 1688 }); // el doble de píxeles, el mismo gesto
    expect(tablet.power).toBeCloseTo(phone.power, 1);
    expect(tablet.aim).toBeCloseTo(phone.aim, 1);
    // Y un gesto corto en píxeles que en el móvil ya valdría, en una pantalla grande aún es un toque.
    expect(analyzeSwipe(swipe(200, 600, 200, 560, 100), { height: 844 })).not.toBeNull();
    expect(analyzeSwipe(swipe(200, 600, 200, 560, 100), { height: 1688 })).toBeNull();
  });

  it("la vista previa enseña lo que saldría con un gesto aún corto, y coincide con el final", () => {
    const full = swipe(200, 600, 200, 300, 200);
    const partial = [{ x: 200, y: 600, t: 0 }, { x: 200, y: 588, t: 16 }, { x: 200, y: 576, t: 32 }]; // 24 px: aún no es un deslizamiento
    expect(analyzeSwipe(partial)).toBeNull();
    const early = previewSwipe(partial);
    expect(early).not.toBeNull();
    expect(early.aim).toBeCloseTo(analyzeSwipe(full).aim, 1);
    expect(previewSwipe(full)).toEqual(analyzeSwipe(full, { preview: true }));
  });

  it("fingerSpeed (color del rastro): lento cerca de 0, rápido cerca de 1", () => {
    expect(fingerSpeed(swipe(200, 600, 200, 400, 900))).toBeLessThan(0.1);
    expect(fingerSpeed(swipe(200, 600, 200, 300, 110))).toBeGreaterThan(0.8);
    expect(fingerSpeed([])).toBe(0);
  });

  it("el trazo del dedo se guarda con su forma: un arco a la derecha desvía el medio a la derecha y los extremos no", () => {
    const arc = analyzeSwipe(swipe(200, 600, 200, 300, 200, 50));
    expect(arc.path).toHaveLength(8);
    expect(arc.path[0]).toBe(0);
    expect(arc.path[7]).toBe(0);
    expect(Math.max(...arc.path)).toBeGreaterThan(0.6);
    expect(arc.path.indexOf(Math.max(...arc.path))).toBeGreaterThanOrEqual(2);
    expect(arc.path.indexOf(Math.max(...arc.path))).toBeLessThanOrEqual(5);
    // A la izquierda, al revés; recto, casi plano; flotante, sin trazo.
    expect(Math.min(...analyzeSwipe(swipe(200, 600, 200, 300, 200, -50)).path)).toBeLessThan(-0.6);
    expect(Math.max(...analyzeSwipe(swipe(200, 600, 200, 300, 150)).path.map(Math.abs))).toBeLessThan(0.15);
    expect(analyzeSwipe(swipe(200, 600, 200, 400, 700)).path).toBeNull();
  });

  it("una S (derecha y luego izquierda) se dibuja como una S: el balón la sigue", () => {
    const steps = 16;
    const s = Array.from({ length: steps + 1 }, (_, i) => {
      const f = i / steps;
      return { x: 200 + 45 * Math.sin(2 * Math.PI * f), y: 600 - 300 * f, t: f * 220 };
    });
    const { path } = analyzeSwipe(s);
    expect(Math.max(...path.slice(0, 4))).toBeGreaterThan(0.3);
    expect(Math.min(...path.slice(4))).toBeLessThan(-0.3);
  });
});
