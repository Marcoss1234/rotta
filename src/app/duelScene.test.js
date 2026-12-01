import { describe, expect, it } from "vitest";
import { ballStateAt } from "@/app/components/board/Board3D.jsx";
import { FOLLOW_MS, PATH_REACH, flightOffset, follow, receiveBox, FAR_CONTACT, FAR_START, FAR_TAKEOFF, HOME, SERVE_CONTACT, SERVE_SPOT, incomingScene, serveBallSpot, incomingTarget, serveScene, serveTarget, tapToField } from "@/app/duelScene.js";

const names = { me: "Ana Pérez", rival: "Luis Gil" };

describe("duelScene", () => {
  it("un saque: golpea y después cae, y el balón sale de la mano de quien saca", () => {
    const scene = serveScene(serveTarget({ x: 0.5, depth: 0.8 }), names);
    expect(scene.contact).toBeGreaterThan(0);
    expect(scene.arrival).toBeGreaterThan(scene.contact + 800);
    expect(scene.recording.actions.some((item) => item.id === "me" && item.action === "saque")).toBe(true);
    expect(scene.elements.find((element) => element.id === "ball").y).toBeGreaterThan(0.9);
  });

  it("el saque se corta antes de pasar la red, también el que se quedaría en ella", () => {
    for (const shot of [{ x: 0.5, depth: 0.9 }, { x: 0.5, depth: 0.1 }, { x: 0.5, depth: -0.1 }, { x: 1.2, depth: 1.2 }]) {
      const scene = serveScene(serveTarget(shot), names);
      expect(scene.cut).toBeGreaterThan(scene.contact);
      expect(scene.cut).toBeLessThan(scene.arrival);
    }
    const deep = serveScene(serveTarget({ x: 0.5, depth: 1 }), names);
    expect(deep.cut).toBeLessThan(deep.contact + (deep.arrival - deep.contact) * 0.6);
  });

  it("la red se queda antes y fuera pasa de la línea", () => {
    expect(serveTarget({ x: 0.5, depth: -0.1 }).y).toBeGreaterThan(0.5);
    expect(serveTarget({ x: 0.5, depth: 1.3 }).y).toBeLessThan(0.05);
    expect(incomingTarget({ x: 0.5, depth: -0.1 }).y).toBeLessThan(0.5);
    expect(incomingTarget({ x: 0.5, depth: 1.3 }).y).toBeGreaterThan(0.95);
  });

  it("tocar en el suelo se vuelve a las coordenadas del que saca (la pista se da la vuelta)", () => {
    const left = tapToField({ x: 0.2, y: 0.9 });
    const right = tapToField({ x: 0.8, y: 0.9 });
    expect(left.x).toBeGreaterThan(right.x);
    expect(tapToField({ x: 0.5, y: 0.55 }).depth).toBeLessThan(tapToField({ x: 0.5, y: 0.95 }).depth);
    expect(tapToField({ x: 0.5, y: 0.2 }).board.y).toBe(0.52); // tocar en su campo se queda en el nuestro
  });

  it("recibir: sin tocar me quedo quieto; si toco, corro desde ese momento; si lo recibo, juego el balón", () => {
    const landing = incomingTarget({ x: 0.3, depth: 0.7 });
    const idle = incomingScene(landing, names);
    expect(idle.recording.tracks.some((track) => track.id === "me")).toBe(false);
    const lunge = incomingScene(landing, names, { at: 1500, spot: { x: 0.7, y: 0.9 }, received: false });
    const run = lunge.recording.tracks.find((track) => track.id === "me").points;
    expect(run[0].slice(1)).toEqual([HOME.x, HOME.y]);
    expect(run[1][0]).toBe(1500);
    expect(lunge.recording.actions.some((item) => item.id === "me" && item.action === "defensa")).toBe(true);
    const good = incomingScene(landing, names, { at: 1500, spot: landing, received: true });
    expect(good.recording.actions.some((item) => item.id === "me" && item.action === "recepcion")).toBe(true);
    expect(good.recording.tracks.find((track) => track.id === "me").points.at(-1).slice(1)).toEqual([landing.x, landing.y]);
  });

  it("al sacar, el balón va por delante de quien corre (lo lanza hacia delante) y se golpea delante de donde salta", () => {
    const scene = serveScene(serveTarget({ x: 0.5, depth: 0.8 }), names);
    const me = scene.recording.tracks.find((track) => track.id === "me").points;
    const takeoff = me.at(-1);
    // Quien saca despega en su sitio y el balón se golpea más cerca de la red (y menor), no detrás.
    expect(SERVE_CONTACT.y).toBeLessThan(SERVE_SPOT.y);
    // Entre soltarlo y el golpe, el balón siempre va por delante de él (hacia la red) y nunca por detrás.
    for (let at = scene.release + 150; at < scene.contact; at += 100) {
      const spot = serveBallSpot(scene, at);
      const next = me.findIndex((point) => point[0] >= at);
      const [t0, , y0] = me[Math.max(0, next - 1)];
      const [t1, , y1] = me[Math.max(1, next)];
      const bodyY = t1 === t0 ? y1 : y0 + (y1 - y0) * Math.min(1, Math.max(0, (at - t0) / (t1 - t0)));
      expect(spot.y, `t=${at}`).toBeLessThanOrEqual(bodyY + 0.002);
    }
    expect(takeoff[2]).toBeCloseTo(SERVE_SPOT.y, 3);
    expect(serveBallSpot(scene, scene.contact - 1).y).toBeCloseTo(SERVE_CONTACT.y, 1);
    expect(serveBallSpot(scene, scene.contact)).toBeNull();
  });

  it("al recibir, el rival saca igual (en espejo): arranca detrás de su fondo, lanza hacia delante y corre detrás del balón", () => {
    const scene = incomingScene(incomingTarget({ x: 0.4, depth: 0.7 }), names);
    const rival = scene.recording.tracks.find((track) => track.id === "rival").points;
    expect(rival[0].slice(1)).toEqual([FAR_START.x, FAR_START.y]);
    expect(FAR_START.y).toBeLessThan(0);
    expect(rival.at(-1).slice(1)).toEqual([FAR_TAKEOFF.x, FAR_TAKEOFF.y]);
    expect(FAR_CONTACT.y).toBeGreaterThan(FAR_TAKEOFF.y);
    for (let at = scene.release + 150; at < scene.contact; at += 100) {
      const spot = serveBallSpot(scene, at);
      const next = rival.findIndex((point) => point[0] >= at);
      const [t0, , y0] = rival[Math.max(0, next - 1)];
      const [t1, , y1] = rival[Math.max(1, next)];
      const bodyY = t1 === t0 ? y1 : y0 + (y1 - y0) * Math.min(1, Math.max(0, (at - t0) / (t1 - t0)));
      expect(spot.y, `t=${at}`).toBeGreaterThanOrEqual(bodyY - 0.002); // por delante de él = hacia la red = y mayor
    }
    // Con mi reacción, el rival sigue sacando igual y yo me muevo desde el toque.
    const reacted = incomingScene(incomingTarget({ x: 0.4, depth: 0.7 }), names, { at: 2500, spot: { x: 0.5, y: 0.8 }, received: false });
    expect(reacted.recording.tracks.some((track) => track.id === "rival")).toBe(true);
    expect(reacted.recording.tracks.some((track) => track.id === "me")).toBe(true);
  });

  it("follow: el jugador va pegado al dedo a la misma velocidad que lo mueves, sin límite, y sin dedo se queda quieto", () => {
    // Un dedo que va rapidísimo (9 m en 120 ms, mucho más que un jugador): a los 4 pasos ya está casi encima.
    let state = { pos: { x: 0.5, y: 0.82 }, vel: { x: 0, y: 0 } };
    const target = { x: 0.95, y: 0.6 };
    for (let ms = 0; ms < 120; ms += 16) state = follow(state, target, 16);
    const missing = Math.hypot((target.x - state.pos.x) * 10, (target.y - state.pos.y) * 19);
    expect(missing).toBeLessThan(0.5);
    // Si el dedo se mueve despacio, va igual que él (con un retraso de unos 35 ms: casi nada).
    let slow = { pos: { x: 0.5, y: 0.8 }, vel: { x: 0, y: 0 } };
    let finger = { x: 0.5, y: 0.8 };
    for (let ms = 0; ms < 1000; ms += 16) {
      finger = { x: finger.x + 0.0016, y: finger.y };
      slow = follow(slow, finger, 16);
    }
    expect(Math.hypot((finger.x - slow.pos.x) * 10, (finger.y - slow.pos.y) * 19)).toBeLessThan(0.45);
    expect(FOLLOW_MS).toBeLessThanOrEqual(50);
    // Sin destino, quieto.
    expect(follow(state, null, 16).pos).toBe(state.pos);
    // Es continuo: un paso no teletransporta a la meta.
    expect(follow({ pos: { x: 0.5, y: 0.8 }, vel: { x: 0, y: 0 } }, { x: 0.9, y: 0.6 }, 16).pos.x).toBeLessThan(0.9);
  });

  it("receiveBox: el rectángulo es más ancho que largo y el del flotante, más pequeño", () => {
    const box = receiveBox("power");
    expect(box.halfX * 10).toBeCloseTo(0.81, 1); // ~1,6 m de ancho
    expect(box.halfY * 19).toBeCloseTo(0.54, 1); // ~1,1 m de largo
    expect(box.halfX * 10).toBeGreaterThan(box.halfY * 19);
    expect(receiveBox("float").halfX).toBeLessThan(box.halfX);
  });

  it("flightOffset: el balón se desvía siguiendo la forma del trazo y llega a su línea", () => {
    const scene = { contact: 1000, arrival: 2000, runId: "me", fx: { curve: 0.6, kind: "power", path: [0, 0.5, 1, 0.5, 0, -0.5, -1, 0] } };
    const at = (f) => flightOffset(scene, 1000 + f * 1000);
    expect(at(0)).toBe(0);
    expect(at(1)).toBe(0);
    expect(at(2 / 7)).toBeGreaterThan(0.05); // a la derecha (positivo) en la primera mitad
    expect(at(6 / 7)).toBeLessThan(-0.07); // y a la izquierda al final, como el trazo
    // El rival mira al revés: su derecha es nuestra izquierda.
    expect(flightOffset({ ...scene, runId: "rival" }, 1000 + (2 / 7) * 1000)).toBeLessThan(-0.07);
    // Sin trazo, un arco sencillo del lado del efecto.
    expect(flightOffset({ ...scene, fx: { curve: 0.8, kind: "power" } }, 1500)).toBeCloseTo(0.04, 2);
  });

  it("flightOffset: con la curva más fuerte el balón se aparta de verdad (más de 2 m), no un desvío tímido", () => {
    const scene = { contact: 0, arrival: 1000, runId: "me", fx: { curve: 1, kind: "power", path: [0, 0.7, 1, 1, 1, 0.7, 0.3, 0] } };
    const peak = Math.max(...Array.from({ length: 50 }, (_, i) => Math.abs(flightOffset(scene, 10 + i * 19))));
    expect(PATH_REACH * 10).toBeGreaterThanOrEqual(2); // metros de ancho de la pista de 10
    expect(peak * 10).toBeGreaterThan(1.9);
    // Y con media curva, la mitad.
    const half = { ...scene, fx: { ...scene.fx, path: scene.fx.path.map((v) => v / 2) } };
    expect(Math.max(...Array.from({ length: 50 }, (_, i) => Math.abs(flightOffset(half, 10 + i * 19))))).toBeCloseTo(peak / 2, 2);
  });

  it("al empezar, el balón está en la mano izquierda: delante y a la izquierda de quien saca (no flotando a la derecha)", () => {
    const mine = serveScene(serveTarget({ x: 0.5, depth: 0.8 }), names);
    const body = mine.recording.tracks.find((track) => track.id === "me").points[0];
    const spot = serveBallSpot(mine, 0);
    expect(spot.x).toBeLessThan(body[1]); // a la izquierda (mira a la red)
    expect(body[1] - spot.x).toBeLessThan(0.03); // y cerca: como mucho 0,3 m
    expect(spot.y).toBeLessThan(body[2]); // delante (hacia la red)
    // El rival mira al revés: su izquierda es nuestra derecha y su delante, nuestro «hacia abajo».
    const theirs = incomingScene(incomingTarget({ x: 0.4, depth: 0.7 }), names);
    const rival = theirs.recording.tracks.find((track) => track.id === "rival").points[0];
    const far = serveBallSpot(theirs, 0);
    expect(far.x).toBeGreaterThan(rival[1]);
    expect(far.y).toBeGreaterThan(rival[2]);
  });

  it("la mano sube con el brazo y el balón va en ella; al soltarlo sale sin saltos de altura", () => {
    const scene = serveScene(serveTarget({ x: 0.5, depth: 0.8 }), names);
    const height = (t) => ballStateAt(scene.recording, t, new Set(["ball"])).heights.get("ball");
    expect(height(500)).toBeCloseTo(12, 0); // en la mano, a la altura de la cintura
    expect(height(scene.release - 5)).toBeGreaterThan(19); // con el brazo arriba
    expect(Math.abs(height(scene.release + 5) - height(scene.release - 5))).toBeLessThan(2); // continuo al soltar
    expect(height(scene.release + 250)).toBeGreaterThan(height(scene.release));
  });
});
