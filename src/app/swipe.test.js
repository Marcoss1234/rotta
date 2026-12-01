import { describe, expect, it } from "vitest";
import { analyzeSwipe } from "@/app/swipe.js";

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
});
