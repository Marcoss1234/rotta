import { describe, expect, it } from "vitest";
import { RECEIVE_ACCEL, RECEIVE_SPEED, steer, FAR_CONTACT, FAR_START, FAR_TAKEOFF, HOME, SERVE_CONTACT, SERVE_SPOT, incomingScene, serveBallSpot, incomingTarget, serveScene, serveTarget, tapToField } from "@/app/duelScene.js";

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

  it("steer: arranca acelerando, no pasa de la velocidad máxima, frena y llega parado sin pasarse", () => {
    const start = { pos: { x: 0.5, y: 0.82 }, vel: { x: 0, y: 0 } };
    const far = { x: 0.9, y: 0.55 };
    const speedOf = (state) => Math.hypot(state.vel.x, state.vel.y);
    // No sale de golpe a toda velocidad: en 50 ms va a menos de la mitad de la máxima.
    const early = steer(start, far, 50);
    expect(speedOf(early)).toBeLessThan(RECEIVE_SPEED / 2);
    expect(speedOf(early)).toBeCloseTo(RECEIVE_ACCEL * 0.05, 0);
    // Corriendo no pasa de la máxima.
    let state = start;
    let fastest = 0;
    for (let ms = 0; ms < 1500; ms += 16) {
      state = steer(state, far, 16);
      fastest = Math.max(fastest, speedOf(state));
    }
    expect(fastest).toBeLessThanOrEqual(RECEIVE_SPEED + 0.05);
    expect(fastest).toBeGreaterThan(RECEIVE_SPEED - 0.5);
    // Llega parado exactamente al destino y no se pasa nunca de él (a lo largo del camino, la posición no supera el destino).
    const way = { x: (far.x - start.pos.x) * 10, y: (far.y - start.pos.y) * 19 };
    const length = Math.hypot(way.x, way.y);
    let pastTarget = -Infinity;
    for (let ms = 0; ms < 4000; ms += 16) {
      state = steer(state, far, 16);
      const along = (((state.pos.x - far.x) * 10) * way.x + ((state.pos.y - far.y) * 19) * way.y) / length;
      pastTarget = Math.max(pastTarget, along);
    }
    expect(state.pos).toEqual(far);
    expect(state.vel).toEqual({ x: 0, y: 0 });
    expect(pastTarget).toBeLessThanOrEqual(0.02); // como mucho 2 cm: no se nota
    // Sin destino, frena (a trozos: un paso largo se recorta para que no dé saltos).
    let coasting = { pos: start.pos, vel: { x: 5, y: 0 } };
    for (let ms = 0; ms < 600; ms += 16) coasting = steer(coasting, null, 16);
    expect(speedOf(coasting)).toBeLessThan(0.1);
    expect(steer(start, far, 99999).pos.x).toBeLessThan(0.9 + 1e-9);
  });

  it("steer: cambiar de destino sobre la marcha gira sin teletransportarse (la posición es continua)", () => {
    let state = { pos: { x: 0.5, y: 0.82 }, vel: { x: 0, y: 0 } };
    for (let ms = 0; ms < 400; ms += 16) state = steer(state, { x: 0.9, y: 0.6 }, 16);
    const before = state.pos;
    const after = steer(state, { x: 0.1, y: 0.95 }, 16).pos;
    expect(Math.hypot((after.x - before.x) * 10, (after.y - before.y) * 19)).toBeLessThan(0.12);
  });
});
