import { afterEach, describe, expect, it, vi } from "vitest";
import { analyzeSwipe, measureSwipe, previewSwipe, resetSwipeConfig, sanitizeSwipe, setSwipeConfig } from "@/app/swipe.js";
import * as legacy from "@/test/swipeLegacy.js";

// ---------- Gestos de prueba ----------
// Un trazo de `length` px a `angle`° (0 = recto hacia arriba, + = derecha) que dura `ms`, abultado `bend` px a la derecha (+) o izquierda (-),
// muestreado a `hz`, con `ease` (cómo reparte la velocidad: «accel» acelera hasta el final, «decel» frena), temblor y paradas.
function stroke({ angle = 0, ms = 220, length = 300, bend = 0, hz = 60, ease = "linear", jitter = 0, dwellStart = 0, dwellEnd = 0, from = { x: 200, y: 620 }, scale = 1, seed = 1 } = {}) {
  let state = seed;
  const random = () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647 - 0.5;
  };
  const rad = (angle * Math.PI) / 180;
  const dir = { x: Math.sin(rad), y: -Math.cos(rad) };
  const normal = { x: Math.cos(rad), y: Math.sin(rad) };
  const at = (f) => ({ x: from.x + dir.x * length * f + normal.x * bend * Math.sin(Math.PI * f), y: from.y + dir.y * length * f + normal.y * bend * Math.sin(Math.PI * f) });
  const speedShape = { linear: (u) => u, accel: (u) => u * u, decel: (u) => 1 - (1 - u) * (1 - u) }[ease];
  const points = [];
  const step = 1000 / hz;
  for (let t = -dwellStart; t < 0; t += step) points.push({ ...from, t });
  for (let t = 0; t < ms; t += step) points.push({ ...at(speedShape(t / ms)), t });
  const end = at(1);
  for (let t = ms; t <= ms + dwellEnd + 0.001; t += step) points.push({ ...end, t });
  return points.map((p) => ({ x: (p.x + jitter * random() * 2) * scale, y: (p.y + jitter * random() * 2) * scale, t: p.t + dwellStart }));
}
const near = (a, b, digits = 6) => expect(a).toBeCloseTo(b, digits);

afterEach(() => resetSwipeConfig());

describe("fase A: lo que usa el juego no cambia con gestos limpios", () => {
  it("sale igual que la versión anterior en una cuadrícula de 180 gestos (y en la vista previa)", () => {
    let compared = 0;
    for (const angle of [-28, -10, 0, 12, 30]) {
      for (const ms of [140, 220, 400, 800]) {
        for (const length of [90, 200, 340]) {
          for (const bend of [-60, 0, 45]) {
            for (const ease of ["linear", "accel"]) {
              const points = stroke({ angle, ms, length, bend, ease });
              for (const options of [{}, { preview: true }, { height: 1688 }]) {
                const before = legacy.analyzeSwipe(points, options);
                const after = analyzeSwipe(points, options);
                if (before === null) {
                  expect(after).toBeNull();
                  continue;
                }
                near(after.aim, before.aim);
                near(after.power, before.power);
                near(after.curve, before.curve);
                near(after.speed, before.speed);
                expect(after.kind).toBe(before.kind);
                expect(after.path).toEqual(before.path);
                compared += 1;
              }
            }
          }
        }
      }
    }
    expect(compared).toBeGreaterThan(400);
  });

  it("previewSwipe y lo que ya se probaba siguen igual", () => {
    const points = stroke({ angle: 8, bend: 40 });
    expect(previewSwipe(points)).toEqual(analyzeSwipe(points, { preview: true }));
    expect(analyzeSwipe(null)).toBeNull();
    expect(analyzeSwipe([])).toBeNull();
  });
});

describe("limpieza de la entrada", () => {
  it("quita lo que no es un punto: números raros, horas hacia atrás y repetidas", () => {
    const good = stroke({ angle: 5, bend: 30 });
    const dirty = [];
    good.forEach((point, i) => {
      dirty.push(point);
      if (i % 4 === 0) dirty.push({ ...point, x: point.x + 3 }); // misma hora, posición distinta: se queda la nueva
      if (i % 7 === 0) dirty.push({ x: NaN, y: 4, t: point.t + 1 }, { x: 1, y: Infinity, t: point.t + 1 }, null, undefined, { x: 5 });
      if (i % 9 === 0) dirty.push({ ...point, t: point.t - 50 }); // una hora hacia atrás
    });
    const clean = sanitizeSwipe(dirty);
    expect(clean.every((p, i) => i === 0 || p.t > clean[i - 1].t)).toBe(true);
    expect(clean.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.t))).toBe(true);
    // El resultado es prácticamente el del gesto limpio.
    const a = analyzeSwipe(good);
    const b = analyzeSwipe(dirty);
    expect(Math.abs(a.aim - b.aim)).toBeLessThan(0.03);
    expect(Math.abs(a.power - b.power)).toBeLessThan(0.08);
    expect(b.kind).toBe(a.kind);
  });

  it("con datos que no se pueden leer no falla: devuelve null", () => {
    for (const bad of [undefined, null, "x", 5, {}, [{}], [{ x: 1, y: 1, t: 1 }], Array.from({ length: 5 }, () => ({ x: NaN, y: NaN, t: NaN })), Array.from({ length: 6 }, (_, i) => ({ x: 10, y: 10, t: i * 16 }))]) {
      expect(() => analyzeSwipe(bad)).not.toThrow();
      expect(analyzeSwipe(bad)).toBeNull();
      expect(measureSwipe(bad)).toBeNull();
    }
  });
});

describe("las medidas no dependen del móvil", () => {
  const base = stroke({ angle: 6, ms: 240, length: 320, bend: 40, ease: "accel" });
  const reference = measureSwipe(base);

  it("da lo mismo muestreado a 30, 60, 120 o 240 puntos por segundo", () => {
    for (const hz of [30, 120, 240]) {
      const m = measureSwipe(stroke({ angle: 6, ms: 240, length: 320, bend: 40, ease: "accel", hz }));
      expect(Math.abs(m.initialHeading - reference.initialHeading), `inicio a ${hz} Hz`).toBeLessThan(4);
      expect(Math.abs(m.finalHeading - reference.finalHeading), `final a ${hz} Hz`).toBeLessThan(4);
      expect(Math.abs(m.turning - reference.turning)).toBeLessThan(6);
      expect(Math.abs(m.length / reference.length - 1)).toBeLessThan(0.03);
      expect(Math.abs(m.peakSpeed / reference.peakSpeed - 1)).toBeLessThan(0.15);
      expect(Math.abs(m.releaseSpeed / reference.releaseSpeed - 1)).toBeLessThan(0.2);
    }
  });

  it("da lo mismo en una pantalla de otro tamaño (con su altura) y en otro sitio de la pantalla", () => {
    const big = measureSwipe(stroke({ angle: 6, ms: 240, length: 320, bend: 40, ease: "accel", scale: 2, from: { x: 200, y: 620 } }), { height: 1688 });
    for (const key of ["length", "chord", "peakSpeed", "releaseSpeed", "meanSpeed"]) expect(big[key] / reference[key], key).toBeCloseTo(1, 1);
    for (const key of ["initialHeading", "finalHeading", "turning", "bulge", "straightness", "snap"]) expect(big[key], key).toBeCloseTo(reference[key], 1);
    // Trasladado y con la hora desplazada.
    const moved = measureSwipe(base.map((p) => ({ x: p.x + 90, y: p.y - 40, t: p.t + 5000 })));
    for (const key of ["length", "peakSpeed", "initialHeading", "finalHeading", "turning", "snap"]) expect(moved[key], key).toBeCloseTo(reference[key], 5);
  });

  it("el temblor del dedo (±2 px) no cambia la dirección ni la curva de forma apreciable", () => {
    const clean = analyzeSwipe(stroke({ angle: 10, bend: 45 }));
    for (const seed of [1, 2, 3, 4, 5]) {
      const shaky = analyzeSwipe(stroke({ angle: 10, bend: 45, jitter: 2, seed }));
      expect(Math.abs(shaky.aim - clean.aim), `aim seed ${seed}`).toBeLessThan(0.04);
      expect(Math.abs(shaky.curve - clean.curve), `curve seed ${seed}`).toBeLessThan(0.2);
      expect(shaky.kind).toBe(clean.kind);
    }
  });

  it("apoyar el dedo antes y tardar en soltarlo no cambia la fuerza ni la dirección", () => {
    const plain = analyzeSwipe(stroke({ angle: -8, ms: 180 }));
    const slowed = analyzeSwipe(stroke({ angle: -8, ms: 180, dwellStart: 350, dwellEnd: 300 }));
    expect(slowed.aim).toBeCloseTo(plain.aim, 2);
    expect(slowed.power).toBeCloseTo(plain.power, 1);
    expect(slowed.kind).toBe(plain.kind);
  });
});

describe("qué significa cada medida", () => {
  it("recto y rápido: sin giro, largo y cuerda iguales, rumbo recto", () => {
    const m = measureSwipe(stroke({ angle: 0, ms: 150, length: 300 }));
    expect(Math.abs(m.turning)).toBeLessThan(2);
    expect(m.straightness).toBeGreaterThan(0.99);
    expect(Math.abs(m.chordHeading)).toBeLessThan(0.5);
    expect(m.length).toBeCloseTo(300, -1);
    expect(m.peakSpeed).toBeGreaterThan(1800);
  });

  it("un arco a la derecha se abulta a la derecha y gira hacia la izquierda; el espejo, al revés", () => {
    const right = analyzeSwipe(stroke({ bend: 55 }));
    const left = analyzeSwipe(stroke({ bend: -55 }));
    expect(right.metrics.bulge).toBeGreaterThan(0.1);
    expect(right.metrics.turning).toBeLessThan(-30); // empieza a la derecha del rumbo y acaba a la izquierda
    expect(right.params.sidespin).toBeGreaterThan(0.5);
    expect(right.params.sidespinTurn).toBeGreaterThan(0.4);
    expect(left.metrics.bulge).toBeLessThan(-0.1);
    expect(left.metrics.turning).toBeGreaterThan(30);
    expect(left.params.sidespin).toBeLessThan(-0.5);
    expect(left.params.sidespinTurn).toBeLessThan(-0.4);
    expect(right.metrics.turning).toBeCloseTo(-left.metrics.turning, 0);
  });

  it("un gancho al final: la dirección con la que acaba el dedo difiere de la de la cuerda", () => {
    // Sube recto y al final tuerce a la derecha.
    const hook = [];
    for (let i = 0; i <= 24; i += 1) {
      const f = i / 24;
      const turn = Math.max(0, f - 0.7) / 0.3;
      hook.push({ x: 200 + 90 * turn * turn, y: 620 - 300 * f, t: f * 220 });
    }
    const result = analyzeSwipe(hook);
    expect(result.metrics.finalHeading).toBeGreaterThan(result.metrics.chordHeading + 8);
    expect(result.params.aimTangent).toBeGreaterThan(result.params.aimChord + 0.05);
    expect(result.params.launchAngle).toBe(result.metrics.finalHeading);
  });

  it("aceleración: acelerar hasta soltar es golpe seco; frenar, no; y se nota la parada antes de soltar", () => {
    const accelerating = measureSwipe(stroke({ ease: "accel", ms: 240 }));
    const decelerating = measureSwipe(stroke({ ease: "decel", ms: 240 }));
    const steady = measureSwipe(stroke({ ease: "linear", ms: 240 }));
    expect(accelerating.snap).toBeGreaterThan(0.25);
    expect(decelerating.snap).toBeLessThan(-0.25);
    expect(Math.abs(steady.snap)).toBeLessThan(0.25);
    expect(accelerating.releaseSpeed).toBeGreaterThan(decelerating.releaseSpeed);
    expect(accelerating.peakAcceleration).toBeGreaterThan(steady.peakAcceleration);
    expect(measureSwipe(stroke({ ms: 240, dwellEnd: 300 })).holdMs).toBeGreaterThan(200);
    expect(steady.holdMs).toBeLessThan(40);
  });

  it("valores continuos: flotante = lento y recto; topspin = rápido y acelerando; profundidad por largo y por velocidad", () => {
    const floaty = analyzeSwipe(stroke({ ms: 700, length: 220 })).params;
    const hard = analyzeSwipe(stroke({ ms: 150, length: 330, ease: "accel" })).params;
    const curved = analyzeSwipe(stroke({ ms: 700, length: 220, bend: 50 })).params;
    expect(floaty.floatiness).toBeGreaterThan(0.8);
    expect(hard.floatiness).toBeLessThan(0.05);
    expect(curved.floatiness).toBeLessThan(0.3); // lento pero con curva: ya no es un flotante limpio
    expect(hard.topspin).toBeGreaterThan(floaty.topspin + 0.4);
    expect(floaty.topspin).toBeLessThan(0.1);
    // Profundidad: por largo crece con el largo; por velocidad es la de siempre.
    const short = analyzeSwipe(stroke({ ms: 200, length: 120 })).params;
    const long = analyzeSwipe(stroke({ ms: 200, length: 420 })).params;
    expect(long.depthByLength).toBeGreaterThan(short.depthByLength + 0.3);
    expect(long.lengthNorm).toBeGreaterThan(short.lengthNorm);
    const slowStroke = analyzeSwipe(stroke({ ms: 600, length: 300 }));
    expect(slowStroke.params.depthBySpeed).toBe(slowStroke.power);
    // A velocidad parecida, el largo cambia la profundidad por largo pero no la de por velocidad: son dos maneras de decidirlo.
    const a = analyzeSwipe(stroke({ ms: 200, length: 150 }));
    const b = analyzeSwipe(stroke({ ms: 400, length: 300 }));
    expect(Math.abs(a.params.depthBySpeed - b.params.depthBySpeed)).toBeLessThan(0.1);
    expect(b.params.depthByLength).toBeGreaterThan(a.params.depthByLength + 0.2);
    for (const key of ["lengthNorm", "flatness", "topspin", "floatiness", "depthByLength"]) expect(hard[key]).toBeGreaterThanOrEqual(0), expect(hard[key]).toBeLessThanOrEqual(1);
    for (const key of ["sidespin", "sidespinTurn"]) expect(Math.abs(hard[key])).toBeLessThanOrEqual(1);
  });
});

describe("configuración", () => {
  it("se cambia sin tocar el código, solo valen los umbrales que existen y que sean números, y se puede volver atrás", () => {
    const slow = stroke({ ms: 600, length: 300 });
    expect(analyzeSwipe(slow).kind).toBe("float");
    setSwipeConfig({ floatSpeed: 200, desconocido: 5, slowSpeed: "x", fastSpeed: NaN });
    expect(analyzeSwipe(slow).kind).toBe("power");
    resetSwipeConfig();
    expect(analyzeSwipe(slow).kind).toBe("float");
    // El ángulo que cubre la pista: con menos grados, el mismo gesto va más a un lado.
    const tilted = stroke({ angle: 14 });
    const before = analyzeSwipe(tilted).aim;
    setSwipeConfig({ maxAngle: 14 });
    expect(analyzeSwipe(tilted).aim).toBeGreaterThan(before);
  });

  it("lee los umbrales guardados en el móvil (rotta-gesto) al cargar", async () => {
    vi.resetModules();
    localStorage.setItem("rotta-gesto", JSON.stringify({ floatSpeed: 200, bogus: 1 }));
    try {
      const fresh = await import("@/app/swipe.js");
      expect(fresh.SWIPE.floatSpeed).toBe(200);
      expect(fresh.analyzeSwipe(stroke({ ms: 600, length: 300 })).kind).toBe("power");
      localStorage.setItem("rotta-gesto", "esto no es json");
      vi.resetModules();
      const broken = await import("@/app/swipe.js");
      expect(broken.SWIPE.floatSpeed).toBe(700); // los de siempre
    } finally {
      localStorage.removeItem("rotta-gesto");
    }
  });
});

describe("siempre lo mismo y sin números raros", () => {
  it("el mismo gesto da exactamente el mismo resultado, y se puede guardar como JSON", () => {
    const points = stroke({ angle: 7, bend: 33, ease: "accel", jitter: 1.5, seed: 9 });
    const first = analyzeSwipe(points);
    expect(analyzeSwipe(points)).toEqual(first);
    expect(JSON.parse(JSON.stringify(first))).toEqual(first);
  });

  it("con 600 gestos al azar nunca sale un NaN ni algo fuera de rango", () => {
    let state = 42;
    const random = () => {
      state = (state * 16807) % 2147483647;
      return state / 2147483647;
    };
    let valid = 0;
    for (let i = 0; i < 600; i += 1) {
      const result = analyzeSwipe(stroke({ angle: (random() - 0.5) * 100, ms: 80 + random() * 900, length: 20 + random() * 500, bend: (random() - 0.5) * 160, hz: [30, 60, 90, 120][i % 4], ease: ["linear", "accel", "decel"][i % 3], jitter: random() * 3, dwellStart: random() * 300, dwellEnd: random() * 300, seed: i + 1 }));
      if (!result) continue;
      valid += 1;
      const numbers = [result.aim, result.power, result.curve, result.speed, ...Object.values(result.metrics).filter((v) => typeof v === "number"), ...Object.values(result.params)];
      expect(numbers.every(Number.isFinite), `gesto ${i}`).toBe(true);
      expect(result.aim).toBeGreaterThanOrEqual(0);
      expect(result.aim).toBeLessThanOrEqual(1);
      expect(result.power).toBeGreaterThanOrEqual(0);
      expect(result.power).toBeLessThanOrEqual(1);
      expect(Math.abs(result.curve)).toBeLessThanOrEqual(1);
      expect(result.metrics.straightness).toBeLessThanOrEqual(1.0001);
      expect(Math.abs(result.metrics.turning)).toBeLessThanOrEqual(180);
    }
    expect(valid).toBeGreaterThan(300);
  });
});

describe("rendimiento", () => {
  it("analizar un gesto largo (240 Hz, 1,2 s) cuesta menos de 3 ms de media: se hace en cada movimiento del dedo", () => {
    const points = stroke({ angle: 5, ms: 1200, length: 320, bend: 40, hz: 240, jitter: 1 });
    expect(points.length).toBeGreaterThan(250);
    analyzeSwipe(points); // calentar
    const started = performance.now();
    for (let i = 0; i < 100; i += 1) analyzeSwipe(points);
    expect((performance.now() - started) / 100).toBeLessThan(3);
  });
});
