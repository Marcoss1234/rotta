import { describe, expect, it } from "vitest";
import { ballStateAt } from "@/app/components/board/Board3D.jsx";
import { FAR_CONTACT, SERVE_CONTACT, incomingScene, incomingTarget, serveScene, serveTarget } from "@/app/duelScene.js";
import { flightBall, flightNetTime, flownShot, simShot } from "@/app/serveFlight.js";
import { simulateServe } from "@/app/serveSim.js";
import { challengeSim, loadSimChoice } from "@/app/serveConfig.js";

const names = { me: "Ana", rival: "Luis" };
const SIM = { on: true, arcade: 1.4, pull: 0.6, depth: "length", timeScale: 1.35 };
const calm = { x: 0, d: 0, sd: 5 };
const raw = (over = {}) => ({ aim: 0.5, power: 0.4, curve: 0.3, kind: "power", params: { depthByLength: 0.7, depthBySpeed: 0.4, flatness: 0.5, topspin: 0.3 }, ...over });

describe("del gesto al saque con física nueva", () => {
  it("la profundidad sale del largo del trazo o de la velocidad, según el ajuste del duelo", () => {
    expect(simShot(raw(), { ...SIM, depth: "length" }).power).toBe(0.7);
    expect(simShot(raw(), { ...SIM, depth: "speed" }).power).toBe(0.4);
    expect(simShot(raw({ kind: "float" }), SIM).top).toBeUndefined(); // un flotante no lleva efecto de arriba
    expect(simShot(raw(), SIM)).toMatchObject({ vel: 0.5, top: 0.3 });
  });

  it("el saque trae su vuelo y dónde cae; es el mismo cálculo que el del servidor", () => {
    const shot = flownShot(raw(), calm, SIM);
    expect(shot.flight).toEqual(simulateServe(simShot(raw(), SIM), calm, 5, SIM));
    expect([shot.x, shot.depth]).toEqual([shot.flight.land.x, shot.flight.land.depth]);
  });
});

describe("el vuelo en la jugada", () => {
  const shot = flownShot(raw(), calm, SIM);
  const scene = serveScene(serveTarget(shot), names, { flight: shot.flight, kind: "power" });

  it("el vuelo de la jugada dura lo que el vuelo guardado y no depende de nada más", () => {
    expect(scene.arrival - scene.contact).toBe(shot.flight.ms);
    expect(scene.cut).toBeLessThan(scene.arrival);
    expect(scene.cut).toBeGreaterThan(scene.contact);
  });

  it("el balón arranca en el punto de golpeo y acaba donde dice el vuelo", () => {
    const start = flightBall(scene, scene.contact);
    expect(start.x).toBeCloseTo(SERVE_CONTACT.x, 2);
    expect(start.y).toBeCloseTo(SERVE_CONTACT.y, 2);
    const end = flightBall(scene, scene.arrival);
    const target = serveTarget(shot);
    expect(end.x).toBeCloseTo(target.x, 1);
    expect(end.y).toBeCloseTo(target.y, 1);
    expect(flightBall(scene, scene.contact - 10)).toBeNull();
    expect(flightBall(scene, scene.arrival + 10)).toBeNull();
  });

  it("la altura que se le da al motor casa con la del golpe y baja hasta el suelo", () => {
    const base = ballStateAt(scene.recording, scene.contact, new Set(["ball"])).heights.get("ball");
    expect(flightBall(scene, scene.contact).h).toBeCloseTo(base, 0);
    expect(flightBall(scene, scene.arrival).h).toBeLessThan(0);
  });

  it("se corta justo antes de la red", () => {
    expect(scene.cut).toBe(Math.round(scene.contact + flightNetTime(shot.flight) - 40));
  });

  it("sin vuelo, la jugada es la de siempre (sin `flight` ni cambios de tiempo)", () => {
    const old = serveScene({ x: 0.5, y: 0.2 }, names, { kind: "power" });
    expect(old.flight).toBeNull();
    expect(flightBall(old, old.contact + 100)).toBeNull();
  });

  it("la recepción del saque guardado: el rival sale por su lado y el vuelo es el mismo que vio quien sacó", () => {
    const incoming = incomingScene(incomingTarget({ x: shot.x, depth: shot.depth }), names, null, { flight: shot.flight, kind: "power" });
    expect(incoming.arrival - incoming.contact).toBe(shot.flight.ms);
    const start = flightBall(incoming, incoming.contact);
    expect(start.x).toBeCloseTo(FAR_CONTACT.x, 2);
    expect(start.y).toBeCloseTo(FAR_CONTACT.y, 2);
    // Reproducirlo dos veces da lo mismo (no hay azar ni reloj de por medio).
    const again = incomingScene(incomingTarget({ x: shot.x, depth: shot.depth }), names, null, { flight: shot.flight, kind: "power" });
    [0.2, 0.5, 0.9].forEach((f) => {
      const t = incoming.contact + f * shot.flight.ms;
      expect(flightBall(again, t)).toEqual(flightBall(incoming, t));
    });
    const landing = flightBall(incoming, incoming.arrival);
    const where = incomingTarget({ x: shot.x, depth: shot.depth });
    expect(landing.x).toBeCloseTo(where.x, 1);
    expect(landing.y).toBeCloseTo(where.y, 1);
  });
});

describe("pruebas desde el móvil", () => {
  it("sin elegir nada no se manda nada (manda el servidor) y lo elegido se manda tal cual", () => {
    localStorage.clear();
    expect(challengeSim(loadSimChoice(""))).toBeUndefined();
    expect(challengeSim({ on: true, pull: 0.3, arcade: 2, depth: "speed" })).toEqual({ on: true, pull: 0.3, arcade: 2, depth: "speed" });
  });

  it("la dirección con ?sim=on... se guarda para las siguientes veces", () => {
    localStorage.clear();
    const choice = loadSimChoice("?sim=on&simPull=1&simDepth=speed&simArcade=2");
    expect(choice).toEqual({ on: true, pull: 1, depth: "speed", arcade: 2 });
    expect(loadSimChoice("")).toEqual(choice);
  });
});
