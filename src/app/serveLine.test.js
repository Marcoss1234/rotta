import { describe, expect, it } from "vitest";
import { APEX_MAX, CIRCLE_MAX, CIRCLE_MIN, FORWARD_CONE, circleSize, MAX_POINTS, MAX_TURN, TURN_PER_METER, lineTurn, strokeLevel, NET_CLEAR, NET_Y, REACH_MAX, REACH_MIN, ballAt, extendLine, fingerLevel, heightAt, isEdge, lineShot, packLine, reachFor, verdictAt } from "@/app/serveLine.js";

const START = { x: 0.545, y: 0.955 };
const meters = (a, b) => Math.hypot((a.x - b.x) * 10, (a.y - b.y) * 19);
// Dibujar en vivo: una lista de puntos del dedo, con la velocidad del dedo `level`.
const draw = (points, level) => points.reduce((line, point) => extendLine(line, point, level), [START]);
const arc = Array.from({ length: 30 }, (_, i) => {
  const f = (i + 1) / 30;
  return { x: 0.545 + 0.25 * Math.sin(Math.PI * f) - 0.2 * f, y: 0.955 - 0.85 * f };
});

describe("serveLine: la línea en vivo", () => {
  it("la línea sale del balón y sigue al dedo tal cual mientras avanza (con una curva normal)", () => {
    // Una curva suave hacia la izquierda que gira cerca del balón y se endereza (dentro de los límites del efecto).
    const gentle = Array.from({ length: 30 }, (_, i) => {
      const f = (i + 1) / 30;
      return { x: 0.545 - 0.12 * (1 - (1 - f) ** 2), y: 0.955 - 0.85 * f }; // gira sobre todo al principio
    });
    const line = draw(gentle, 1);
    expect(line[0]).toEqual(START);
    expect(line.length).toBeGreaterThan(10);
    // Cada punto de la línea es un punto por donde pasó el dedo.
    // (al final, lejos del balón, el efecto ya no gira: puede quedarse unos centímetros al lado)
    for (const point of line.slice(1)) expect(gentle.some((spot) => meters(spot, point) < 0.05)).toBe(true);
  });

  it("ir hacia atrás o hacer un rosco no mueve la línea: solo crece alejándose del balón", () => {
    const forward = [{ x: 0.5, y: 0.8 }, { x: 0.5, y: 0.6 }];
    const back = [{ x: 0.5, y: 0.7 }, { x: 0.6, y: 0.75 }]; // vuelve hacia el balón
    expect(draw([...forward, ...back], 1)).toEqual(draw(forward, 1));
    const distances = draw(arc, 1).map((point) => meters(START, point));
    distances.slice(1).forEach((d, i) => expect(d).toBeGreaterThan(distances[i]));
  });

  it("hasta dónde llega depende de lo rápido que va el dedo, y se para en el tope", () => {
    expect(reachFor(0)).toBe(REACH_MIN);
    expect(reachFor(1)).toBe(REACH_MAX);
    const far = [{ x: 0.5, y: 0.6 }, { x: 0.5, y: 0.3 }, { x: 0.5, y: 0.05 }];
    const slow = draw(far, 0);
    const fast = draw(far, 1);
    expect(meters(START, slow.at(-1))).toBeCloseTo(REACH_MIN, 1);
    expect(meters(START, fast.at(-1))).toBeGreaterThan(meters(START, slow.at(-1)) + 5);
    // Una vez en el tope, no crece más aunque sigas.
    expect(extendLine(slow, { x: 0.5, y: 0.0 }, 0)).toBe(slow);
  });
});

describe("serveLine: el efecto", () => {
  // Una S: primero curva a la derecha y luego a la izquierda.
  const sCurve = Array.from({ length: 40 }, (_, i) => {
    const f = (i + 1) / 40;
    return { x: 0.545 + 0.2 * Math.sin(2 * Math.PI * f), y: 0.955 - 0.85 * f };
  });
  it("solo un efecto: después de curvar hacia un lado, no curva hacia el otro", () => {
    const line = draw(sCurve, 1);
    const turns = [];
    for (let i = 2; i < line.length; i += 1) turns.push(lineTurn(line.slice(0, i + 1)) - lineTurn(line.slice(0, i)));
    const settled = turns.findIndex((_, i) => Math.abs(lineTurn(line.slice(0, i + 3))) > 0.2);
    const sign = Math.sign(lineTurn(line.slice(0, settled + 3)));
    for (const turn of turns.slice(settled + 1)) expect(turn * sign).toBeGreaterThanOrEqual(-0.01); // (redondeo de los puntos)
  });
  it("una línea recta va recta aunque el dedo empiece a un lado del balón (y con un poco de temblor)", () => {
    for (const side of [-0.06, 0.06]) {
      const finger = Array.from({ length: 30 }, (_, i) => {
        const f = i / 29;
        const wobble = 0.004 * Math.sin(i * 2.3); // el temblor del dedo
        return { x: 0.545 + side + (0.3 - 0.545 - side) * f + wobble, y: 0.95 - 0.83 * f };
      });
      const end = draw(finger, 1).at(-1);
      // Acaba cerca de donde fue el dedo (no se va hacia un lado).
      expect(Math.hypot((end.x - finger.at(-1).x) * 10, (end.y - finger.at(-1).y) * 19)).toBeLessThan(0.6);
    }
  });

  it("si el dedo empieza por detrás del balón, eso no cuenta y la línea sale recta hacia delante", () => {
    const finger = Array.from({ length: 30 }, (_, i) => ({ x: 0.5, y: 0.99 - 0.035 * i })); // empieza detrás del balón
    const line = draw(finger, 1);
    line.slice(1).forEach((spot) => expect(spot.y).toBeLessThan(START.y));
    expect(Math.abs(line.at(-1).x - 0.5)).toBeLessThan(0.02);
  });

  it("el flick: recto hacia el fondo y al final un tirón de lado casi no desvía el balón", () => {
    const straight = Array.from({ length: 24 }, (_, i) => ({ x: 0.5, y: 0.93 - 0.032 * i })); // hasta y ≈ 0.19
    const flick = [...straight, { x: 0.65, y: 0.17 }, { x: 0.8, y: 0.16 }, { x: 0.95, y: 0.15 }]; // de golpe hacia la derecha
    const line = draw(flick, 1);
    const end = line.at(-1);
    const turnedAtEnd = Math.abs(lineTurn(line) - lineTurn(draw(straight, 1)));
    // Los últimos metros solo pueden girar TURN_PER_METER por metro: el balón no se va a la banda.
    const extra = Math.hypot((end.x - straight.at(-1).x) * 10, (end.y - straight.at(-1).y) * 19);
    expect(turnedAtEnd).toBeLessThanOrEqual(TURN_PER_METER * extra + 0.02);
    expect(turnedAtEnd).toBeLessThan(0.1); // lejos del balón ya casi no gira (menos de 6°)
    expect(end.x).toBeLessThan(0.56);
  });

  it("siempre hacia delante: una línea casi de lado se queda en el cono", () => {
    const sideways = Array.from({ length: 30 }, (_, i) => ({ x: 0.5 + 0.03 * i, y: 0.9 - 0.004 * i }));
    const line = draw(sideways, 1);
    for (let i = 2; i < line.length; i += 1) {
      const heading = Math.atan2((line[i].y - line[i - 1].y) * 19, (line[i].x - line[i - 1].x) * 10);
      expect(Math.abs(Math.atan2(Math.sin(heading + Math.PI / 2), Math.cos(heading + Math.PI / 2)))).toBeLessThanOrEqual(FORWARD_CONE + 0.02);
    }
  });

  it("como mucho un cuarto de vuelta de efecto en total (un rosco no gira más)", () => {
    const circle = Array.from({ length: 60 }, (_, i) => {
      const angle = (2 * Math.PI * (i + 1)) / 60;
      return { x: 0.545 + 0.2 * Math.sin(angle), y: 0.955 - 0.25 * (1 - Math.cos(angle)) - 0.006 * i };
    });
    expect(Math.abs(lineTurn(draw(circle, 1)))).toBeLessThanOrEqual(MAX_TURN + 0.01);
    expect(Math.abs(lineTurn(draw(sCurve, 1)))).toBeLessThanOrEqual(MAX_TURN + 0.01);
  });
});

describe("serveLine: el círculo del que recibe", () => {
  it("recta y rápida = círculo pequeño; con mucho efecto o despacio, más grande", () => {
    const fastStraight = circleSize(0, 200);
    const fastBigCurve = circleSize(MAX_TURN, 250);
    const slowStraight = circleSize(0, 1500);
    const slowCurve = circleSize(MAX_TURN, 2500);
    expect(fastStraight).toBe(CIRCLE_MIN);
    expect(fastBigCurve).toBeGreaterThan(fastStraight + 0.5); // aunque sea rápida, el efecto lo abre
    expect(slowStraight).toBeGreaterThan(fastStraight + 0.3); // despacio también
    expect(slowStraight).toBeLessThan(fastBigCurve); // un poco más lenta pero sin tanta curva: no tanto
    expect(slowCurve).toBe(CIRCLE_MAX);
    expect(circleSize(-MAX_TURN, 250)).toBe(fastBigCurve); // da igual hacia qué lado
  });
});

describe("serveLine: el vuelo", () => {
  it("el balón cae justo donde acaba la línea que ves, y la sigue", () => {
    const line = draw(arc, 1);
    const shot = lineShot(line, 0.6, START);
    expect(shot.land).toEqual({ x: line.at(-1).x, y: line.at(-1).y });
    expect(ballAt(shot, 0)).toMatchObject({ x: expect.closeTo(START.x, 4), y: expect.closeTo(START.y, 4) });
    // A mitad de vuelo pasa por encima de la línea dibujada (no por la recta).
    const middle = ballAt(shot, shot.ms / 2);
    let nearest = Infinity;
    for (let i = 1; i < line.length; i += 1) {
      for (let k = 0; k <= 10; k += 1) {
        const spot = { x: line[i - 1].x + ((line[i].x - line[i - 1].x) * k) / 10, y: line[i - 1].y + ((line[i].y - line[i - 1].y) * k) / 10 };
        nearest = Math.min(nearest, meters(spot, middle));
      }
    }
    expect(nearest).toBeLessThan(0.1);
  });

  it("siempre pasa la red con margen si cae al otro lado, también en llamas", () => {
    for (const fire of [false, true]) {
      for (const end of [{ x: 0.5, y: 0.45 }, { x: 0.1, y: 0.05 }, { x: 0.9, y: 0.3 }]) {
        const shot = lineShot([START, end], 0.5, START, { fire });
        expect(shot.netAt).not.toBeNull();
        expect(heightAt(shot, shot.netAt)).toBeGreaterThanOrEqual(NET_CLEAR - 0.01);
      }
    }
  });

  it("más rápido el dedo, más rápido el saque (y más bajo); en llamas, más rápido aún", () => {
    const line = [START, { x: 0.5, y: 0.08 }];
    const soft = lineShot(line, 0, START);
    const hard = lineShot(line, 1, START);
    expect(hard.ms).toBeLessThan(soft.ms * 0.75);
    const apex = (shot) => Math.max(...Array.from({ length: 50 }, (_, i) => heightAt(shot, i / 49)));
    expect(apex(hard)).toBeLessThan(apex(soft));
    expect(lineShot(line, 0.5, START, { fire: true }).ms).toBeLessThan(lineShot(line, 0.5, START).ms);
  });

  it("un saque lento con una línea larga no sube más de APEX_MAX", () => {
    const shot = lineShot(draw(arc, 1), 0, START);
    expect(Math.max(...Array.from({ length: 80 }, (_, i) => heightAt(shot, i / 79)))).toBeLessThanOrEqual(APEX_MAX + 0.05);
  });

  it("es determinista: con los mismos datos, el mismo vuelo", () => {
    expect(lineShot(draw(arc, 0.7), 0.7, START)).toEqual(lineShot(draw(arc, 0.7), 0.7, START));
  });

  it("red, fuera, dentro y al límite (como el servidor)", () => {
    expect(verdictAt({ x: 0.5, y: 0.6 })).toBe("net");
    expect(verdictAt({ x: 0.5, y: NET_Y })).toBe("net");
    expect(verdictAt({ x: 0.5, y: 0.3 })).toBe("in");
    expect(verdictAt({ x: 0.02, y: 0.3 })).toBe("out");
    expect(verdictAt({ x: 0.5, y: 0.01 })).toBe("out");
    expect(verdictAt({ x: 0.955, y: 0.3 })).toBe("in"); // pisa la línea
    expect(isEdge({ x: 0.1, y: 0.3 })).toBe(true);
    expect(isEdge({ x: 0.5, y: 0.3 })).toBe(false);
    expect(isEdge({ x: 0.01, y: 0.3 })).toBe(false);
  });

  it("packLine: limpia, quita repetidos y no pasa de MAX_POINTS; sin línea, nada", () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ x: 0.5, y: 0.95 - i * 0.004 }));
    const packed = packLine([null, { x: NaN, y: 1 }, ...many]);
    expect(packed.length).toBeLessThanOrEqual(MAX_POINTS);
    expect(packed.at(-1).y).toBeCloseTo(many.at(-1).y, 4);
    expect(lineShot([START], 0.5, START)).toBeNull();
  });

  it("strokeLevel: manda la velocidad media; un tirón rápido y luego despacio da poco", () => {
    const fastAll = Array.from({ length: 11 }, (_, i) => ({ x: 200, y: 800 - i * 40, t: i * 16 }));
    expect(strokeLevel(fastAll, 800)).toBe(1);
    const jerkThenSlow = [
      ...Array.from({ length: 4 }, (_, i) => ({ x: 200, y: 800 - i * 40, t: i * 10 })),
      ...Array.from({ length: 30 }, (_, i) => ({ x: 200, y: 680 - i * 6, t: 40 + (i + 1) * 40 })),
    ];
    expect(strokeLevel(jerkThenSlow, 800)).toBeLessThan(0.3);
  });

  it("fingerLevel: lento 0, rápido 1", () => {
    const swipe = (pxPerMs) => Array.from({ length: 10 }, (_, i) => ({ x: 200, y: 700 - i * 16 * pxPerMs, t: i * 16 }));
    expect(fingerLevel(swipe(0.2), 800)).toBe(0);
    expect(fingerLevel(swipe(4), 800)).toBe(1);
  });
});
