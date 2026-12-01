import { describe, expect, it } from "vitest";
import { DOLLY_MS, FLIGHT_CAM, INTRO_MS, LINE_CAM, PLAY_CAM, SERVE_CAM, cameraFor, worldOf } from "@/app/duelCamera.js";

const near = (a, b) => a.forEach((value, i) => expect(value).toBeCloseTo(b[i], 5));

describe("duelCamera", () => {
  it("los planos enlazan sin saltos: la dolly acaba donde empieza el saque", () => {
    near(cameraFor({ phase: "dolly", st: DOLLY_MS }).position, SERVE_CAM.position);
    near(cameraFor({ phase: "dolly", st: 0 }).target, cameraFor({ phase: "dolly", st: -50 }).target);
    expect(cameraFor({ phase: "intro", st: INTRO_MS }).position[2]).toBeGreaterThan(cameraFor({ phase: "intro", st: 0 }).position[2]);
  });

  it("al sacar: plano cercano detrás del jugador, se abre en la batida y sigue al balón sin cruzar la red", () => {
    near(cameraFor({ phase: "runup", mode: "serve", t: 0, contact: 2265 }).position, SERVE_CAM.position);
    near(cameraFor({ phase: "runup", mode: "serve", t: 2265 - 170, contact: 2265 }).position, LINE_CAM.position);
    near(cameraFor({ phase: "swipe", mode: "serve", t: 2095, contact: 2265 }).position, LINE_CAM.position);
    // Al golpear, la cámara sale del plano de dibujar sin saltos y luego persigue al balón.
    const start = cameraFor({ phase: "flying", mode: "serve", t: 2265, contact: 2265, ball: [0, 3, 9] });
    near(start.position, LINE_CAM.position);
    // Y acaba alta detrás de ti, mirando al campo del rival (sin perseguir al balón al techo ni ponerse tras la red).
    const end = cameraFor({ phase: "landed", mode: "serve", t: 5000, contact: 2265, ball: [-2, 6, -8] });
    near(end.position, FLIGHT_CAM.position);
    expect(end.position[1]).toBeGreaterThan(8);
  });

  it("quien saca está en el centro de la pista y el plano cercano lo enseña entero (no queda fuera de la imagen)", () => {
    // Desde la cámara, el jugador (x = 0, a ~11,5 m al empezar) debe quedar dentro del campo de visión vertical (~68°).
    const angleBelow = (cam, point) => {
      const dir = (a, b) => Math.atan2(a[1] - b[1], Math.hypot(a[0] - b[0], a[2] - b[2])) * (180 / Math.PI);
      return { player: dir(cam.position, point), center: dir(cam.position, cam.target) };
    };
    const head = [0, 1.7, 10.6];
    const { player, center } = angleBelow(SERVE_CAM, head);
    expect(Math.abs(player - center)).toBeLessThan(30); // dentro de la mitad del campo de visión
    expect(SERVE_CAM.position[0]).toBe(0);
    expect(SERVE_CAM.target[0]).toBe(0); // centrado en la pista
  });

  it("al recibir la cámara es siempre la de jugar (quieta, detrás de tu fondo)", () => {
    near(cameraFor({ phase: "ready", mode: "receive" }).position, PLAY_CAM.position);
    near(cameraFor({ phase: "incoming", mode: "receive", t: 1000, contact: 1000 }).position, PLAY_CAM.position);
    // Quieta aunque el balón suba mucho: si se moviera, el dedo apuntaría a otro sitio del suelo.
    const high = cameraFor({ phase: "incoming", mode: "receive", t: 1000, contact: 1000, ball: [0, 6.5, -2] });
    near(high.position, PLAY_CAM.position);
    near(high.target, PLAY_CAM.target);
  });

  it("worldOf pasa de la pizarra a metros", () => {
    near(worldOf({ x: 0.5, y: 0.5 }, 2), [0, 2, 0]);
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

  it("al parar el tiempo en el golpe, el balón queda abajo y el campo del rival se ve grande (para dibujar la línea)", () => {
    // Dónde se ve un punto en la pantalla (0 = arriba, 1 = abajo) con la lente vertical de 68° de un móvil.
    const sub = (a, b) => a.map((v, i) => v - b[i]);
    const dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0);
    const norm = (a) => a.map((v) => v / Math.hypot(...a));
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const fromTop = (cam, point) => {
      const f = norm(sub(cam.target, cam.position));
      const right = norm(cross(f, [0, 1, 0]));
      const up = cross(right, f);
      const v = sub(point, cam.position);
      return 0.5 - dot(v, up) / dot(v, f) / Math.tan((34 * Math.PI) / 180) / 2;
    };
    // El plano de dibujar: el balón abajo (pero por encima del menú) y el campo del rival grande (de la red al fondo, más del 15 %).
    const ball = fromTop(LINE_CAM, [0.45, 2.3, 8.6]);
    expect(ball).toBeGreaterThan(0.7);
    expect(ball).toBeLessThan(0.86);
    const net = fromTop(LINE_CAM, [0, 0, 0]);
    const far = fromTop(LINE_CAM, [0, 0, -9]);
    expect(net - far).toBeGreaterThan(0.15);
    expect(far).toBeGreaterThan(0.2);
  });

  it("ninguna cámara mira por encima del horizonte (el visor la recolocaría y las imágenes no saldrían donde se calcula)", () => {
    const phases = [["dolly", "serve"], ["start", "serve"], ["runup", "serve"], ["swipe", "serve"], ["flying", "serve"], ["landed", "serve"], ["ready", "receive"], ["incoming", "receive"], ["landed", "receive"], ["intro", "serve"], ["done", "serve"]];
    for (const [phase, mode] of phases) {
      for (let step = 0; step <= 30; step += 1) {
        for (const ball of [[0.3, 2.9, 8.9], [0.4, 3.4, 9.0], [0.5, 4.2, 8.7], [-2, 0.3, -8], [0, 1, 4]]) {
          const { position, target } = cameraFor({ phase, mode, st: step * 100, t: step * 110, contact: 2265, ball, wall: step * 40 });
          expect(target[1], `${phase} ${mode} ${step} ${ball}`).toBeLessThanOrEqual(position[1] + 1e-9);
        }
      }
    }
  });
});
