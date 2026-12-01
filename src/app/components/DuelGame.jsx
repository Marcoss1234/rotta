import { useEffect, useMemo, useRef, useState } from "react";
import { Wind, X } from "lucide-react";
import { playDuel } from "@/app/api.js";
import { applyRecording, actionsAt, contactTime } from "@/app/boardRecording.js";
import { ballStateAt } from "@/app/components/board/Board3D.jsx";
import Viewer3D, { webglAvailable } from "@/app/components/board/Viewer3D.jsx";
import DuelSummary from "@/app/components/DuelSummary.jsx";
import { unlockSound } from "@/app/components/board/boardSounds.js";
import { gesturePlan, jumpAt } from "@/app/character/gestureTimes.js";
import { normalizeLook } from "@/app/character/looks.js";
import { FAULT_POINTS, RECEIVE_POINTS, SERVES, flightMs, judge, landing, pointsAt } from "@/app/duels.js";
import { analyzeSwipe, fingerSpeed, previewSwipe } from "@/app/swipe.js";
import { flightBall, flownShot } from "@/app/serveFlight.js";
import { DOLLY_MS, INTRO_MS, ballWorldOf, cameraFor, worldOf } from "@/app/duelCamera.js";
import { HOME, faceOffScene, flightOffset, incomingScene, follow, incomingTarget, receiveBox, serveBallSpot, serveScene, serveTarget, tapToField } from "@/app/duelScene.js";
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
const SWIPE_WINDOW_MS = 7200; // el doble: tiempo de sobra para dibujar el saque
// Color del rastro del dedo según lo rápido que va: lento (flotante) azul, normal blanco, fuerte ámbar, muy fuerte rojo.
const trailColor = (level) => (level < 0.25 ? "#7dd3fc" : level < 0.65 ? "#ffffff" : level < 0.9 ? "#fcd34d" : "#fb7185");
// Lo que se enseña de lo que saldría mientras se desliza.
function liveLabel(live) {
  if (!live) return null;
  const kind = live.kind === "float" ? "Flotante" : live.level > 0.9 ? "¡Muy fuerte!" : live.level > 0.6 ? "Fuerte" : "Normal";
  const effect = Math.abs(live.curve) >= 0.3 ? (live.curve > 0 ? "  ·  efecto a la derecha ↷" : "  ·  efecto a la izquierda ↶") : "";
  return `${kind}${effect}`;
}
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

// Lo que hace falta del saque del rival para animarlo: el efecto, el trazo y, si lo trae, su vuelo guardado (física nueva).
const fxOf = (shot) => ({ curve: shot.curve, kind: shot.kind, path: shot.path, ...(shot.sim ? { flight: shot.sim } : {}) });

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
  const ctrl = useRef({ pos: { ...HOME }, vel: { x: 0, y: 0 }, target: null, received: false });
  const swipeStart = useRef(0);
  const [live, setLive] = useState(null); // lo que saldría con lo que lleva el dedo (mientras desliza)
  const project = useRef(null); // del visor: de metros a píxeles de la pantalla (para dibujar el aro sobre el balón)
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
  // Los ajustes de la física del saque con los que se creó el duelo (null = el vuelo de siempre).
  const sim = duel.sim ?? null;
  const myFirst = me.name.split(" ")[0];
  const rivalFirst = duel.opponent.name.split(" ")[0];
  const names = useMemo(() => ({ me: me.name, rival: duel.opponent.name }), [me.name, duel.opponent.name]);
  const roster = useMemo(() => ({ me: rosterOf(me, "me"), rival: rosterOf(duel.opponent, "rival") }), [me, duel.opponent]);

  // La jugada que se ve: al sacar, hasta fijar la fuerza, el saque de prueba (solo para ver a quien saca con el balón
  // en la mano); después, el saque de verdad. Al recibir, el del rival, y cuando se toca, con mi carrera.
  const [scene, setScene] = useState(() => faceOffScene(names));
  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  const firstScene = () => (receiving ? incomingScene(incomingTarget(duel.incoming[0]), names, null, fxOf(duel.incoming[0])) : serveScene({ x: 0.5, y: 0.25 }, names));

  // El reloj de la jugada (solo mientras hay algo moviéndose); al recibir, cada saque llega más rápido.
  // Al sacar, tras el corte la imagen se queda parada; al recibir, la jugada sigue hasta el final.
  const running = phase === "runup" || phase === "flying" || phase === "incoming" || (phase === "landed" && mode === "receive");
  // Con un vuelo guardado (física nueva) se reproduce a su velocidad original: sin acelerar cada saque.
  const rate = mode === "receive" && !incomingShot?.sim ? 1 / RECEIVE_FASTER ** index : 1;
  useEffect(() => {
    if (!running) return undefined;
    let frame = 0;
    clock.current.last = performance.now();
    const tick = (now) => {
      // Cámara lenta justo en el golpe del saque (un instante antes y después del toque).
      const slow = mode === "serve" && Math.abs(clock.current.t - sceneRef.current.contact) < SLOWMO_MS ? SLOWMO_RATE : 1;
      const windup = mode === "receive" && clock.current.t < sceneRef.current.contact - 300 ? WINDUP_RATE : 1;
      // Una buena recepción también va en cámara lenta, justo al tocar el balón.
      const slowRecv = mode === "receive" && ctrl.current.received && Math.abs(clock.current.t - sceneRef.current.arrival) < SLOWMO_MS + 40 ? SLOWMO_RATE + 0.05 : 1;
      const dt = Math.max(0, now - clock.current.last);
      clock.current.t += dt * rate * slow * windup * slowRecv;
      clock.current.last = now;
      if (mode === "receive") {
        const next = follow(ctrl.current, ctrl.current.target, dt);
        ctrl.current = { ...ctrl.current, pos: next.pos, vel: next.vel };
      }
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
    // La que cuenta es la del rectángulo que lleva el dedo (sin dedo, donde está el jugador).
    const field = tapToField(ctrl.current.target ?? ctrl.current.pos);
    const reached = { x: field.x, depth: field.depth, time: Math.round(0.85 * (incomingShot.sim?.ms ?? flightMs(index, incomingShot.kind))) };
    const received = judge(incomingShot, reached, index) === "received";
    const landingSpot = incomingTarget(incomingShot);
    setTap(reached);
    setScene(incomingScene(landingSpot, names, { at: t, spot: ctrl.current.pos, received }, fxOf(incomingShot)));
    // Si lo recibe, acaba de ponerse justo bajo el balón.
    ctrl.current.target = received ? landingSpot : (ctrl.current.target ?? ctrl.current.pos);
    ctrl.current.received = received; // para la cámara lenta y los efectos de una buena recepción
  }, [phase, incomingShot, tap, t, scene.arrival, index, names]);

  // Recibir: el balón llega. Se mira si lo has recibido y se apunta.
  useEffect(() => {
    if (phase !== "incoming" || !incomingShot || t < scene.arrival) return;
    const outcome = judge(incomingShot, tap, index);
    const earned = outcome === "received" ? RECEIVE_POINTS : outcome === "fault" ? FAULT_POINTS : 0;
    setPoints((total) => total + earned);
    if (outcome === "received") navigator.vibrate?.([18, 40, 18]);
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
        ctrl.current = { pos: { ...HOME }, vel: { x: 0, y: 0 }, target: null, received: false };
        clock.current = { t: 0, last: performance.now() };
        setT(0);
        if (nextMode === "receive") {
          setScene(incomingScene(incomingTarget(duel.incoming[nextIndex]), names, null, fxOf(duel.incoming[nextIndex])));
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
        if (serving) play.serves = serves.map(({ aim, power, curve, kind, path, vel, top }) => ({ aim, power, curve, kind, ...(path ? { path } : {}), ...(sim && vel !== undefined ? { vel } : {}), ...(sim && top !== undefined ? { top } : {}) }));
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
    if (sim) {
      // Física nueva: el vuelo entero se calcula con la semilla del saque (la misma cuenta que hace el servidor).
      const flown = flownShot(raw, wind, sim);
      return { ...raw, ...flown, points: pointsAt(flown.x, flown.depth, raw.kind) };
    }
    const spot = landing(raw.aim, raw.power, wind, raw.curve, raw.kind);
    return { ...raw, ...spot, points: pointsAt(spot.x, spot.depth, raw.kind) };
  };
  const commitServe = (raw) => {
    if (phase !== "swipe") return;
    swipe.current = null;
    const shot = servedAt(raw);
    setScene(serveScene(serveTarget(shot), names, { curve: shot.curve, kind: shot.kind, path: shot.path, ...(shot.flight ? { flight: shot.flight } : {}) }));
    setVerdict({ outcome: shot.points ? "serve" : "fault", earned: shot.points, shot, serve: shot });
    // El trazo del dedo NO se borra: se queda de principio a final mientras vuela el balón (se quita al empezar el siguiente saque).
    setLive(null);
    navigator.vibrate?.(shot.kind === "float" ? 12 : 30);
    setPhase("flying");
  };
  // El dedo: cada punto con su hora real (la del evento, no la de cuando el móvil llega a atenderlo, que con carga sale tarde y falsea la velocidad).
  const sample = (event) => ({ x: event.clientX, y: event.clientY, t: event.timeStamp || performance.now() });
  const swipeDown = (event) => {
    if (phase !== "swipe" || swipe.current) return;
    unlockSound();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    swipe.current = { id: event.pointerId, points: [sample(event)] };
    setSwipeNote("");
    setTrail([{ x: event.clientX, y: event.clientY, level: 0 }]);
    setLive(null);
  };
  const swipeMove = (event) => {
    const current = swipe.current;
    if (!current || current.id !== event.pointerId) return;
    // Los móviles juntan varios puntos en un evento: se usan todos (más precisión en un gesto de 150 ms).
    const batch = event.nativeEvent?.getCoalescedEvents?.() ?? [];
    for (const item of batch.length ? batch : [event]) current.points.push({ x: item.clientX, y: item.clientY, t: item.timeStamp || event.timeStamp || performance.now() });
    const level = fingerSpeed(current.points, window.innerHeight);
    setTrail(current.points.map(({ x, y }) => ({ x, y, level })));
    const preview = previewSwipe(current.points, window.innerHeight);
    setLive(preview ? { ...preview, level } : null);
  };
  const swipeUp = (event) => {
    const current = swipe.current;
    if (!current || current.id !== event.pointerId) return;
    current.points.push(sample(event));
    const raw = analyzeSwipe(current.points, { height: window.innerHeight });
    if (!raw) {
      // No se ha entendido: otra vez (el tiempo sigue parado).
      swipe.current = null;
      setTrail([]);
      setLive(null);
      setSwipeNote("Desliza más largo y hacia la red");
      return;
    }
    commitServe(raw);
  };
  // Recibir: se pone el dedo en el suelo y mi jugador va hacia él (con una velocidad máxima); se puede arrastrar por toda la pista.
  const onFloorPointer = (spot, kind) => {
    unlockSound();
    if (phase !== "incoming" || tap) return;
    // Al soltar, el jugador y el rectángulo se quedan donde estaban.
    if (kind === "up" || !spot) return;
    ctrl.current.target = tapToField(spot).board;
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
    // Con un vuelo calculado (física nueva) el balón sigue sus puntos guardados y no hay desvío aparte.
    const flown = scene.flight ? flightBall(scene, frameT) : null;
    if (flown) return frame.map((element) => (element.type === "ball" ? { ...element, x: flown.x, y: flown.y } : element));
    const bend = scene.release !== undefined && !scene.flight ? flightOffset(scene, frameT) : 0;
    return bend ? frame.map((element) => (element.type === "ball" ? { ...element, x: element.x + bend } : element)) : frame;
  }, [scene, frameT, mode]);
  const ballState = useMemo(() => {
    const state = frameT > 0 ? ballStateAt(scene.recording, frameT, BALL_IDS) : ballStateAt(scene.recording, 0, BALL_IDS);
    const flown = scene.flight ? flightBall(scene, frameT) : null;
    return flown ? { ...state, heights: new Map(state.heights).set("ball", flown.h) } : state;
  }, [scene, frameT]);
  const actions = useMemo(() => actionsAt(scene.recording, frameT), [scene, frameT]);

  // El golpe del saque: destello, sacudida y líneas de velocidad hasta que el balón se corta en la red.
  // Al sacar, en el golpe; al recibir bien, cuando el balón toca los brazos.
  const sinceHit = mode === "serve" ? (phase === "flying" || phase === "landed" ? frameT - scene.contact : -1) : verdict?.outcome === "received" && phase === "landed" ? frameT - scene.arrival : -1;
  const impact = sinceHit >= 0 && sinceHit < IMPACT_MS ? 1 - sinceHit / IMPACT_MS : 0;
  const speedLines = sinceHit >= 0 ? clamp(1 - sinceHit / 1400, 0, 1) : 0;
  const shake = impact > 0 ? { transform: `translate(${(Math.sin(sinceHit * 0.9) * 9 * impact).toFixed(1)}px, ${(Math.cos(sinceHit * 1.3) * 7 * impact).toFixed(1)}px)` } : undefined;
  const ballElement = shown.find((element) => element.type === "ball");
  const ballWorld = ballElement ? ballWorldOf(ballElement, ballState.heights.get("ball") ?? 0, mode === "receive" ? 2.3 : 1.4) : null;
  // El rectángulo de recepción en la pantalla: sus 4 esquinas sobre el suelo, alrededor de donde tienes el dedo (o del jugador).
  let hitbox = null;
  if (mode === "receive" && phase === "incoming" && !tap && project.current) {
    const centre = ctrl.current.target ?? ctrl.current.pos;
    const { halfX, halfY } = receiveBox(incomingShot?.kind);
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([dx, dy]) => {
      const [x, y, z] = worldOf({ x: centre.x + dx * halfX, y: centre.y + dy * halfY }, 0);
      return project.current(x, y + 0.02, z);
    });
    if (corners.every((corner) => !corner.behind && Number.isFinite(corner.x))) hitbox = corners.map((corner) => `${corner.x},${corner.y}`).join(" ");
  }
  const meElement = shown.find((element) => element.id === "me");
  // El cuerpo de quien saca, a ~1,4 m más lo que salta en ese momento (así la cámara no lo deja fuera al subir).
  const meAction = actions.get("me");
  const jumpMeters = meAction?.action === "saque" ? jumpAt(gesturePlan("saque"), meAction.progress) : 0;
  const subject = meElement ? worldOf(meElement, 1.4 + jumpMeters) : null;
  const camera = cameraFor({ phase, mode, st: barNow - stageStart.current, t: frameT, contact: scene.contact, ball: ballWorld, subject, wall: barNow });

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
          projectRef={project}
          onFloorPointer={mode === "receive" ? onFloorPointer : null}
        />
      </div>
      {phase === "start" && (
        <button type="button" onPointerDown={onPointer} onKeyDown={onKey} aria-label="Empezar el saque" className="absolute inset-0 z-[5] cursor-pointer touch-manipulation select-none focus-visible:outline-none" />
      )}
      {/* El trazo del dedo, de principio a final: se queda mientras vuela el balón (así se ve la curva que has dibujado). */}
      {mode === "serve" && (phase === "swipe" || phase === "flying" || phase === "landed") && trail.length > 1 && (
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-[6] h-full w-full" data-testid="finger-trail" style={{ opacity: phase === "landed" ? 0.6 : 1, transition: "opacity 0.6s" }}>
          <polyline points={trail.map(({ x, y }) => `${x},${y}`).join(" ")} fill="none" stroke={trailColor(trail.at(-1).level ?? 0)} strokeOpacity="0.32" strokeWidth="16" strokeLinecap="round" strokeLinejoin="round" />
          <polyline points={trail.map(({ x, y }) => `${x},${y}`).join(" ")} fill="none" stroke={trailColor(trail.at(-1).level ?? 0)} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx={trail[0].x} cy={trail[0].y} r="7" fill="white" fillOpacity="0.9" />
          <circle cx={trail.at(-1).x} cy={trail.at(-1).y} r="11" fill={trailColor(trail.at(-1).level ?? 0)} />
        </svg>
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

      {phase === "swipe" && (
        <p className="pointer-events-none absolute inset-x-0 top-24 z-10 animate-pulse text-center" role="status">
          <span className="inline-block rounded-full bg-black/65 px-5 py-2 font-title text-xl text-white">¡Desliza hacia la red!</span>
          {swipeNote && <span className="mt-2 block text-sm font-semibold text-amber-200 drop-shadow">{swipeNote}</span>}
          {live && (
            <span className="mt-2 inline-block rounded-full px-4 py-1 font-title text-lg text-black" style={{ background: trailColor(live.level) }}>
              {liveLabel(live)}
            </span>
          )}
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
          {(phase === "ready" || phase === "incoming") && <p className="font-title text-base">Mueve el dedo: tu jugador te sigue. Que el balón caiga <strong>dentro del rectángulo</strong></p>}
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

      {/* El rectángulo de recepción: va en tu dedo, sobre el suelo; si el balón cae dentro, lo recibes. */}
      {hitbox && (
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-[9] h-full w-full">
          <polygon points={hitbox} fill="rgba(255,255,255,0.16)" stroke="white" strokeWidth="3" strokeLinejoin="round" />
          <polygon points={hitbox} fill="none" stroke="rgba(0,0,0,0.35)" strokeWidth="1" strokeLinejoin="round" />
        </svg>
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
