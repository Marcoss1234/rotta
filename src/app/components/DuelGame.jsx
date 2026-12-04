import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { challengeDuel, declineDuel } from "@/app/api.js";
import { applyRecording, actionsAt } from "@/app/boardRecording.js";
import { ballStateAt } from "@/app/components/board/Board3D.jsx";
import Viewer3D, { webglAvailable } from "@/app/components/board/Viewer3D.jsx";
import { unlockSound } from "@/app/components/board/boardSounds.js";
import { gesturePlan, jumpAt } from "@/app/character/gestureTimes.js";
import { normalizeLook } from "@/app/character/looks.js";
import { INTRO_MS, ballWorldOf, cameraFor, worldOf } from "@/app/duelCamera.js";
import { CIRCLE_MS, GOOD_MS, HOME, PERFECT_MS, PLAYER_RADIUS, RECEIVE_RADIUS, SERVE_CONTACT, TAP_OPEN_MS, insideCircle, boardHeight, faceOffScene, flightSpot, follow, incomingScene, judgeReception, receiveScale, serveBallSpot, serveScene, timingOf } from "@/app/duelScene.js";
import { openDuelSocket } from "@/app/duelSocket.js";
import { REACH_MAX, REACH_MIN, circleSize, extendLine, lineShot, lineTurn, strokeLevel, mirror, packLine, reachFor, verdictAt } from "@/app/serveLine.js";
import { Button, IconButton, Notice, cx } from "@/app/ui/index.js";

// Duelo de saques en directo (1 contra 1, los dos conectados a la vez; el servidor hace de árbitro: backend/duels.py).
// Punto a punto, sacáis uno cada vez:
// - Sacas: tocas para empezar la carrerilla; justo antes del golpe el tiempo se para y dibujas con el dedo la línea del saque sobre la
//   pista. El balón va por esa línea y cae donde levantas el dedo (serveLine.js). Rápido = saque tenso; lento = bombeado.
// - Recibes: ves al otro sacar en ese momento; arrastras el dedo y tu jugador corre hacia él (con velocidad máxima). Si el balón cae
//   dentro de tu rectángulo, la recibes.
// Gana el primero que llega a los puntos del duelo (5).

const START_CAMERA = { position: [4.9, 1.35, -2.2], target: [0, 1.2, 0] };
const CURTAIN_MS = 300;
// Para dibujar, el tiempo NO se para: los últimos FREEZE_BEFORE_MS ms antes del golpe van a cámara lenta y duran SWIPE_WINDOW_MS de
// verdad (unos 2 s). Si llega el golpe sin línea, sale un saque flojo (fácil de recibir).
const FREEZE_BEFORE_MS = 170;
const SWIPE_WINDOW_MS = 2200;
const SWIPE_RATE = FREEZE_BEFORE_MS / SWIPE_WINDOW_MS;
const AUTO_START_MS = 10000; // sin tocar para sacar, la carrerilla empieza sola
const INCOMING_LEAD_MS = 650; // el saque del rival se ve desde un poco antes del golpe (la carrerilla ya la ha hecho)
const BANNER_MS = 1900;
const POS_EVERY_MS = 90; // cada cuánto se manda dónde está quien recibe (para que el que saca lo vea moverse)
const BALL_IDS = new Set(["ball"]);
const SLOWMO_MS = 260;
const SLOWMO_RATE = 0.3;
const IMPACT_MS = 420;
// Si no dibujas a tiempo: un saque normal, recto al fondo.
const DEFAULT_LINE = { points: [SERVE_CONTACT, { x: 0.5, y: 0.3 }], speed: 0.3, ms: 3000 }; // flojo: círculo grande
const FLASH_MS = 1300;
// El medidor del saque (metros desde el balón): de 0 a lo más lejos que se puede dibujar. Red y fondo del otro campo, para medirlo.
const NET_METERS = (SERVE_CONTACT.y - 0.5) * 19;
const FAR_METERS = (SERVE_CONTACT.y - 0.5 / 19) * 19;
const meterShare = (meters) => clamp((meters / REACH_MAX) * 100, 0, 100);
const TIMING_TEXT = { perfect: "¡Perfecta!", good: "¡Bien!", early: "¡Pronto!", late: "¡Tarde!" };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
// Color del trazo según la fuerza: lento azul, normal blanco, fuerte ámbar, a tope rojo.
const trailColor = (level) => (level < 0.25 ? "#7dd3fc" : level < 0.6 ? "#ffffff" : level < 0.85 ? "#fcd34d" : "#fb7185");
const VERDICT_TEXT = { in: "Dentro", out: "Fuera", net: "No pasa la red" };
const forceText = (level) => (level < 0.25 ? "Bombeado" : level < 0.6 ? "Normal" : level < 0.85 ? "Fuerte" : "¡A tope!");

const rosterOf = (person, fallbackId) => ({
  id: person?.id ?? fallbackId,
  name: person?.name ?? "",
  number: null,
  position: "Receptor",
  team_id: person?.team_id,
  height_cm: person?.height_cm ?? null,
  character: normalizeLook(person?.character) ?? null,
  picture: null,
});
// Lo que dice el árbitro (el servidor) del saque manda sobre la cuenta de este móvil: dónde cae, si es dentro o fuera y si es al límite.
// (Las dos cuentas son la misma; esto asegura que nunca uno lo vea fuera y el otro dentro.) Si el sitio cambia, el final del recorrido
// se lleva hasta ahí.
function withReferee(shot, message) {
  if (!message?.verdict) return shot;
  const land = message.land ?? shot.land;
  const moved = Math.abs(land.x - shot.land.x) > 1e-4 || Math.abs(land.y - shot.land.y) > 1e-4;
  const path = moved ? shot.path.map((spot, i, all) => {
    const k = i / (all.length - 1);
    return { x: spot.x + (land.x - shot.land.x) * k, y: spot.y + (land.y - shot.land.y) * k };
  }) : shot.path;
  return { ...shot, path, land, verdict: message.verdict, edge: Boolean(message.edge), size: message.size ?? shot.size ?? 1 };
}
// Mi campo en la pizarra (el de abajo): de banda a banda y de la red a mi fondo.
const OWN_COURT = { left: 0.05, right: 0.95, near: 0.5, back: 1 - 0.5 / 19 };
// Lo que mide el recorrido del balón por el suelo (m).
const firstName = (person) => (person?.name ?? "").split(" ")[0];

// Lo que dice el cartel de cada punto (desde el punto de vista de quien mira).
function resultText(result, iServed, rival) {
  const mine = result.winner_mine;
  switch (result.outcome) {
    case "ace":
      return iServed ? "¡Ace! Punto para ti" : `Ace de ${rival}`;
    case "received":
      return iServed ? `${rival} la recibe` : "¡Recibida! Punto para ti";
    case "perfect":
      return iServed ? `${rival} la recibe perfecta` : "¡Perfecta! Tu saque, en llamas 🔥";
    case "net":
      return iServed ? "No pasa la red" : `Red de ${rival}: punto para ti`;
    case "out":
      return iServed ? "Fuera" : `Fuera: punto para ti`;
    default:
      return mine ? "Punto para ti" : "Se acabó el tiempo";
  }
}

export default function DuelGame({ matchId, onExit, onRematch }) {
  const [canDraw3D] = useState(webglAvailable);
  // La conexión y lo que dice el servidor.
  const [conn, setConn] = useState({ status: "connecting", detail: "" });
  const [hello, setHello] = useState(null); // { me, opponent, rules, expires_at… }
  const [score, setScore] = useState({});
  const [notice, setNotice] = useState(""); // avisos del directo (el otro se ha ido, ha vuelto…)
  const [closed, setClosed] = useState(null); // el duelo ya no se juega: { text }
  const [end, setEnd] = useState(null); // el final: { won, score, coins, reason }
  const socket = useRef(null);
  const inbox = useRef({ point: null, serve: null, result: null, end: null });
  const me = hello?.me;
  const rival = hello?.opponent;
  const meId = me?.id;

  // stage: «lobby» (esperando al otro), «intro» (tú contra él), «play», «over».
  const [stage, setStage] = useState("lobby");
  // El punto que se juega: n, si sacas tú y en qué momento estás.
  // Sacar: «start» (toca), «runup», «swipe» (tiempo parado: dibuja), «flying», «landed». Recibir: «ready», «incoming», «landed». Entre puntos: «between».
  const [point, setPoint] = useState(null); // { n, serving }
  const [phase, setPhase] = useState("between");
  const [banner, setBanner] = useState(null); // { text, good, at }
  const [flash, setFlash] = useState(null); // un aviso corto en grande: «¡Clavado!», «¡Al límite!», «¡Punto de partido!»…
  const trailRef = useRef([]); // las últimas posiciones del balón (estela)
  const [scene, setScene] = useState(() => faceOffScene({ me: "", rival: "" }));
  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  const names = useMemo(() => ({ me: me?.name ?? "", rival: rival?.name ?? "" }), [me?.name, rival?.name]);
  const roster = useMemo(() => ({ me: rosterOf(me, "me"), rival: rosterOf(rival, "rival") }), [me, rival]);

  // El dedo al sacar.
  const swipe = useRef(null);
  const [trail, setTrail] = useState([]);
  const [live, setLive] = useState(null); // lo que saldría mientras dibujas
  const [shotLevel, setShotLevel] = useState(0.4); // la fuerza del saque lanzado (color de su línea)
  const [swipeNote, setSwipeNote] = useState("");
  const swipeStart = useRef(0);
  const floor = useRef(null); // del visor: de la pantalla al suelo
  const project = useRef(null); // del visor: de metros a la pantalla
  // Al recibir: mi jugador (lo lleva el dedo) y si ya he dicho dónde estaba.
  const ctrl = useRef({ pos: { ...HOME }, vel: { x: 0, y: 0 }, target: null, decided: false, received: false });
  const lastPos = useRef(0);
  const grab = useRef(null); // al recibir: dónde tocaste y dónde estaba tu jugador (para arrastrarlo sin saltos)
  // Al sacar: dónde está el rival (lo manda su móvil, en mi campo de arriba).
  const rivalPos = useRef(null);

  // Relojes: el de la jugada (ms de la grabación) y el de la pantalla.
  const [t, setT] = useState(0);
  const clock = useRef({ t: 0, last: 0 });
  const [now, setNow] = useState(() => performance.now());
  const stageStart = useRef(performance.now());
  const [curtain, setCurtain] = useState(true);

  // ---------- La conexión ----------
  useEffect(() => {
    const handle = (message) => {
      switch (message.type) {
        case "hello":
          setHello(message);
          setScore(message.score ?? {});
          if (message.phase !== "waiting") setStage((current) => (current === "lobby" ? "intro" : current));
          break;
        case "start":
          setScore(message.score ?? {});
          stageStart.current = performance.now();
          setStage("intro");
          break;
        case "point":
          inbox.current.point = message;
          setScore(message.score ?? {});
          break;
        case "serve":
          inbox.current.serve = message;
          break;
        case "pos":
          rivalPos.current = mirror({ x: message.x, y: message.y });
          break;
        case "result":
          inbox.current.result = message;
          break;
        case "end":
          inbox.current.end = message;
          break;
        case "away":
          setNotice(`Tu rival se ha desconectado. Si no vuelve en ${message.seconds} s, ganas el duelo.`);
          break;
        case "back":
          setNotice("");
          break;
        case "declined":
          setClosed({ text: "Ha dicho que no al reto." });
          break;
        case "cancelled":
          setClosed({ text: "El reto se ha retirado." });
          break;
        case "expired":
          setClosed({ text: "Nadie ha entrado a tiempo: el reto ha caducado." });
          break;
        default:
          break;
      }
    };
    const connection = openDuelSocket(matchId, {
      onMessage: handle,
      onStatus: (status, detail = "") => setConn({ status, detail }),
    });
    socket.current = connection;
    return () => connection.close();
  }, [matchId]);
  const send = (message) => socket.current?.send(message);

  // ---------- Relojes ----------
  const running = phase === "runup" || phase === "swipe" || phase === "flying" || phase === "incoming" || phase === "landed";
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  useEffect(() => {
    if (!running) return undefined;
    let frame = 0;
    clock.current.last = performance.now();
    const tick = (time) => {
      const current = sceneRef.current;
      const serving = current.mine;
      const slow = serving && Math.abs(clock.current.t - current.contact) < SLOWMO_MS ? SLOWMO_RATE : 1;
      const slowRecv = !serving && ctrl.current.received && Math.abs(clock.current.t - current.arrival) < SLOWMO_MS + 40 ? SLOWMO_RATE + 0.05 : 1;
      const dt = Math.max(0, time - clock.current.last);
      const drawing = phaseRef.current === "swipe" ? SWIPE_RATE : 1;
      clock.current.t += dt * (drawing < 1 ? drawing : slow) * slowRecv;
      clock.current.last = time;
      if (!serving) {
        const next = follow(ctrl.current, ctrl.current.target, dt);
        ctrl.current = { ...ctrl.current, pos: next.pos, vel: next.vel };
      }
      setT(clock.current.t);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running]);
  useEffect(() => {
    let frame = 0;
    const tick = () => {
      setNow(performance.now());
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  // La cortinilla negra nunca se queda puesta más de un momento.
  useEffect(() => {
    if (!curtain) return undefined;
    const id = setTimeout(() => setCurtain(false), 2000);
    return () => clearTimeout(id);
  }, [curtain]);
  useEffect(() => {
    stageStart.current = performance.now();
  }, [phase, stage]);

  // Si el móvil pierde el 3D: se vuelve a montar en calidad baja; si vuelve a pasar, aviso.
  const [lost, setLost] = useState(false);
  const [lowQuality, setLowQuality] = useState(() => (navigator.deviceMemory ?? 8) <= 2);
  const [viewerKey, setViewerKey] = useState(0);
  const lowRef = useRef(lowQuality);
  lowRef.current = lowQuality;
  useEffect(() => {
    const onLost = () => {
      if (lowRef.current) return setLost(true);
      setLowQuality(true);
      setViewerKey((key) => key + 1);
      return undefined;
    };
    const onBack = () => setLost(false);
    document.addEventListener("webglcontextlost", onLost, true);
    document.addEventListener("webglcontextrestored", onBack, true);
    return () => {
      document.removeEventListener("webglcontextlost", onLost, true);
      document.removeEventListener("webglcontextrestored", onBack, true);
    };
  }, []);

  const startClock = (at = 0) => {
    clock.current = { t: at, last: performance.now() };
    setT(at);
  };

  // ---------- El director: aplica lo que manda el servidor cuando la pantalla está lista ----------
  const applyPoint = async (message) => {
    inbox.current.point = null;
    setCurtain(true);
    await sleep(CURTAIN_MS);
    const serving = message.server_id === meId;
    setPoint({ n: message.n, serving, fire: Boolean(message.fire) });
    trailRef.current = [];
    if (message.match_point) setFlash({ text: "¡Punto de partido!", at: performance.now() });
    setBanner(null);
    setTrail([]);
    setLive(null);
    setSwipeNote("");
    swipe.current = null;
    rivalPos.current = null;
    ctrl.current = { pos: { ...HOME }, vel: { x: 0, y: 0 }, target: null, decided: false, received: false };
    grab.current = null;
    startClock(0);
    if (serving) {
      setScene(serveScene(names));
      setPhase("start");
    } else {
      setScene(incomingScene(names));
      setPhase("ready");
    }
    setCurtain(false);
  };
  const startIncoming = (message) => {
    inbox.current.serve = null;
    const computed = lineShot(message.points, message.speed, SERVE_CONTACT, { fire: Boolean(message.fire) });
    if (!computed) return;
    const shot = withReferee(computed, message);
    if (shot.fire) setFlash({ text: "🔥 ¡Saque en llamas!", at: performance.now() });
    else if (shot.edge) setFlash({ text: "¡Al límite!", at: performance.now() });
    const next = incomingScene(names, shot);
    setScene(next);
    startClock(Math.max(0, next.contact - INCOMING_LEAD_MS));
    setPhase("incoming");
  };
  const busy = useRef(false);
  useEffect(() => {
    if (busy.current || !meId) return;
    const box = inbox.current;
    // Tú contra él, y luego a jugar.
    if (stage === "intro") {
      if (now - stageStart.current >= INTRO_MS) setStage("play");
      return;
    }
    if (stage !== "play") return;
    // Un punto nuevo, cuando no hay nada en pantalla (o si el servidor ya va por otro: p. ej. tras volver a conectar).
    if (box.point && !banner && (phase === "between" || (point && box.point.n > point.n && !box.result))) {
      busy.current = true;
      applyPoint(box.point).finally(() => {
        busy.current = false;
      });
      return;
    }
    // Mi propio saque, tal como lo ha visto el árbitro: si es dentro, fuera o al límite lo dice él (las dos pantallas igual).
    if (box.serve && point?.serving && box.serve.n === point.n && scene.shot) {
      const message = box.serve;
      box.serve = null;
      setScene((current) => (current.shot ? { ...current, shot: withReferee(current.shot, message) } : current));
      return;
    }
    // El saque del rival.
    if (box.serve && point && !point.serving && box.serve.n === point.n && phase === "ready") {
      startIncoming(box.serve);
      return;
    }
    // El resultado se enseña cuando el balón ya ha caído en tu pantalla.
    // (Si el punto acaba sin saque, por tiempo, se enseña ya.)
    if (box.result && !banner && point && box.result.n === point.n && (phase === "landed" || box.result.outcome === "time" || (!scene.shot && phase !== "flying"))) {
      const result = { ...box.result, winner_mine: box.result.winner_id === meId };
      box.result = null;
      setScore(result.score ?? {});
      // Si la recibe el rival mientras miras tu saque, se le ve ir a por ella.
      if (point.serving && result.reception) rivalPos.current = mirror(result.reception);
      const fireNote = result.outcome === "ace" && point.serving && result.fire?.includes(meId) ? "Dos aces seguidos: tu siguiente saque, en llamas 🔥" : "";
      setBanner({ text: resultText(result, point.serving, firstName(rival)), good: result.winner_mine, note: fireNote, at: performance.now(), perfect: result.outcome === "perfect" });
      if (result.winner_mine) navigator.vibrate?.([18, 40, 18]);
      return;
    }
    // Tras el cartel: listo para el siguiente (o el final).
    if (banner && now - banner.at >= BANNER_MS) {
      setBanner(null);
      if (box.end) {
        const message = box.end;
        box.end = null;
        setEnd({ won: message.winner_id === meId, score: message.score, coins: message.coins?.[meId] ?? 0, reason: message.reason, stats: message.stats ?? null });
        setStage("over");
        setPhase("between");
        return;
      }
      setPhase("between");
      send({ type: "ready", n: point?.n });
      return;
    }
    // El final sin punto que enseñar (el otro se ha ido).
    if (box.end && !banner && (phase === "between" || box.end.reason === "left")) {
      const message = box.end;
      box.end = null;
      setEnd({ won: message.winner_id === meId, score: message.score, coins: message.coins?.[meId] ?? 0, reason: message.reason, stats: message.stats ?? null });
      setStage("over");
      setPhase("between");
    }
  });

  // ---------- Sacar ----------
  // La carrerilla: justo antes del golpe el tiempo se para y se dibuja la línea.
  useEffect(() => {
    if (phase !== "runup" || t < scene.contact - FREEZE_BEFORE_MS) return;
    swipeStart.current = performance.now();
    setSwipeNote("");
    setTrail([]);
    setPhase("swipe");
  }, [phase, t, scene.contact]);
  useEffect(() => {
    // Llega el golpe: si estás dibujando, sale con lo que llevas; si no, un saque flojo.
    if (phase !== "swipe" || t < scene.contact - 4) return;
    const current = swipe.current;
    const points = current ? floorLine(current) : [];
    if (!(points.length >= 2 && commitServe(points, current.peak, drawMsOf(current)))) {
      swipe.current = null;
      commitServe(DEFAULT_LINE.points, DEFAULT_LINE.speed, DEFAULT_LINE.ms);
      setFlash({ text: "¡Tarde! Saque flojo", at: performance.now() });
    }
  });
  // Si no tocas para sacar, la carrerilla empieza sola (el servidor da el punto al otro si no sacas a tiempo).
  useEffect(() => {
    if (stage === "play" && phase === "start" && now - stageStart.current > AUTO_START_MS) beginServe();
  });
  // El balón cae: se espera al árbitro.
  useEffect(() => {
    // (Al recibir, hasta que se decide el toque: puedes soltar un poco después de que llegue.)
    const waiting = phase === "incoming" && !ctrl.current.decided && scene.shot?.verdict === "in";
    if ((phase === "flying" || phase === "incoming") && !waiting && t >= scene.arrival && scene.shot) setPhase("landed");
  }, [phase, t, scene.arrival, scene.shot]);

  const beginServe = () => {
    unlockSound();
    if (phase !== "start") return;
    startClock(0);
    setPhase("runup");
  };
  // Lo que has tardado en dibujar (ms): cuanto más, más grande el círculo del rival.
  const drawMsOf = (current) => Math.round(Math.max(0, (current?.samples.at(-1)?.t ?? 0) - (current?.samples[0]?.t ?? 0)));
  const commitServe = (points, speed, drawMs = 0) => {
    if (phase !== "swipe" || !point) return false;
    // La misma velocidad (redondeada) que se manda: así este móvil y el del rival calculan el mismo vuelo.
    speed = Math.round(clamp(speed, 0, 1) * 1000) / 1000;
    const computed = lineShot(points, speed, SERVE_CONTACT, { fire: Boolean(point.fire) });
    const shot = computed && { ...computed, size: circleSize(lineTurn(points), drawMs) };
    if (!shot) return false;
    swipe.current = null;
    send({ type: "serve", n: point.n, points: packLine(points), speed, ms: drawMs });
    const next = serveScene(names, shot);
    setScene(next);
    setShotLevel(speed);
    if (points !== DEFAULT_LINE.points && shot.verdict === "in") {
      // Cómo le queda el círculo al rival (para que aprendas a regularlo): pequeño con una recta rápida; grande con mucho efecto o despacio.
      const size = receiveScale(shot);
      const label = size < 0.95 ? "pequeño" : size < 1.35 ? "mediano" : "grande";
      setFlash({ text: `${shot.edge ? "¡Al límite! · " : ""}Círculo rival: ${label}${shot.fire ? " 🔥" : ""}`, at: performance.now(), good: size < 0.95 });
    }
    navigator.vibrate?.(speed > 0.6 ? 30 : 15);
    setPhase("flying");
    return true;
  };
  const sample = (event) => ({ x: event.clientX, y: event.clientY, t: event.timeStamp || performance.now() });
  const floorOf = (x, y) => floor.current?.(x, y) ?? null;
  // La línea del saque se construye EN VIVO en el suelo (serveLine.js, `extendLine`): sale del balón, solo crece hacia delante y llega
  // tan lejos como permita lo rápido que mueves el dedo. Lo que se pinta es esa misma línea: la que ves es la que hace el balón.
  const swipeDown = (event) => {
    if (phase !== "swipe" || swipe.current) return;
    unlockSound();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    swipe.current = { id: event.pointerId, samples: [sample(event)], line: [SERVE_CONTACT], peak: 0 };
    setSwipeNote("");
    setTrail([SERVE_CONTACT]);
    setLive(null);
  };
  const floorLine = (current) => current.line;
  const swipeMove = (event) => {
    const current = swipe.current;
    if (!current || current.id !== event.pointerId) return;
    const batch = event.nativeEvent?.getCoalescedEvents?.() ?? [];
    for (const item of batch.length ? batch : [event]) {
      current.samples.push({ x: item.clientX, y: item.clientY, t: item.timeStamp || event.timeStamp || performance.now() });
      current.peak = strokeLevel(current.samples, window.innerHeight); // la velocidad media del trazo
      current.line = extendLine(current.line, floorOf(item.clientX, item.clientY), current.peak);
    }
    setTrail(current.line);
    const end = current.line.at(-1);
    const full = current.line.length > 1 && reachFor(current.peak) - Math.hypot((end.x - SERVE_CONTACT.x) * 10, (end.y - SERVE_CONTACT.y) * 19) < 0.05;
    const used = Math.hypot((end.x - SERVE_CONTACT.x) * 10, (end.y - SERVE_CONTACT.y) * 19);
    setLive({ level: current.peak, verdict: current.line.length > 1 ? verdictAt(end) : null, full, used, reach: reachFor(current.peak) });
  };
  const swipeUp = (event) => {
    const current = swipe.current;
    if (!current || current.id !== event.pointerId) return;
    const points = current.line;
    const end = points.at(-1);
    const long = points.length >= 2 && Math.hypot((end.x - SERVE_CONTACT.x) * 10, (end.y - SERVE_CONTACT.y) * 19) > 1.5;
    if (!long || !commitServe(points, current.peak, drawMsOf(current))) {
      swipe.current = null;
      setTrail([]);
      setLive(null);
      setSwipeNote("Dibuja la línea desde el balón hacia el otro campo");
    }
  };
  const onKey = (event) => {
    if (event.key !== " " && event.key !== "Enter") return;
    if (phase === "start") {
      event.preventDefault();
      beginServe();
    } else if (phase === "swipe") {
      event.preventDefault();
      commitServe(DEFAULT_LINE.points, DEFAULT_LINE.speed, DEFAULT_LINE.ms);
    }
  };

  // ---------- Recibir ----------
  // Recibir en dos pasos: te colocas arrastrando el dedo y, cuando llega el balón, SUELTAS el dedo a tiempo (el toque). El aro que se
  // cierra alrededor de tu jugador marca el momento: dorado = a tiempo del todo.
  // El momento de la jugada en que pasó `event` (no el del último fotograma pintado): el clic se mide al milisegundo, con ratón o dedo.
  const clockAt = (event) => {
    const stamp = event?.timeStamp;
    if (!running || !Number.isFinite(stamp) || stamp <= 0 || Math.abs(stamp - performance.now()) > 1000) return t;
    return clock.current.t + Math.max(0, stamp - clock.current.last);
  };
  const decideReception = (timing) => {
    if (ctrl.current.decided || !scene.shot || !point) return;
    ctrl.current.decided = true;
    const land = mirror(scene.shot.land);
    const pos = { ...ctrl.current.pos };
    const quality = judgeReception(land, pos, receiveScale(scene.shot), timing);
    const received = quality !== "ace";
    send({ type: "reception", n: point.n, x: Math.round(pos.x * 1e4) / 1e4, y: Math.round(pos.y * 1e4) / 1e4, timing });
    const inside = insideCircle(land, pos, receiveScale(scene.shot));
    setFlash({ text: inside ? TIMING_TEXT[timing] : "¡No estabas en el círculo!", at: performance.now(), good: inside && timing === "perfect" });
    ctrl.current.received = received;
    ctrl.current.target = received ? land : pos;
    setScene(incomingScene(names, scene.shot, { at: clock.current.t, from: pos, spot: received ? land : pos, received }));
  };
  const tapCounts = () => phase === "incoming" && scene.shot?.verdict === "in" && !ctrl.current.decided && t >= scene.arrival - TAP_OPEN_MS;
  // Con teclado (espacio o Intro) también vale el clic.
  useEffect(() => {
    if (serving || phase !== "incoming") return undefined;
    const onKeyDown = (event) => {
      if ((event.key === " " || event.key === "Enter") && tapCounts()) {
        event.preventDefault();
        decideReception(timingOf(clockAt(event) - scene.arrival));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });
  const onFloorPointer = (spot, kind, event) => {
    unlockSound();
    if ((phase !== "incoming" && phase !== "ready") || ctrl.current.decided) return;
    // El golpe es SOLTAR el dedo en el momento justo. Soltar antes de tiempo no cuenta (te quedas quieto y puedes volver a tocar).
    if (kind === "up") {
      // Donde está el dedo al soltar cuenta ya (sin esperar al siguiente fotograma): el jugador está donde lo ves.
      if (spot && grab.current) {
        const { from, start } = grab.current;
        ctrl.current.target = { x: clamp(start.x + spot.x - from.x, 0.02, 0.98), y: clamp(start.y + spot.y - from.y, 0.5, 0.99) };
      }
      if (ctrl.current.target) ctrl.current = { ...ctrl.current, pos: follow(ctrl.current, ctrl.current.target, 16).pos };
      grab.current = null;
      if (tapCounts()) decideReception(timingOf(clockAt(event) - scene.arrival));
      return;
    }
    if (!spot) return;
    // Arrastrar sin saltos (idea de Marcos: «coger al muñeco por detrás»): al tocar, el jugador NO va a tu dedo; al arrastrar se mueve
    // lo mismo que tu dedo. Así puedes llevarlo con el dedo detrás (más abajo en la pantalla) y no tapas ni al jugador ni el círculo.
    if (kind === "down" || !grab.current) {
      grab.current = { from: spot, start: { ...(ctrl.current.target ?? ctrl.current.pos) } };
      return;
    }
    const { from, start } = grab.current;
    ctrl.current.target = { x: clamp(start.x + spot.x - from.x, 0.02, 0.98), y: clamp(start.y + spot.y - from.y, 0.5, 0.99) };
  };
  // Mientras viene el saque: se manda dónde está mi jugador (lo ve el que saca). Si no sueltas a tiempo, toque tarde.
  useEffect(() => {
    if (phase !== "incoming" || !scene.shot || !point) return;
    if (now - lastPos.current > POS_EVERY_MS) {
      lastPos.current = now;
      send({ type: "pos", n: point.n, x: Math.round(ctrl.current.pos.x * 1e4) / 1e4, y: Math.round(ctrl.current.pos.y * 1e4) / 1e4 });
    }
    if (ctrl.current.decided) return;
    if (scene.shot.verdict !== "in") {
      if (t >= scene.arrival) ctrl.current.decided = true; // red o fuera: no hace falta recibir
      return;
    }
    if (t >= scene.arrival + GOOD_MS) decideReception("late");
  });

  // ---------- Lo que se ve ----------
  const serving = Boolean(point?.serving);
  const frameT = running || phase === "swipe" ? t : phase === "between" && stage === "play" ? t : 0;
  const shown = useMemo(() => {
    let frame = scene.recording ? applyRecording(scene.elements, scene.recording, frameT, null) : scene.elements;
    if (stage === "play" && !serving && phase !== "between") frame = frame.map((element) => (element.id === "me" ? { ...element, x: ctrl.current.pos.x, y: ctrl.current.pos.y } : element));
    if (stage === "play" && serving && rivalPos.current) frame = frame.map((element) => (element.id === "rival" ? { ...element, x: rivalPos.current.x, y: rivalPos.current.y } : element));
    const held = scene.release !== undefined ? serveBallSpot(scene, frameT) : null;
    if (held) return frame.map((element) => (element.type === "ball" ? { ...element, x: held.x, y: held.y } : element));
    const flying = flightSpot(scene, frameT);
    if (flying) return frame.map((element) => (element.type === "ball" ? { ...element, x: flying.x, y: flying.y } : element));
    return frame;
  }, [scene, frameT, stage, serving, phase]);
  const ballState = useMemo(() => {
    const state = ballStateAt(scene.recording, frameT, BALL_IDS);
    const flying = flightSpot(scene, frameT);
    return flying ? { ...state, heights: new Map(state.heights).set("ball", boardHeight(flying.h)) } : state;
  }, [scene, frameT]);
  const actions = useMemo(() => actionsAt(scene.recording, frameT), [scene, frameT]);

  const sinceHit = serving ? (phase === "flying" || phase === "landed" ? frameT - scene.contact : -1) : ctrl.current.received && phase !== "between" ? frameT - scene.arrival : -1;
  const impact = sinceHit >= 0 && sinceHit < IMPACT_MS ? 1 - sinceHit / IMPACT_MS : 0;
  const speedLines = serving && sinceHit >= 0 ? clamp(1 - sinceHit / 1400, 0, 1) : 0;
  const shake = impact > 0 ? { transform: `translate(${(Math.sin(sinceHit * 0.9) * 9 * impact).toFixed(1)}px, ${(Math.cos(sinceHit * 1.3) * 7 * impact).toFixed(1)}px)` } : undefined;
  const ballScale = serving ? 1.4 : 2.3;
  const ballElement = shown.find((element) => element.type === "ball");
  const ballWorld = ballElement ? ballWorldOf(ballElement, ballState.heights.get("ball") ?? 0, ballScale) : null;
  const meElement = shown.find((element) => element.id === "me");
  const meAction = actions.get("me");
  const jumpMeters = meAction?.action === "saque" ? jumpAt(gesturePlan("saque"), meAction.progress) : 0;
  const subject = meElement ? worldOf(meElement, 1.4 + jumpMeters) : null;
  const cameraPhase = stage === "lobby" ? "sending" : stage === "intro" ? "intro" : stage === "over" ? "done" : phase === "between" ? (serving ? "landed" : "incoming") : phase;
  const camera = cameraFor({ phase: cameraPhase, mode: serving ? "serve" : "receive", st: now - stageStart.current, t: frameT, contact: scene.contact, ball: ballWorld, subject, wall: now });

  // La línea del saque una vez lanzado: pintada sobre la pista (se mueve con la cámara), así se ve al balón ir por ella.
  let courtLine = null;
  if (serving && scene.shot && (phase === "flying" || phase === "landed") && project.current) {
    const projected = scene.shot.path.map((spot) => {
      const [x, y, z] = worldOf(spot, 0.03);
      return project.current(x, y, z);
    });
    if (projected.every((spot) => !spot.behind && Number.isFinite(spot.x))) courtLine = projected;
  }
  let drawingLine = null;
  if (serving && phase === "swipe" && trail.length > 1 && project.current) {
    const projected = trail.map((spot) => {
      const [x, y, z] = worldOf(spot, 0.03);
      return project.current(x, y, z);
    });
    if (projected.every((spot) => !spot.behind && Number.isFinite(spot.x))) drawingLine = projected;
  }
  const drawnLine = courtLine ?? drawingLine;
  const lineLevel = phase === "swipe" ? live?.level ?? 0.4 : shotLevel;

  // Recibir: el círculo donde va a caer el balón, que se cierra mientras baja hasta el círculo de dentro (el tamaño de verdad) justo cuando
  // llega; dorado en el momento del clic perfecto. Y una marca bajo tu jugador: verde si está dentro.
  const ringOf = (centre, radius, lift = 0.03) => {
    const spots = Array.from({ length: 36 }, (_, i) => {
      const angle = (2 * Math.PI * i) / 36;
      const [x, y, z] = worldOf({ x: centre.x + (Math.cos(angle) * radius) / 10, y: centre.y + (Math.sin(angle) * radius) / 19 }, 0);
      return project.current(x, y + lift, z);
    });
    return spots.every((spot) => !spot.behind && Number.isFinite(spot.x)) ? spots.map((spot) => `${spot.x},${spot.y}`).join(" ") : null;
  };
  let landing = null;
  if (stage === "play" && !serving && phase === "incoming" && scene.shot && !ctrl.current.decided && project.current && scene.arrival - t <= CIRCLE_MS) {
    // El círculo va donde cae el balón de verdad, que es donde se juzga la recepción (aquí y en el servidor). Antes se movía con la curva
    // (donde caería si siguiera recto) y podías estar dentro del que veías y fuera del que contaba. El efecto se sigue viendo en el balón.
    const land = mirror(scene.shot.land);
    const centre = { x: clamp(land.x, OWN_COURT.left, OWN_COURT.right), y: clamp(land.y, OWN_COURT.near, OWN_COURT.back) };
    const radius = RECEIVE_RADIUS * receiveScale(scene.shot);
    const left = scene.arrival - t;
    const closing = clamp(left / CIRCLE_MS, 0, 1);
    const inside = insideCircle(centre, ctrl.current.pos, receiveScale(scene.shot));
    landing = {
      target: ringOf(centre, radius),
      outer: ringOf(centre, radius * (1 + 2.6 * closing)),
      golden: Math.abs(left) <= PERFECT_MS,
      tapNow: left <= GOOD_MS && left >= -GOOD_MS,
      inside,
      feet: ringOf(ctrl.current.pos, PLAYER_RADIUS, 0.04),
    };
  }

  // La sombra del balón en el suelo (más pequeña y oscura cuanto más cerca está) y su estela.
  const flying = (phase === "flying" || phase === "incoming" || phase === "landed") && scene.shot ? flightSpot(scene, frameT) : null;
  let shadow = null;
  if (flying && project.current) {
    const [x, y, z] = worldOf(flying, 0.02);
    const spot = project.current(x, y, z);
    const near = 1 - clamp(flying.h / 6, 0, 1);
    if (!spot.behind && Number.isFinite(spot.x)) shadow = { x: spot.x, y: spot.y, r: 9 + 15 * near, opacity: 0.18 + 0.4 * near };
  }
  if (ballWorld && flying && flying.f > 0 && flying.f < 1) {
    const last = trailRef.current.at(-1);
    if (!last || Math.hypot(last[0] - ballWorld[0], last[2] - ballWorld[2]) > 0.25) trailRef.current = [...trailRef.current.slice(-13), ballWorld];
  } else if (!flying) {
    trailRef.current = [];
  }
  const ballTrail = project.current && trailRef.current.length > 1 ? trailRef.current.map((point) => project.current(...point)).filter((spot) => !spot.behind && Number.isFinite(spot.x)) : [];
  const onFire = Boolean(scene.shot?.fire);
  // Si el balón se sale por arriba de la pantalla (un saque muy bombeado), una flecha en el borde dice por dónde va.
  let offTop = null;
  if (flying && ballWorld && project.current) {
    const spot = project.current(...ballWorld);
    if (!spot.behind && Number.isFinite(spot.x) && spot.y < 70) offTop = { x: clamp(spot.x, 28, window.innerWidth - 28), h: flying.h };
  }

  // Al acabar: el escenario cara a cara.
  useEffect(() => {
    if (stage === "over" || stage === "lobby") setScene(faceOffScene(names));
    if (stage === "intro") {
      setScene(faceOffScene(names));
      setCurtain(false);
    }
  }, [stage, names]);
  useEffect(() => {
    if (stage === "lobby" && hello) setScene(faceOffScene(names));
  }, [hello, names, stage]);

  const leave = async () => {
    if (stage === "play" && !end && !window.confirm("Si sales ahora, pierdes el duelo. ¿Salir?")) return;
    // Quien reta y se va antes de que entre el otro, retira el reto.
    if (stage === "lobby" && hello?.challenged_by_me && !closed) await declineDuel(matchId).catch(() => {});
    socket.current?.close();
    onExit(end);
  };
  const rematch = async () => {
    try {
      const next = await challengeDuel(rival.id);
      onRematch?.(next.id);
    } catch (error) {
      setNotice(error.message);
    }
  };

  if (!canDraw3D) {
    return (
      <div className="force-dark fixed inset-0 z-[70] flex flex-col items-center justify-center gap-4 bg-canvas p-6 text-ink" role="dialog" aria-modal="true">
        <Notice tone="error">Este móvil no puede dibujar el 3D, así que no se puede jugar el duelo.</Notice>
        <Button onClick={() => onExit(null)}>Volver a los duelos</Button>
      </div>
    );
  }

  const target = hello?.rules?.points_to_win ?? 5;
  const myScore = score[meId] ?? 0;
  const rivalScore = score[rival?.id] ?? 0;
  const secondsLeft = hello?.expires_at ? Math.max(0, Math.round((new Date(hello.expires_at).getTime() - Date.now()) / 1000)) : null;

  return (
    <div className="force-dark fixed inset-0 z-[70] touch-none bg-canvas text-ink" role="dialog" aria-modal="true" aria-label={rival ? `Duelo de saques contra ${rival.name}` : "Duelo de saques"}>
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
          teamId={me?.team_id}
          showcase={START_CAMERA}
          cameraShot={camera}
          ballScale={ballScale}
          projectRef={project}
          floorRef={floor}
          onFloorPointer={stage === "play" && !serving ? onFloorPointer : null}
        />
      </div>

      {stage === "play" && phase === "start" && (
        <button type="button" onPointerDown={beginServe} onKeyDown={onKey} aria-label="Empezar el saque" className="absolute inset-0 z-[5] cursor-pointer touch-manipulation select-none focus-visible:outline-none" />
      )}
      {/* El trazo del dedo: se queda mientras vuela el balón (es la línea que sigue). */}
      {serving && drawnLine && drawnLine.length > 1 && (
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-[6] h-full w-full" data-testid="finger-trail" style={{ opacity: phase === "landed" ? 0.5 : 1, transition: "opacity 0.6s" }}>
          <polyline points={drawnLine.map(({ x, y }) => `${x},${y}`).join(" ")} fill="none" stroke={trailColor(lineLevel)} strokeOpacity="0.32" strokeWidth="16" strokeLinecap="round" strokeLinejoin="round" />
          <polyline points={drawnLine.map(({ x, y }) => `${x},${y}`).join(" ")} fill="none" stroke={trailColor(lineLevel)} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx={drawnLine[0].x} cy={drawnLine[0].y} r="7" fill="white" fillOpacity="0.9" />
          <circle cx={drawnLine.at(-1).x} cy={drawnLine.at(-1).y} r="11" fill={trailColor(lineLevel)} />
        </svg>
      )}
      {stage === "play" && phase === "swipe" && (
        <div
          role="button"
          tabIndex={0}
          aria-label="Dibuja con el dedo la línea del saque sobre la pista (o Intro para un saque normal)"
          onPointerDown={swipeDown}
          onPointerMove={swipeMove}
          onPointerUp={swipeUp}
          onPointerCancel={swipeUp}
          onKeyDown={onKey}
          className="absolute inset-0 z-[5] touch-none select-none focus-visible:outline-none"
        />
      )}

      {/* Esperando al rival. */}
      {stage === "lobby" && (
        <div className="absolute inset-0 z-[6] flex flex-col items-center justify-center gap-4 bg-black/55 px-6 text-center">
          {closed ? (
            <>
              <p className="font-title text-xl text-white">{closed.text}</p>
              <Button onClick={() => onExit(null)}>Volver a los duelos</Button>
            </>
          ) : conn.status === "closed" ? (
            <>
              <p className="font-title text-xl text-white">{conn.detail}</p>
              <Button onClick={() => onExit(null)}>Volver a los duelos</Button>
            </>
          ) : (
            <>
              <p role="status" className="font-title text-2xl text-white">{rival ? `Esperando a ${firstName(rival)}…` : "Conectando…"}</p>
              {rival && (
                <p className="text-sm text-white/75">
                  {hello?.challenged_by_me ? "Le ha llegado el aviso. " : ""}En cuanto entre, empieza el duelo
                  {secondsLeft !== null && hello?.challenged_by_me ? ` (el reto caduca en ${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")})` : ""}.
                </p>
              )}
            </>
          )}
        </div>
      )}

      {/* Tú contra él. */}
      {stage === "intro" && (
        <div className="pointer-events-none absolute inset-0 z-[6] flex flex-col justify-between bg-gradient-to-b from-black/55 via-transparent to-black/70 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))]">
          <span className="font-title text-sm font-semibold tracking-wide text-white/80">Duelo de saques · a {target} puntos</span>
          <span className="flex flex-col items-center">
            <span className="duel-vs font-score text-7xl leading-none text-white drop-shadow-[0_4px_18px_rgba(0,0,0,0.8)]">VS</span>
          </span>
          <span className="flex items-end justify-between gap-3">
            <span className="duel-name-left min-w-0">
              <span className="block text-xs font-semibold text-white/70">Tú</span>
              <span className="block truncate font-title text-2xl leading-tight text-white">{firstName(me)}</span>
            </span>
            <span className="duel-name-right min-w-0 text-right">
              <span className="block text-xs font-semibold text-white/70">Contra</span>
              <span className="block truncate font-title text-2xl leading-tight text-white">{firstName(rival)}</span>
            </span>
          </span>
        </div>
      )}

      {/* Marcador. */}
      {(stage === "play" || stage === "over") && (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center gap-3 bg-gradient-to-b from-black/60 to-transparent px-4 pb-6 pt-[max(0.75rem,env(safe-area-inset-top))]">
          <div className="flex min-w-0 flex-1 items-center justify-center gap-3" aria-label={`Marcador: tú ${myScore}, ${rival?.name ?? "rival"} ${rivalScore}`}>
            <span className="min-w-0 truncate text-right font-title text-base text-white">Tú</span>
            <span className="font-score text-3xl text-white">{myScore}</span>
            <span className="text-white/50">–</span>
            <span className="font-score text-3xl text-white">{rivalScore}</span>
            <span className="min-w-0 truncate font-title text-base text-white">{firstName(rival)}</span>
          </div>
        </div>
      )}
      <IconButton className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[12]" icon={X} label="Salir del duelo" onClick={leave} />

      {/* El medidor de lo que puedes dibujar: se gasta según alargas la línea; el tope sube si mueves el dedo más rápido. Las marcas dicen
          cuánto hace falta para pasar la red y para llegar al fondo (así aprendes a medirlo). */}
      {stage === "play" && serving && (phase === "swipe" || phase === "flying") && (
        <div aria-hidden="true" className="pointer-events-none absolute bottom-28 right-3 top-28 z-10 w-10">
          <div className="relative h-full w-full overflow-hidden rounded-full bg-black/55 ring-1 ring-white/25">
            <div className="absolute inset-x-0 bottom-0 bg-white/20 transition-[height] duration-75" style={{ height: `${meterShare(live?.reach ?? REACH_MIN)}%` }} />
            <div className="absolute inset-x-0 bottom-0" style={{ height: `${meterShare(live?.used ?? 0)}%`, background: trailColor(lineLevel) }} />
            <div className="absolute inset-x-0 h-1 bg-amber-300" style={{ bottom: `${meterShare(live?.reach ?? REACH_MIN)}%` }} />
          </div>
          {[["Red", NET_METERS], ["Fondo", FAR_METERS]].map(([label, meters]) => (
            <span key={label} className="absolute -left-12 w-11 -translate-y-1/2 text-right text-[11px] font-semibold text-white drop-shadow" style={{ bottom: `${meterShare(meters)}%`, transform: "translateY(50%)" }}>
              {label} —
            </span>
          ))}
        </div>
      )}
      {stage === "play" && phase === "swipe" && (
        <p className="pointer-events-none absolute inset-x-0 top-20 z-10 text-center" role="status">
          <span className="inline-block animate-pulse rounded-full bg-black/65 px-5 py-2 font-title text-xl text-white">¡Dibuja el saque!</span>
          {swipeNote && <span className="mt-2 block text-sm font-semibold text-amber-200 drop-shadow">{swipeNote}</span>}
          {live && (
            <span className="mt-2 block">
              <span className="inline-block rounded-full px-4 py-1 font-title text-lg text-black" style={{ background: trailColor(live.level) }}>
                {forceText(live.level)}
                {live.verdict ? ` · ${VERDICT_TEXT[live.verdict]}` : ""}
                {live.full ? " · ¡más rápido para llegar más lejos!" : ""}
              </span>
            </span>
          )}
        </p>
      )}
      {banner && (
        <p className="pointer-events-none absolute inset-x-0 top-20 z-10 text-center" role="status">
          <span className={cx("inline-block rounded-full px-5 py-2 font-score text-2xl shadow-card", banner.perfect ? "bg-amber-300 text-black" : banner.good ? "bg-club text-on-club" : "bg-black/70 text-white")}>{banner.text}</span>
          {banner.note && <span className="mt-2 block text-sm font-semibold text-amber-200 drop-shadow">{banner.note}</span>}
        </p>
      )}
      {stage === "play" && phase === "ready" && (
        <p className="pointer-events-none absolute inset-x-0 top-20 z-10 text-center" role="status">
          <span className="inline-block rounded-full bg-black/60 px-4 py-1.5 font-title text-lg text-white">Saca {firstName(rival)}: ¡prepárate!</span>
        </p>
      )}
      {notice && (
        <p className="pointer-events-none absolute inset-x-4 top-32 z-10 text-center" role="alert">
          <span className="inline-block rounded-2xl bg-black/75 px-4 py-2 text-sm font-semibold text-white">{notice}</span>
        </p>
      )}
      {conn.status === "retrying" && stage !== "over" && (
        <p className="pointer-events-none absolute inset-x-0 top-44 z-10 text-center" role="status">
          <span className="inline-block rounded-full bg-amber-300 px-4 py-1 text-sm font-semibold text-black">Reconectando…</span>
        </p>
      )}

      {stage === "play" && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/75 via-black/40 to-transparent px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-10 text-center">
          {phase === "start" && (
            <p className="font-title text-base">
              {point?.fire && <span className="mr-1 font-score text-orange-300">🔥 Saque en llamas ·</span>}
              Sacas tú: toca para <strong>empezar el saque</strong>
            </p>
          )}
          {phase === "swipe" && (
            <div className="space-y-1.5">
              <p className="text-sm font-semibold text-white">Dibuja la línea desde el balón: cuanto más rápido, más lejos llega · ¡rápido, que saltas!</p>
              <div className="mx-auto h-1.5 w-40 overflow-hidden rounded-full bg-white/25">
                <span className="block h-full rounded-full bg-white" style={{ width: `${clamp((scene.contact - t) / FREEZE_BEFORE_MS, 0, 1) * 100}%` }} />
              </div>
            </div>
          )}
          {(phase === "ready" || phase === "incoming") && (
            <p className="font-title text-base">
              Toca por detrás de tu jugador y arrástralo al círculo; <strong>suelta cuando se cierre</strong> · justo a tiempo, perfecta
            </p>
          )}
          {phase === "landed" && !banner && <p role="status" className="text-sm text-white/70">Esperando al árbitro…</p>}
          {phase === "between" && !banner && <p role="status" className="text-sm text-white/70">Siguiente punto…</p>}
        </div>
      )}

      {stage === "over" && end && (
        <div className="absolute inset-x-0 bottom-0 z-10 space-y-3 bg-gradient-to-t from-black/85 via-black/60 to-transparent px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-16 text-center">
          <p className="font-title text-3xl text-white">{end.won ? "¡Has ganado!" : "Has perdido"}</p>
          <p className="text-sm text-white/80">
            {myScore} – {rivalScore} contra {rival?.name}
            {end.reason === "left" ? (end.won ? " (se ha ido)" : " (te has ido)") : ""}
            {end.coins > 0 ? ` · +${end.coins} Club Coins` : ""}
          </p>
          {end.stats && meId && rival && (
            <dl className="mx-auto grid max-w-sm grid-cols-3 gap-2 text-center" aria-label="Estadísticas del duelo">
              {[["Aces", "aces"], ["Perfectas", "perfect"], ["Al límite", "edge"]].map(([label, key]) => (
                <div key={key} className="rounded-2xl bg-white/10 px-2 py-1.5">
                  <dt className="text-xs text-white/70">{label}</dt>
                  <dd className="font-score text-lg text-white">
                    {end.stats[meId]?.[key] ?? 0} <span className="text-white/40">–</span> {end.stats[rival.id]?.[key] ?? 0}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <div className="mx-auto grid max-w-sm grid-cols-2 gap-2">
            <Button block variant="quiet" onClick={() => onExit(end)}>Volver</Button>
            {rival && <Button block onClick={rematch}>Revancha</Button>}
          </div>
        </div>
      )}
      {stage === "play" && conn.status === "closed" && !end && (
        <div role="alert" className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-4 bg-black/85 p-6 text-center">
          <p className="font-title text-lg text-white">{conn.detail || "Se ha cortado el duelo"}</p>
          <Button onClick={() => onExit(null)}>Volver a los duelos</Button>
        </div>
      )}

      {(shadow || ballTrail.length > 1) && (
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-[7] h-full w-full">
          {shadow && <ellipse cx={shadow.x} cy={shadow.y} rx={shadow.r} ry={shadow.r * 0.45} fill="black" fillOpacity={shadow.opacity} />}
          {ballTrail.length > 1 &&
            ballTrail.slice(1).map((spot, i) => (
              <line
                key={i}
                x1={ballTrail[i].x}
                y1={ballTrail[i].y}
                x2={spot.x}
                y2={spot.y}
                stroke={onFire ? "#fb923c" : "white"}
                strokeOpacity={((i + 1) / ballTrail.length) * (onFire ? 0.9 : 0.45)}
                strokeWidth={(onFire ? 10 : 5) * ((i + 1) / ballTrail.length)}
                strokeLinecap="round"
              />
            ))}
        </svg>
      )}
      {offTop && (
        <div aria-hidden="true" className="pointer-events-none absolute top-[4.5rem] z-[11] -translate-x-1/2 text-center" style={{ left: offTop.x }}>
          <span className={cx("block text-2xl leading-none drop-shadow", onFire ? "text-orange-400" : "text-white")}>▲</span>
          <span className="mt-0.5 block rounded-full bg-black/60 px-2 text-xs font-semibold text-white">{offTop.h.toFixed(1)} m</span>
        </div>
      )}
      {flash && now - flash.at < FLASH_MS && (
        <p className="pointer-events-none absolute inset-x-0 top-[38%] z-[11] text-center" role="status">
          <span
            className={cx("duel-vs inline-block rounded-full px-6 py-2 font-score text-4xl drop-shadow-[0_4px_18px_rgba(0,0,0,0.8)]", flash.good ? "bg-club text-on-club" : "bg-black/70 text-white")}
            style={{ opacity: 1 - Math.max(0, (now - flash.at - FLASH_MS * 0.6) / (FLASH_MS * 0.4)) }}
          >
            {flash.text}
          </span>
        </p>
      )}
      {landing && (
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-[9] h-full w-full">
          {landing.target && <polygon points={landing.target} fill={landing.inside ? "rgba(74,222,128,0.22)" : "rgba(255,255,255,0.12)"} stroke={landing.golden ? "#facc15" : "white"} strokeWidth={landing.golden ? 5 : 3} strokeLinejoin="round" />}
          {landing.outer && <polygon points={landing.outer} fill="none" stroke={landing.golden ? "#facc15" : "white"} strokeOpacity="0.9" strokeWidth={landing.golden ? 6 : 3} strokeDasharray={landing.golden ? undefined : "10 6"} strokeLinejoin="round" />}
          {landing.feet && <polygon points={landing.feet} fill="none" stroke={landing.inside ? "#4ade80" : "rgba(255,255,255,0.7)"} strokeWidth="3" strokeLinejoin="round" />}
        </svg>
      )}
      {landing?.tapNow && (
        <p className="pointer-events-none absolute inset-x-0 top-[30%] z-[11] text-center" aria-hidden="true">
          <span className={cx("inline-block rounded-full px-5 py-1.5 font-score text-3xl", landing.golden ? "bg-amber-300 text-black" : "bg-white/85 text-black")}>¡Suelta!</span>
        </p>
      )}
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
          <p className="text-sm text-white/70">Suele pasar si el móvil va justo de memoria. Vuelve a abrir el duelo: tienes unos segundos antes de perderlo.</p>
          <Button onClick={() => window.location.reload()}>Volver a abrir</Button>
        </div>
      )}
      <div aria-hidden="true" className={cx("pointer-events-none absolute inset-0 z-20 bg-black transition-opacity duration-300", curtain ? "opacity-100" : "opacity-0")} />
    </div>
  );
}

