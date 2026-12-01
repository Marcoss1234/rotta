import { describe, expect, it } from "vitest";
import { RECEIVE_SPEED, moveToward, FAR_CONTACT, FAR_START, FAR_TAKEOFF, HOME, SERVE_CONTACT, SERVE_SPOT, incomingScene, serveBallSpot, incomingTarget, serveScene, serveTarget, tapToField } from "@/app/duelScene.js";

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

  it("moveToward: avanza a una velocidad máxima y no se pasa del destino", () => {
    const start = { x: 0.5, y: 0.82 };
    const far = { x: 0.9, y: 0.55 };
    // En un segundo avanza lo que corre y no más (la pista mide 10 x 19 m).
    const after = moveToward(start, far, 1000);
    const meters = Math.hypot((after.x - start.x) * 10, (after.y - start.y) * 19);
    expect(meters).toBeCloseTo(RECEIVE_SPEED, 1);
    expect(moveToward(start, far, 60000)).toEqual(far);
    expect(moveToward(start, null, 500)).toBe(start);
    expect(moveToward(start, start, 500)).toEqual(start);
  });
});
