import { useEffect, useMemo, useRef, useState } from "react";
import { Wind, X } from "lucide-react";
import { playDuel } from "@/app/api.js";
import { applyRecording, actionsAt, contactTime } from "@/app/boardRecording.js";
import { ballStateAt } from "@/app/components/board/Board3D.jsx";
import Viewer3D, { webglAvailable } from "@/app/components/board/Viewer3D.jsx";
import DuelSummary from "@/app/components/DuelSummary.jsx";
import { unlockSound } from "@/app/components/board/boardSounds.js";
import { normalizeLook } from "@/app/character/looks.js";
import { FAULT_POINTS, RECEIVE_POINTS, SERVES, ZONE_POINTS, flightMs, judge, landing, pointsAt } from "@/app/duels.js";
import { analyzeSwipe } from "@/app/swipe.js";
import { DOLLY_MS, INTRO_MS, cameraFor, worldOf } from "@/app/duelCamera.js";
import { HOME, faceOffScene, flightOffset, incomingScene, incomingTarget, moveToward, serveBallSpot, serveScene, serveTarget, tapToField } from "@/app/duelScene.js";
import { Button, IconButton, Notice, cx } from "@/app/ui/index.js";

// Duelo de saques en 3D (el mismo pabellón y personajes de la pizarra), por turnos: según lo que te toque, recibes los 5
// saques del otro y/o haces los tuyos.
// Sacar: dos toques (dirección: el marcador va de lado a lado; fuerza: la barra sube y baja); tu personaje saca y el
// balón cae donde toque, con el viento de ese saque. Recibir: el otro saca y hay que tocar el suelo donde va a caer
// antes de que llegue; tu personaje corre hasta ahí y, si has acertado, recibe.

// La cámara la dirige duelCamera.js (presentación, detrás de quien saca, siguiendo el balón, final).
const START_CAMERA = { position: [4.9, 1.35, -2.2], target: [0, 1.2, 0] };
const CURTAIN_MS = 300;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Al sacar: tocar para empezar la carrerilla; justo antes del golpe el tiempo se para (con quien saca en lo alto) y se desliza el dedo
// desde el balón hacia la red. Si no se desliza a tiempo, sale un saque normal.
const FREEZE_BEFORE_MS = 170;
const SWIPE_WINDOW_MS = 3600;
const DEFAULT_SHOT = { aim: 0.5, power: 0.62, curve: 0, kind: "power" };
const RECEIVE_FASTER = 0.93; // al recibir, cada saque llega más rápido (igual que flightMs)
const READY_MS = 900;
const PAUSE_MS = 1500;
const SERVE_PAUSE_MS = 1300; // «Saque hecho» antes del siguiente
const BALL_IDS = new Set(["ball"]);
const SLOWMO_MS = 260; // a cada lado del golpe
const SLOWMO_RATE = 0.3;
const WINDUP_RATE = 1.35; // al recibir, la carrerilla y el lanzamiento del rival van algo más rápido (la espera cansa)
const IMPACT_MS = 420; // lo que dura el destello y la sacudida del golpe

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
// Colores de las zonas según lo que valen.
const ZONE_STYLE = { 3: "bg-amber-300/40 text-amber-100", 2: "bg-sky-300/30 text-sky-100", 1: "bg-white/10 text-white/70" };

function WindBadge({ wind }) {
  // De lado: hacia dónde empuja; de largo: si alarga (hacia el fondo) o acorta.
  const side = wind.x > 0.02 ? "→" : wind.x < -0.02 ? "←" : "";
  const depth = wind.d > 0.02 ? "↑" : wind.d < -0.02 ? "↓" : "";
  const strength = Math.hypot(wind.x / 0.08, wind.d / 0.06) / Math.SQRT2;
  const label = strength < 0.25 ? "Sin viento" : strength < 0.6 ? "Viento flojo" : "Viento fuerte";
  return (
    <span className="flex items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1 text-xs font-semibold text-white">
      <Wind aria-hidden="true" className="h-4 w-4" />
      {label} <span aria-hidden="true" className="font-score text-sm">{side}{depth}</span>
    </span>
  );
}

// El campo del rival en pequeño con lo que vale cada zona y dónde apunta tu saque (con el viento ya contado).
function MiniCourt({ x, depth }) {
  return (
    <div aria-hidden="true" className="pointer-events-none relative h-28 w-28 overflow-hidden rounded-xl bg-black/50 ring-1 ring-white/30">
      {ZONE_POINTS.map((row, rowIndex) =>
        row.map((zonePoints, column) => (
          <span
            key={`${rowIndex}-${column}`}
            className={cx("absolute flex items-center justify-center font-score text-lg", ZONE_STYLE[zonePoints])}
            style={{ left: `${column * 33.3}%`, width: "33.4%", top: `${(2 - rowIndex) * 33.3}%`, height: "33.4%", outline: "1px solid rgba(255,255,255,0.15)" }}
          >
            {zonePoints}
          </span>
        )),
      )}
      {x !== null && <span className="absolute inset-y-0 w-0.5 bg-white" style={{ left: `${clamp(x, 0, 1) * 100}%` }} />}
      {depth !== null && <span className="absolute inset-x-0 h-0.5 bg-white" style={{ bottom: `${clamp(depth, 0, 1) * 100}%` }} />}
    </div>
  );
}

const rosterOf = (person, fallbackId) => ({
  id: person.id ?? fallbackId,
  name: person.name,
  number: null,
  position: "Receptor",
  team_id: person.team_id,
  height_cm: person.height_cm ?? null,
  character: normalizeLook(person.character) ?? null,
  picture: null,
});

export default function DuelGame({ duel, me, onDone, onClose }) {
  // Una sola vez: cada comprobación abre un contexto 3D y el navegador solo admite unos pocos (los de más matan el del juego).
  const [canDraw3D] = useState(webglAvailable);
  const receiving = Boolean(duel.todo?.includes("receive"));
  const serving = Boolean(duel.todo?.includes("serve"));
  // mode: "receive" (recibes los saques del otro) o "serve" (sacas tú).
  // phase al sacar: "start" (tocar para empezar), "runup" (la carrerilla), "swipe" (tiempo parado: deslizar), "flying", "landed". Al recibir: "ready", "incoming", "landed". Al final: "sending", "done".
  const [mode, setMode] = useState(receiving ? "receive" : "serve");
  // Antes de jugar: "intro" (tú contra él) y, si sacas primero, "dolly" (la cámara pasa detrás de ti).
  const [phase, setPhase] = useState("intro");
  const [serves, setServes] = useState([]);
  const [receptions, setReceptions] = useState([]);
  const [points, setPoints] = useState(0); // lo que llevas al recibir (recepciones y saques del otro que no entran)
  const [trail, setTrail] = useState([]); // el dedo al deslizar (para dibujar su rastro)
  const [swipeNote, setSwipeNote] = useState("");
  const swipe = useRef(null);
  // Al recibir: dónde está mi jugador (lo lleva el dedo), adónde va y dónde tengo el dedo en la pantalla.
  const ctrl = useRef({ pos: { ...HOME }, target: null });
  const [finger, setFinger] = useState(null);
  const swipeStart = useRef(0);
  const [tap, setTap] = useState(null); // al recibir: dónde y cuándo has tocado (campo del que saca)
  const [verdict, setVerdict] = useState(null); // lo que pasó con el último saque, para enseñarlo
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [t, setT] = useState(0); // el reloj de la jugada, en ms de la grabación
  const clock = useRef({ t: 0, last: 0 });
  const [barNow, setBarNow] = useState(() => performance.now());
  const barStart = useRef(performance.now());
  const stageStart = useRef(performance.now()); // cuándo empezó este momento (para la cámara)
  const [curtain, setCurtain] = useState(true); // negro corto entre planos (al abrir, hasta que el 3D está dibujado)
  const leaving = useRef(false);

  const index = mode === "receive" ? receptions.length : serves.length;
  const wind = duel.winds[Math.min(index, SERVES - 1)];
  const incomingShot = mode === "receive" ? duel.incoming?.[Math.min(index, SERVES - 1)] : null;
  const myFirst = me.name.split(" ")[0];
  const rivalFirst = duel.opponent.name.split(" ")[0];
  const names = useMemo(() => ({ me: me.name, rival: duel.opponent.name }), [me.name, duel.opponent.name]);
  const roster = useMemo(() => ({ me: rosterOf(me, "me"), rival: rosterOf(duel.opponent, "rival") }), [me, duel.opponent]);

  // La jugada que se ve: al sacar, hasta fijar la fuerza, el saque de prueba (solo para ver a quien saca con el balón
  // en la mano); después, el saque de verdad. Al recibir, el del rival, y cuando se toca, con mi carrera.
  const [scene, setScene] = useState(() => faceOffScene(names));
  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  const firstScene = () => (receiving ? incomingScene(incomingTarget(duel.incoming[0]), names, null, { curve: duel.incoming[0].curve, kind: duel.incoming[0].kind }) : serveScene({ x: 0.5, y: 0.25 }, names));

  // El reloj de la jugada (solo mientras hay algo moviéndose); al recibir, cada saque llega más rápido.
  // Al sacar, tras el corte la imagen se queda parada; al recibir, la jugada sigue hasta el final.
  const running = phase === "runup" || phase === "flying" || phase === "incoming" || (phase === "landed" && mode === "receive");
  const rate = mode === "receive" ? 1 / RECEIVE_FASTER ** index : 1;
  useEffect(() => {
    if (!running) return undefined;
    let frame = 0;
    clock.current.last = performance.now();
    const tick = (now) => {
      // Cámara lenta justo en el golpe del saque (un instante antes y después del toque).
      const slow = mode === "serve" && Math.abs(clock.current.t - sceneRef.current.contact) < SLOWMO_MS ? SLOWMO_RATE : 1;
      const windup = mode === "receive" && clock.current.t < sceneRef.current.contact - 300 ? WINDUP_RATE : 1;
      const dt = Math.max(0, now - clock.current.last);
      clock.current.t += dt * rate * slow * windup;
      clock.current.last = now;
      if (mode === "receive") ctrl.current.pos = moveToward(ctrl.current.pos, ctrl.current.target, dt);
      setT(clock.current.t);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running, rate, mode]);

  // Un reloj aparte para la mira, la barra de fuerza y la cámara (siempre en marcha: el duelo es todo movimiento).
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      setBarNow(performance.now());
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  // Seguro: la pantalla en negro entre planos nunca dura más de un par de segundos, pase lo que pase.
  useEffect(() => {
    if (!curtain) return undefined;
    const id = setTimeout(() => setCurtain(false), 2500);
    return () => clearTimeout(id);
  }, [curtain]);

  // Si el móvil pierde el dibujo del 3D (poca memoria, otra app): la primera vez se vuelve a montar solo en calidad baja y el duelo
  // sigue donde estaba; si vuelve a pasar con la calidad ya baja, se avisa (con botón) en vez de dejar la pantalla en blanco.
  const [lost, setLost] = useState(false);
  const [lowQuality, setLowQuality] = useState(() => (navigator.deviceMemory ?? 8) <= 2);
  const [viewerKey, setViewerKey] = useState(0);
  const lowRef = useRef(lowQuality);
  lowRef.current = lowQuality;
  useEffect(() => {
    const onLost = () => {
      if (lowRef.current) {
        setLost(true);
        return;
      }
      setLowQuality(true);
      setViewerKey((key) => key + 1);
    };
    const onBack = () => setLost(false);
    document.addEventListener("webglcontextlost", onLost, true);
    document.addEventListener("webglcontextrestored", onBack, true);
    return () => {
      document.removeEventListener("webglcontextlost", onLost, true);
      document.removeEventListener("webglcontextrestored", onBack, true);
    };
  }, []);

  // Al abrir, el 3D tarda un momento en dibujarse: se espera con la pantalla en negro y la presentación empieza después.
  useEffect(() => {
    const id = setTimeout(() => {
      stageStart.current = performance.now();
      setCurtain(false);
    }, 900);
    return () => clearTimeout(id);
  }, []);

  // Cada cambio de momento reinicia el reloj de la cámara.
  useEffect(() => {
    stageStart.current = performance.now();
  }, [phase, mode]);

  const elapsed = barNow - barStart.current;

  const startClock = () => {
    clock.current = { t: 0, last: performance.now() };
    setT(0);
  };

  // Pasar de «tú contra él» a jugar (solo o al tocar): un corte en negro y el primer plano de lo que toca.
  const endIntro = async () => {
    if (leaving.current) return;
    leaving.current = true;
    setCurtain(true);
    await sleep(CURTAIN_MS);
    barStart.current = performance.now();
    setScene(firstScene());
    clock.current = { t: 0, last: performance.now() };
    setT(0);
    setPhase(receiving ? "ready" : "dolly");
    setCurtain(false);
  };
  useEffect(() => {
    if (phase === "intro" && barNow - stageStart.current >= INTRO_MS) endIntro();
  });
  // La cámara pasa por encima hasta ponerse detrás de quien saca, y empieza la mira.
  useEffect(() => {
    if (phase !== "dolly" || barNow - stageStart.current < DOLLY_MS) return;
    barStart.current = performance.now();
    setPhase("start");
  }, [phase, barNow]);

  // La carrerilla: justo antes del golpe el tiempo se para y empieza la ventana para deslizar.
  useEffect(() => {
    if (phase !== "runup" || t < scene.contact - FREEZE_BEFORE_MS) return;
    clock.current.t = scene.contact - FREEZE_BEFORE_MS;
    setT(clock.current.t);
    swipeStart.current = performance.now();
    setSwipeNote("");
    setTrail([]);
    setPhase("swipe");
  }, [phase, t, scene.contact]);

  // Si no se desliza a tiempo, sale un saque normal.
  useEffect(() => {
    if (phase === "swipe" && !swipe.current && barNow - swipeStart.current > SWIPE_WINDOW_MS) commitServe(DEFAULT_SHOT);
  });

  // Recibir: tras unos instantes de preparación sale el saque del otro.
  useEffect(() => {
    if (phase !== "ready" || elapsed < READY_MS) return;
    startClock();
    setPhase("incoming");
  }, [phase, elapsed]);

  // Recibir: poco antes de que llegue el balón se mira dónde está mi jugador: si está donde cae, lo juega; si no, se tira y no llega.
  useEffect(() => {
    if (phase !== "incoming" || !incomingShot || tap || t < scene.arrival - contactTime("recepcion")) return;
    const field = tapToField(ctrl.current.pos);
    const reached = { x: field.x, depth: field.depth, time: Math.round(0.85 * flightMs(index, incomingShot.kind)) };
    const received = judge(incomingShot, reached, index) === "received";
    const landingSpot = incomingTarget(incomingShot);
    setTap(reached);
    setScene(incomingScene(landingSpot, names, { at: t, spot: ctrl.current.pos, received }, { curve: incomingShot.curve, kind: incomingShot.kind }));
    // Si lo recibe, acaba de ponerse justo bajo el balón.
    ctrl.current.target = received ? landingSpot : ctrl.current.pos;
    setFinger(null);
  }, [phase, incomingShot, tap, t, scene.arrival, index, names]);

  // Recibir: el balón llega. Se mira si lo has recibido y se apunta.
  useEffect(() => {
    if (phase !== "incoming" || !incomingShot || t < scene.arrival) return;
    const outcome = judge(incomingShot, tap, index);
    const earned = outcome === "received" ? RECEIVE_POINTS : outcome === "fault" ? FAULT_POINTS : 0;
    setPoints((total) => total + earned);
    setVerdict({ outcome, earned, shot: incomingShot });
    setReceptions((done) => [...done, tap ? { x: tap.x, depth: tap.depth, time: tap.time } : null]);
    setPhase("landed");
  }, [phase, incomingShot, t, scene.arrival, index, tap]);

  useEffect(() => {
    // Sacar: el saque se corta justo antes de pasar la red y se queda parado ahí; lo que pase lo decide quien lo recibe.
    if (phase !== "flying" || !verdict || t < scene.cut) return;
    clock.current.t = scene.cut;
    setT(scene.cut);
    setServes((done) => [...done, verdict.serve]);
    setPhase("landed");
  }, [phase, verdict, t, scene.cut]);

  // Tras cada saque, una pausa y el siguiente; al acabar los cinco, del recibir se pasa a sacar o se envía todo.
  useEffect(() => {
    if (phase !== "landed") return undefined;
    let alive = true;
    const timer = setTimeout(async () => {
      // Corte en negro y el siguiente plano.
      setCurtain(true);
      await sleep(CURTAIN_MS);
      if (!alive) return;
      setTap(null);
      setVerdict(null);
      const next = (nextMode, nextIndex) => {
        barStart.current = performance.now();
        setTrail([]);
        ctrl.current = { pos: { ...HOME }, target: null };
        setFinger(null);
        clock.current = { t: 0, last: performance.now() };
        setT(0);
        if (nextMode === "receive") {
          setScene(incomingScene(incomingTarget(duel.incoming[nextIndex]), names, null, { curve: duel.incoming[nextIndex].curve, kind: duel.incoming[nextIndex].kind }));
          setPhase("ready");
        } else {
          setScene(serveScene({ x: 0.5, y: 0.25 }, names));
          setPhase("start");
        }
        setCurtain(false);
      };
      if (mode === "receive" && receptions.length < SERVES) return next("receive", receptions.length);
      if (mode === "receive" && serving) {
        setMode("serve");
        return next("serve", 0);
      }
      if (mode === "serve" && serves.length < SERVES) return next("serve", serves.length);
      // Se acabó el turno: otra vez cara a cara, con la cámara dando vueltas, mientras se guarda.
      setScene(faceOffScene(names));
      setCurtain(false);
      setPhase("sending");
      try {
        const play = {};
        if (serving) play.serves = serves.map(({ aim, power, curve, kind }) => ({ aim, power, curve, kind }));
        if (receiving) play.receptions = receptions;
        setResult(await playDuel(duel.id, play));
      } catch (requestError) {
        setError(requestError.message);
      }
      setPhase("done");
    }, mode === "serve" ? SERVE_PAUSE_MS : PAUSE_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [phase, mode, serving, receiving, serves, receptions, duel.id, duel.incoming, names]);

  // Sacar: un toque empieza la carrerilla; en el instante del golpe se desliza el dedo desde el balón hacia la red.
  const onPointer = () => {
    unlockSound();
    if (phase !== "start") return;
    setScene(serveScene(serveTarget(servedAt(DEFAULT_SHOT)), names));
    startClock();
    setPhase("runup");
  };
  // Un saque a partir de lo que ha dicho el dedo: dónde cae (con el viento, el efecto y el temblor del flotante) y cuántos puntos.
  const servedAt = (raw) => {
    const spot = landing(raw.aim, raw.power, wind, raw.curve, raw.kind);
    return { ...raw, ...spot, points: pointsAt(spot.x, spot.depth, raw.kind) };
  };
  const commitServe = (raw) => {
    if (phase !== "swipe") return;
    swipe.current = null;
    const shot = servedAt(raw);
    setScene(serveScene(serveTarget(shot), names, { curve: shot.curve, kind: shot.kind }));
    setVerdict({ outcome: shot.points ? "serve" : "fault", earned: shot.points, shot, serve: shot });
    setTrail([]);
    setPhase("flying");
  };
  const swipeDown = (event) => {
    if (phase !== "swipe" || swipe.current) return;
    unlockSound();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    swipe.current = { id: event.pointerId, points: [{ x: event.clientX, y: event.clientY, t: performance.now() }] };
    setSwipeNote("");
    setTrail([{ x: event.clientX, y: event.clientY }]);
  };
  const swipeMove = (event) => {
    const current = swipe.current;
    if (!current || current.id !== event.pointerId) return;
    current.points.push({ x: event.clientX, y: event.clientY, t: performance.now() });
    setTrail(current.points.map(({ x, y }) => ({ x, y })));
  };
  const swipeUp = (event) => {
    const current = swipe.current;
    if (!current || current.id !== event.pointerId) return;
    current.points.push({ x: event.clientX, y: event.clientY, t: performance.now() });
    const raw = analyzeSwipe(current.points);
    if (!raw) {
      // No se ha entendido: otra vez (el tiempo sigue parado).
      swipe.current = null;
      setTrail([]);
      setSwipeNote("Desliza más largo y hacia la red");
      return;
    }
    commitServe(raw);
  };
  // Recibir: se pone el dedo en el suelo y mi jugador va hacia él (con una velocidad máxima); se puede arrastrar por toda la pista.
  const onFloorPointer = (spot, kind, event) => {
    unlockSound();
    if (phase !== "incoming" || tap) return;
    if (kind === "up") {
      setFinger(null);
      return;
    }
    if (!spot) return;
    ctrl.current.target = tapToField(spot).board;
    setFinger({ x: event.clientX, y: event.clientY });
  };
  const onKey = (event) => {
    if (event.key !== " " && event.key !== "Enter") return;
    // Sin dedo (teclado): empezar la carrerilla y sacar un saque normal.
    if (phase === "start") {
      event.preventDefault();
      onPointer();
    } else if (phase === "swipe") {
      event.preventDefault();
      commitServe(DEFAULT_SHOT);
    }
  };

  // Lo que ve el motor 3D en este instante de la jugada.
  const frameT = running || phase === "swipe" || (phase === "landed" && mode === "serve") ? t : 0;
  const shown = useMemo(() => {
    let frame = scene.recording ? applyRecording(scene.elements, scene.recording, frameT, null) : scene.elements;
    // Al recibir, mi jugador no sigue una grabación: va donde lo lleva el dedo.
    if (mode === "receive") frame = frame.map((element) => (element.id === "me" ? { ...element, x: ctrl.current.pos.x, y: ctrl.current.pos.y } : element));
    // Al sacar con carrerilla el balón va en la mano de quien corre, no quieto en un punto.
    const spot = scene.release !== undefined ? serveBallSpot(scene, frameT) : null;
    if (spot) return frame.map((element) => (element.type === "ball" ? { ...element, x: spot.x, y: spot.y } : element));
    // En el aire, el efecto curva el balón y el flotante tiembla.
    const bend = scene.release !== undefined ? flightOffset(scene, frameT) : 0;
    return bend ? frame.map((element) => (element.type === "ball" ? { ...element, x: element.x + bend } : element)) : frame;
  }, [scene, frameT, mode]);
  const ballState = useMemo(() => (frameT > 0 ? ballStateAt(scene.recording, frameT, BALL_IDS) : ballStateAt(scene.recording, 0, BALL_IDS)), [scene, frameT]);
  const actions = useMemo(() => actionsAt(scene.recording, frameT), [scene, frameT]);

  // El golpe del saque: destello, sacudida y líneas de velocidad hasta que el balón se corta en la red.
  const sinceHit = mode === "serve" && (phase === "flying" || phase === "landed") ? frameT - scene.contact : -1;
  const impact = sinceHit >= 0 && sinceHit < IMPACT_MS ? 1 - sinceHit / IMPACT_MS : 0;
  const speedLines = sinceHit >= 0 ? clamp(1 - sinceHit / 1400, 0, 1) : 0;
  const shake = impact > 0 ? { transform: `translate(${(Math.sin(sinceHit * 0.9) * 9 * impact).toFixed(1)}px, ${(Math.cos(sinceHit * 1.3) * 7 * impact).toFixed(1)}px)` } : undefined;
  const ballElement = shown.find((element) => element.type === "ball");
  const ballWorld = ballElement ? worldOf(ballElement, ballState.heights.get("ball") ?? 0) : null;
  const camera = cameraFor({ phase, mode, st: barNow - stageStart.current, t: frameT, contact: scene.contact, ball: ballWorld, wall: barNow });

  const banner = (() => {
    if (phase !== "landed" || !verdict) return null;
    if (mode === "serve") return { text: "¡Saque hecho!", good: true, note: `Ahora lo recibe ${rivalFirst}` };
    if (verdict.outcome === "received") return { text: `¡Recibida! +${RECEIVE_POINTS}`, good: true };
    if (verdict.outcome === "fault") return { text: `${verdict.shot.depth < 0 ? "Red" : "Fuera"}: +${FAULT_POINTS}`, good: true };
    return { text: tap ? "No llegas" : "Sin tocar", good: false };
  })();

  const counting = Math.min(index + (phase === "landed" ? 0 : 1), SERVES);
  const waiting = phase === "sending" || phase === "done";

  if (!canDraw3D) {
    return (
      <div className="force-dark fixed inset-0 z-[70] flex flex-col items-center justify-center gap-4 bg-canvas p-6 text-ink" role="dialog" aria-modal="true">
        <Notice tone="error">Este móvil no puede dibujar el 3D, así que no se puede jugar el duelo.</Notice>
        <Button onClick={onClose}>Volver a los duelos</Button>
      </div>
    );
  }

  const playing = phase !== "intro";

  return (
    <div className="force-dark fixed inset-0 z-[70] touch-none bg-canvas text-ink" role="dialog" aria-modal="true" aria-label={`Duelo de saques contra ${duel.opponent.name}`}>
      {/* El 3D ocupa toda la pantalla; lo demás va por encima. */}
      <div className="absolute inset-0" style={shake}>
        <Viewer3D
          key={viewerKey}
          forceLow={lowQuality}
          elements={shown}
          rosterById={roster}
          heights={ballState.heights}
          flashes={ballState.flashes}
          actions={actions}
          beach={false}
          teamId={me.team_id}
          showcase={START_CAMERA}
          cameraShot={camera}
          ballScale={mode === "receive" ? 2.3 : 1.4}
          onFloorPointer={mode === "receive" ? onFloorPointer : null}
        />
      </div>
      {phase === "start" && (
        <button type="button" onPointerDown={onPointer} onKeyDown={onKey} aria-label="Empezar el saque" className="absolute inset-0 z-[5] cursor-pointer touch-manipulation select-none focus-visible:outline-none" />
      )}
      {/* Tiempo parado en el golpe: se desliza el dedo desde el balón hacia la red. */}
      {phase === "swipe" && (
        <>
          <div
            role="button"
            tabIndex={0}
            aria-label="Deslizar el dedo hacia la red para sacar (o Intro para un saque normal)"
            onPointerDown={swipeDown}
            onPointerMove={swipeMove}
            onPointerUp={swipeUp}
            onPointerCancel={swipeUp}
            onKeyDown={onKey}
            className="absolute inset-0 z-[5] touch-none select-none focus-visible:outline-none"
          />
          {trail.length > 1 && (
            <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-[6] h-full w-full">
              <polyline points={trail.map(({ x, y }) => `${x},${y}`).join(" ")} fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" />
              <polyline points={trail.map(({ x, y }) => `${x},${y}`).join(" ")} fill="none" stroke="white" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
        </>
      )}

      {/* Tú contra él: los dos cara a cara junto a la red y el VS en medio. */}
      {phase === "intro" && (
        <button type="button" onClick={endIntro} aria-label="Saltar la presentación" className="absolute inset-0 z-[6] flex cursor-pointer flex-col justify-between bg-gradient-to-b from-black/55 via-transparent to-black/70 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))] text-left">
          <span className="font-title text-sm font-semibold tracking-wide text-white/80">Duelo de saques</span>
          <span className="pointer-events-none flex flex-col items-center">
            <span className="duel-vs font-score text-7xl leading-none text-white drop-shadow-[0_4px_18px_rgba(0,0,0,0.8)]">VS</span>
          </span>
          <span className="flex items-end justify-between gap-3">
            <span className="duel-name-left min-w-0">
              <span className="block text-xs font-semibold text-white/70">Tú</span>
              <span className="block truncate font-title text-2xl leading-tight text-white">{myFirst}</span>
            </span>
            <span className="duel-name-right min-w-0 text-right">
              <span className="block text-xs font-semibold text-white/70">Contra</span>
              <span className="block truncate font-title text-2xl leading-tight text-white">{rivalFirst}</span>
            </span>
          </span>
        </button>
      )}

      {playing && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center gap-3 bg-gradient-to-b from-black/60 to-transparent px-4 pb-6 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <div className="min-w-0 flex-1">
            <p className="truncate font-title text-lg leading-tight">Contra {duel.opponent.name}</p>
            {!waiting && phase !== "dolly" && (
              <p className="text-xs font-semibold text-white/70">
                {mode === "receive" ? "Recibes" : "Sacas"} <span className="font-score text-sm text-white">{counting}</span> de {SERVES}
                {mode === "receive" && (
                  <>
                    {" "}· <span className="font-score text-sm text-white">{points}</span> puntos
                  </>
                )}
              </p>
            )}
          </div>
          {mode === "serve" && !waiting && phase !== "dolly" && <WindBadge wind={wind} />}
          <IconButton className="pointer-events-auto" icon={X} label="Salir del duelo" onClick={onClose} disabled={phase === "sending"} />
        </div>
      )}
      {!playing && <IconButton className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[7]" icon={X} label="Salir del duelo" onClick={onClose} />}

      {(phase === "start" || phase === "runup" || phase === "swipe") && (
        <div className="pointer-events-none absolute bottom-24 left-3 z-10">
          <MiniCourt x={null} depth={null} />
        </div>
      )}
      {phase === "swipe" && (
        <p className="pointer-events-none absolute inset-x-0 top-24 z-10 animate-pulse text-center" role="status">
          <span className="inline-block rounded-full bg-black/65 px-5 py-2 font-title text-xl text-white">¡Desliza desde el balón!</span>
          {swipeNote && <span className="mt-2 block text-sm font-semibold text-amber-200 drop-shadow">{swipeNote}</span>}
        </p>
      )}

      {banner && (
        <p className="pointer-events-none absolute inset-x-0 top-24 z-10 text-center" role="status">
          <span className={cx("inline-block rounded-full px-5 py-2 font-score text-3xl shadow-card", banner.good ? "bg-club text-on-club" : "bg-black/70 text-white")}>{banner.text}</span>
          {banner.note && <span className="mt-2 block text-sm font-semibold text-white drop-shadow">{banner.note}</span>}
        </p>
      )}
      {phase === "ready" && (
        <p className="pointer-events-none absolute inset-x-0 top-24 z-10 text-center" role="status">
          <span className="inline-block rounded-full bg-black/60 px-4 py-1.5 font-title text-lg text-white">¡Prepárate!</span>
        </p>
      )}

      {playing && (
        <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/75 via-black/40 to-transparent px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-10 text-center">
          {phase === "start" && <p className="font-title text-base">Toca para <strong>empezar el saque</strong></p>}
          {phase === "swipe" && (
            <div className="space-y-1.5">
              <p className="text-sm font-semibold text-white">Rápido = más fuerte · con curva = efecto · lento y recto = flotante</p>
              <div className="mx-auto h-1.5 w-40 overflow-hidden rounded-full bg-white/25">
                <span className="block h-full rounded-full bg-white" style={{ width: `${clamp(1 - (barNow - swipeStart.current) / SWIPE_WINDOW_MS, 0, 1) * 100}%` }} />
              </div>
            </div>
          )}
          {(phase === "ready" || phase === "incoming") && <p className="font-title text-base">Pon el dedo y <strong>arrástralo</strong>: tu jugador te sigue. Colócalo <strong>donde caerá</strong> el balón</p>}
          {phase === "sending" && <p role="status" className="text-sm text-white/70">Guardando tu turno…</p>}
          {phase === "done" && (
            <div className="space-y-3">
              {error ? (
                <Notice tone="error">{error}</Notice>
              ) : result?.status === "finished" ? (
                <DuelSummary duel={result} />
              ) : (
                <p className="font-title text-lg">Turno hecho. Ahora le toca a {duel.opponent.name}: te avisamos cuando juegue.</p>
              )}
              <Button block onClick={() => (result ? onDone(result) : onClose())}>Volver a los duelos</Button>
            </div>
          )}
        </div>
      )}

      {/* Donde tienes el dedo al llevar a tu jugador. */}
      {finger && phase === "incoming" && (
        <span aria-hidden="true" className="pointer-events-none absolute z-[9] h-14 w-14 rounded-full border-4 border-white/80 bg-white/15 shadow-[0_0_0_3px_rgba(0,0,0,0.25)]" style={{ left: finger.x, top: finger.y, transform: "translate(-50%, -50%)" }} />
      )}

      {/* Efectos del golpe: destello blanco y líneas de velocidad desde el centro. */}
      {impact > 0 && <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[8]" style={{ background: "radial-gradient(circle at 50% 55%, rgba(255,255,255,0.95), rgba(255,255,255,0.35) 45%, rgba(255,255,255,0) 75%)", opacity: impact * 0.7 }} />}
      {speedLines > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[8]"
          style={{
            opacity: speedLines * 0.55,
            background: "repeating-conic-gradient(from 0deg at 50% 50%, rgba(255,255,255,0) 0deg 5deg, rgba(255,255,255,0.5) 5deg 6deg)",
            WebkitMaskImage: "radial-gradient(circle at 50% 50%, transparent 28%, black 78%)",
            maskImage: "radial-gradient(circle at 50% 50%, transparent 28%, black 78%)",
          }}
        />
      )}

      {lost && (
        <div role="alert" className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-black/85 p-6 text-center">
          <p className="font-title text-lg text-white">Se ha cortado el dibujo del 3D</p>
          <p className="text-sm text-white/70">Suele pasar si el móvil va justo de memoria. Espera un momento o vuelve a abrir el duelo.</p>
          <Button onClick={() => window.location.reload()}>Volver a abrir</Button>
        </div>
      )}

      {/* El corte en negro entre planos. */}
      <div aria-hidden="true" className={cx("pointer-events-none absolute inset-0 z-20 bg-black transition-opacity duration-300", curtain ? "opacity-100" : "opacity-0")} />
    </div>
  );
}
