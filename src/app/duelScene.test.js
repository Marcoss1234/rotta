import { describe, expect, it } from "vitest";
import { HOME, incomingScene, incomingTarget, serveScene, serveTarget, tapToField } from "@/app/duelScene.js";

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
});
