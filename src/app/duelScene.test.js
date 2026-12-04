import { describe, expect, it } from "vitest";
import { judgeReception, receiveReach, receiveScale, timingOf, FAR_CONTACT, FAR_START, FAR_TAKEOFF, HOME, PLAYER_RADIUS, RECEIVE_RADIUS, SERVE_CONTACT, SERVE_SPOT, flightSpot, follow, incomingScene, serveBallSpot, serveScene } from "@/app/duelScene.js";
import { lineShot, mirror } from "@/app/serveLine.js";

const names = { me: "Ana Pérez", rival: "Luis Gil" };
const deepLine = [SERVE_CONTACT, { x: 0.3, y: 0.1 }];
const JUST = 0.6;

describe("duelScene", () => {
  it("un saque de muestra: golpea y después cae, y el balón sale de la mano de quien saca", () => {
    const scene = serveScene(names);
    expect(scene.contact).toBeGreaterThan(0);
    expect(scene.arrival).toBeGreaterThan(scene.contact);
    expect(scene.recording.actions.some((item) => item.id === "me" && item.action === "saque")).toBe(true);
    expect(scene.elements.find((element) => element.id === "ball").y).toBeGreaterThan(0.9);
    expect(flightSpot(scene, scene.contact + 100)).toBeNull(); // sin línea no hay vuelo propio
  });

  it("con la línea: dura lo que dice el saque y el balón la sigue hasta caer donde acaba", () => {
    const shot = lineShot(deepLine, JUST, SERVE_CONTACT);
    const scene = serveScene(names, shot);
    expect(scene.arrival - scene.contact).toBe(shot.ms);
    const start = flightSpot(scene, scene.contact);
    expect(start.x).toBeCloseTo(SERVE_CONTACT.x, 3);
    expect(start.y).toBeCloseTo(SERVE_CONTACT.y, 3);
    const end = flightSpot(scene, scene.arrival);
    expect(end.x).toBeCloseTo(0.3, 3);
    expect(end.y).toBeCloseTo(0.1, 3);
    expect(end.h).toBeCloseTo(0, 3);
  });

  it("al recibir, el saque del rival llega en espejo a mi campo", () => {
    const shot = lineShot(deepLine, JUST, SERVE_CONTACT);
    const scene = incomingScene(names, shot);
    expect(flightSpot(scene, scene.contact).y).toBeCloseTo(FAR_CONTACT.y, 3);
    const end = flightSpot(scene, scene.arrival);
    expect(end.x).toBeCloseTo(0.7, 3);
    expect(end.y).toBeCloseTo(0.9, 3);
    expect(mirror(SERVE_CONTACT).x).toBeCloseTo(FAR_CONTACT.x, 6);
    expect(mirror(SERVE_CONTACT).y).toBeCloseTo(FAR_CONTACT.y, 6);
  });

  it("recibir: sin reacción me quedo quieto; si no llego me tiro; si la recibo juego el balón", () => {
    const shot = lineShot(deepLine, JUST, SERVE_CONTACT);
    const land = mirror(shot.land);
    expect(incomingScene(names, shot).recording.tracks.some((track) => track.id === "me")).toBe(false);
    const lunge = incomingScene(names, shot, { at: 1500, from: HOME, spot: { x: 0.5, y: 0.85 }, received: false });
    expect(lunge.recording.tracks.find((track) => track.id === "me").points[0].slice(1)).toEqual([HOME.x, HOME.y]);
    expect(lunge.recording.actions.some((item) => item.id === "me" && item.action === "defensa")).toBe(true);
    const good = incomingScene(names, shot, { at: 1500, from: HOME, spot: land, received: true });
    expect(good.recording.actions.some((item) => item.id === "me" && item.action === "recepcion")).toBe(true);
  });

  it("al sacar, el balón va por delante de quien corre y se golpea delante de donde salta", () => {
    const scene = serveScene(names);
    const me = scene.recording.tracks.find((track) => track.id === "me").points;
    expect(SERVE_CONTACT.y).toBeLessThan(SERVE_SPOT.y);
    for (let at = scene.release + 150; at < scene.contact; at += 100) {
      const spot = serveBallSpot(scene, at);
      const next = me.findIndex((point) => point[0] >= at);
      const [t0, , y0] = me[Math.max(0, next - 1)];
      const [t1, , y1] = me[Math.max(1, next)];
      const bodyY = t1 === t0 ? y1 : y0 + (y1 - y0) * Math.min(1, Math.max(0, (at - t0) / (t1 - t0)));
      expect(spot.y, `t=${at}`).toBeLessThanOrEqual(bodyY + 0.002);
    }
    expect(serveBallSpot(scene, scene.contact)).toBeNull();
  });

  it("el rival saca igual que yo pero en espejo: desde detrás de su fondo", () => {
    const scene = incomingScene(names);
    const rival = scene.recording.tracks.find((track) => track.id === "rival").points;
    expect(rival[0].slice(1)).toEqual([FAR_START.x, FAR_START.y]);
    expect(rival.at(-1).slice(1)).toEqual([FAR_TAKEOFF.x, FAR_TAKEOFF.y]);
  });

  it("follow: el jugador va pegado al dedo al 100 % y sin dedo se queda quieto, siempre en su campo", () => {
    const state = { pos: { x: 0.5, y: 0.82 }, vel: { x: 0, y: 0 } };
    expect(follow(state, { x: 0.95, y: 0.6 }, 16).pos).toEqual({ x: 0.95, y: 0.6 });
    expect(follow(state, null, 16).pos).toBe(state.pos);
    expect(follow(state, { x: 0.5, y: 0.1 }, 16).pos.y).toBeGreaterThanOrEqual(0.5);
  });

  it("recibir: dentro del círculo y con el clic a tiempo; perfecta solo con el clic perfecto", () => {
    const land = { x: 0.5, y: 0.8 };
    const inside = { x: 0.5 + (receiveReach(1) - 0.02) / 10, y: 0.8 }; // justo dentro (con el margen)
    const outside = { x: 0.5 + (receiveReach(1) + 0.02) / 10, y: 0.8 }; // 2 cm más allá del margen: se va
    // El margen: los pies pueden asomar un poco (RECEIVE_TOLERANCE) y aún cuenta.
    expect(judgeReception(land, { x: 0.5 + (RECEIVE_RADIUS - PLAYER_RADIUS + 0.1) / 10, y: 0.8 }, 1, "good")).toBe("received");
    // Con el círculo más pequeño (al límite, en llamas y saque rápido) sigue habiendo sitio: el centro cerca del bote vale.
    expect(judgeReception(land, { x: 0.5 + 0.25 / 10, y: 0.8 }, 0.6 * 0.75, "good")).toBe("received");
    expect(judgeReception(land, land, 1, "perfect")).toBe("perfect");
    expect(judgeReception(land, inside, 1, "good")).toBe("received");
    expect(judgeReception(land, inside, 1, "early")).toBe("ace");
    expect(judgeReception(land, inside, 1, "late")).toBe("ace");
    expect(judgeReception(land, outside, 1, "perfect")).toBe("ace");
    // Al límite y en llamas el círculo encoge: lo que antes estaba dentro ya no.
    expect(judgeReception(land, inside, receiveScale({ edge: true, fire: true }), "good")).toBe("ace");
    expect(receiveScale({})).toBe(1);
    expect(receiveScale({ size: 1.5 })).toBe(1.5); // el círculo que le deja el saque al otro
    expect(judgeReception(land, outside, receiveScale({ size: 1.5 }), "good")).toBe("received");
    expect([timingOf(-50), timingOf(150), timingOf(-400), timingOf(400)]).toEqual(["perfect", "good", "early", "late"]);
  });
});
