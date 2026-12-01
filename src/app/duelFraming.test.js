import { describe, expect, it } from "vitest";
import { actionDuration, applyRecording } from "@/app/boardRecording.js";
import { gesturePlan, jumpAt } from "@/app/character/gestureTimes.js";
import { ballStateAt } from "@/app/components/board/Board3D.jsx";
import { ballWorldOf, cameraFor, worldOf } from "@/app/duelCamera.js";
import { flightOffset, serveBallSpot, serveScene, serveTarget } from "@/app/duelScene.js";

// Con la jugada de verdad (la carrerilla, el lanzamiento, el salto y el golpe) y con la cámara de verdad, ¿quien saca y el balón se ven
// durante toda la batida y, al parar el tiempo en el golpe, el balón queda en la parte baja de la pantalla?
const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
const norm = (a) => a.map((v) => v / Math.hypot(...a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// Dónde se ve un punto: 0 = arriba de la pantalla, 1 = abajo (lente vertical de 68° de un móvil).
function fromTop(cam, point) {
  const f = norm(sub(cam.target, cam.position));
  const right = norm(cross(f, [0, 1, 0]));
  const up = cross(right, f);
  const v = sub(point, cam.position);
  return 0.5 - dot(v, up) / dot(v, f) / Math.tan((34 * Math.PI) / 180) / 2;
}

describe("encuadre del saque", () => {
  const scene = serveScene(serveTarget({ x: 0.5, depth: 0.8 }), { me: "Ana", rival: "Luis" });
  const freeze = scene.contact - 170;
  const worldAt = (t) => {
    const frame = applyRecording(scene.elements, scene.recording, t, null);
    const me = frame.find((e) => e.id === "me");
    const spot = serveBallSpot(scene, t) ?? frame.find((e) => e.type === "ball");
    const height = ballStateAt(scene.recording, t, new Set(["ball"])).heights.get("ball") ?? 0;
    // Con el salto: la altura del cuerpo sube lo que salta en ese momento del gesto.
    const begin = scene.recording.actions.find((item) => item.id === "me").t;
    const jump = jumpAt(gesturePlan("saque"), (t - begin) / actionDuration("saque")); // en metros
    return { subject: worldOf(me, 1.4 + jump), ball: ballWorldOf(spot, height, 1.4), head: worldOf(me, 1.7 + jump) };
  };

  it("durante la batida se ven quien saca y el balón (ni cortados por arriba ni escondidos tras el menú de abajo)", () => {
    for (let t = 0; t <= freeze; t += 100) {
      const { subject, ball, head } = worldAt(t);
      const cam = cameraFor({ phase: t === 0 ? "start" : "runup", mode: "serve", t, contact: scene.contact, ball, subject, wall: 0 });
      const ballFrac = fromTop(cam, ball);
      const headFrac = fromTop(cam, head);
      expect(ballFrac, `balón en t=${t}`).toBeGreaterThan(0.03);
      expect(ballFrac).toBeLessThan(0.9);
      expect(headFrac, `cabeza en t=${t}`).toBeGreaterThan(0.03);
      expect(headFrac).toBeLessThan(0.95); // a lo sumo su cabeza roza el menú de abajo
    }
  });

  it("al parar el tiempo en el golpe el balón queda en la parte baja y quien saca sigue a la vista", () => {
    const { subject, ball, head } = worldAt(freeze);
    const cam = cameraFor({ phase: "swipe", mode: "serve", t: freeze, contact: scene.contact, ball, subject, wall: 0 });
    expect(fromTop(cam, ball)).toBeGreaterThan(0.58); // por debajo de la mitad: arriba queda sitio para el trazo
    expect(fromTop(cam, ball)).toBeLessThan(0.75);
    expect(fromTop(cam, head)).toBeLessThan(0.95); // quien saca sigue en la pantalla (su cabeza roza el menú)
  });
});

describe("vuelo del balón con efecto", () => {
  // La trayectoria vista desde arriba (x, z en metros) desde el golpe hasta que se corta en la red, con el desvío del efecto.
  const trajectory = (fx, step = 20) => {
    const scene = { ...serveScene(serveTarget({ x: 0.5, depth: 0.8 }), { me: "Ana", rival: "Luis" }, fx) };
    const points = [];
    for (let t = scene.contact + 1; t <= scene.cut; t += step) {
      const frame = applyRecording(scene.elements, scene.recording, t, null);
      const ball = frame.find((e) => e.type === "ball");
      points.push({ x: (ball.x + flightOffset(scene, t)) * 10 - 5, z: (ball.y * 190 - 95) * 0.1 });
    }
    return points;
  };
  const turns = (points) => points.slice(2).map((p, i) => {
    const a = Math.atan2(points[i + 1].z - points[i].z, points[i + 1].x - points[i].x);
    const b = Math.atan2(p.z - points[i + 1].z, p.x - points[i + 1].x);
    return Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)));
  });
  const arc = [0, 0.55, 0.95, 1, 0.8, 0.45, 0.15, 0];

  it("es una curva continua: sin esquinas ni cambios bruscos de dirección, igual que la línea dibujada", () => {
    // Una curva dibujada (un arco muy cerrado o una S entera) gira como mucho ~8° por cada 20 ms: sin esquinas (un cambio brusco serían 15° o más).
    for (const [path, limit] of [[arc, 0.14], [arc.map((v) => -v), 0.14], [[0, 0.5, 1, 0.5, 0, -0.5, -1, 0], 0.14]]) {
      const points = trajectory({ curve: 0.8, kind: "power", path });
      expect(points.length).toBeGreaterThan(25);
      expect(Math.max(...turns(points))).toBeLessThan(limit);
    }
  });

  it("con la curva fuerte el balón se aparta de verdad de la recta (varios metros) y vuelve; sin trazo, casi recto", () => {
    const straight = trajectory({ curve: 0, kind: "power", path: null });
    const curved = trajectory({ curve: 1, kind: "power", path: arc });
    const gap = curved.map((p, i) => Math.abs(p.x - straight[i].x));
    expect(Math.max(...gap)).toBeGreaterThan(2.5); // varios metros a un lado antes de cortarse en la red
    // Y progresivo: el desvío crece poco a poco (nunca un salto de más de 0,35 m entre dos pasos de 20 ms).
    expect(Math.max(...gap.slice(1).map((g, i) => Math.abs(g - gap[i])))).toBeLessThan(0.35);
    // Hacia el lado contrario, simétrico.
    const mirrored = trajectory({ curve: -1, kind: "power", path: arc.map((v) => -v) });
    expect(Math.max(...mirrored.map((p, i) => Math.abs(p.x - straight[i].x)))).toBeCloseTo(Math.max(...gap), 1);
    // Con un trazo derecho no se aparta.
    expect(Math.max(...trajectory({ curve: 0, kind: "power", path: [0, 0, 0, 0, 0, 0, 0, 0] }).map((p, i) => Math.abs(p.x - straight[i].x)))).toBeLessThan(0.01);
  });
});
