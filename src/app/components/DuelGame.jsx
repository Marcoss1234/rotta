import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Wind, X } from "lucide-react";
import { playDuel } from "@/app/api.js";
import { CourtDrawing, LONG, DEPTH, courtLayout, projectCourt } from "@/app/components/CourtBoard.jsx";
import { playBounce, playHit, unlockSound } from "@/app/components/board/boardSounds.js";
import { spriteFor } from "@/app/character/playerSprites.js";
import { landing, outcomeOf, pointsAt, SERVES, ZONE_POINTS } from "@/app/duels.js";
import { isFemaleTeam } from "@/app/teams.js";
import { Button, IconButton, Notice, cx } from "@/app/ui/index.js";

// Duelo de saques: 5 saques desde tu fondo. Cada uno son dos toques: el primero fija la dirección (la mira va de lado a
// lado) y el segundo la fuerza (la barra sube y baja). El balón vuela y cae donde toque, con el viento de ese saque.

// Del campo contrario (x de 0 a 1 de lado a lado, depth de 0 en la red a 1 al fondo) al dibujo de la pista (0 a 1).
const drawU = (x) => (5 + x * 90) / 100;
const drawV = (depth) => (95 - depth * 90) / 190;
// Dónde está quien saca: detrás de su línea de fondo, un poco a la derecha.
const SERVER = { u: 0.62, v: 0.985 };
const FIGURE_H = 92;
// Lo que tardan la mira y la barra en ir y volver; cada saque, un poco más rápido.
const AIM_MS = 1700;
const POWER_MS = 1300;
const FASTER = 0.9;
const FLIGHT_MS = 1050;
const PAUSE_MS = 1100;
const BALL_PEAK = 150;

const swing = (elapsed, period) => (1 - Math.cos((2 * Math.PI * elapsed) / period)) / 2;

// Colores de las zonas según lo que valen.
const ZONE_STYLE = { 3: "bg-amber-300/35 text-amber-100", 2: "bg-sky-300/25 text-sky-100", 1: "bg-white/10 text-white/70" };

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

export default function DuelGame({ duel, me, onDone, onClose }) {
  const boxRef = useRef(null);
  const [box, setBox] = useState({ width: 340, height: 560 });
  const [sprite, setSprite] = useState(null);
  // phase: "aim" (eligiendo dirección), "power" (fuerza), "flying" (el balón en el aire), "landed", "sending", "done".
  const [phase, setPhase] = useState("aim");
  const [serves, setServes] = useState([]);
  const [aim, setAim] = useState(null);
  const [now, setNow] = useState(0);
  const startedRef = useRef(performance.now());
  const [flight, setFlight] = useState(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const index = serves.length;
  const wind = duel.winds[Math.min(index, SERVES - 1)];
  const speed = FASTER ** index;

  useEffect(() => {
    let alive = true;
    spriteFor(me, isFemaleTeam(me.team_id)).then((url) => alive && setSprite(url));
    return () => {
      alive = false;
    };
  }, [me]);

  useLayoutEffect(() => {
    const element = boxRef.current;
    if (!element) return undefined;
    const measure = () => setBox({ width: element.clientWidth || 340, height: element.clientHeight || 560 });
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Un reloj para la mira, la barra y el vuelo (solo mientras hace falta).
  useEffect(() => {
    if (!["aim", "power", "flying"].includes(phase)) return undefined;
    let frame = 0;
    const tick = () => {
      setNow(performance.now());
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [phase]);

  const elapsed = now - startedRef.current;
  const aimNow = phase === "aim" ? swing(elapsed, AIM_MS * speed) : aim;
  const powerNow = phase === "power" ? swing(elapsed, POWER_MS * speed) : null;

  // El balón cae: se apunta el saque, suena el bote y, tras una pausa, el siguiente (o se envían los 5).
  useEffect(() => {
    if (phase !== "flying" || !flight || elapsed < FLIGHT_MS) return undefined;
    playBounce({ strength: flight.points ? 0.8 : 0.5 });
    const done = [...serves, flight.serve];
    setServes(done);
    setPhase("landed");
    const timer = setTimeout(async () => {
      setFlight(null);
      if (done.length < SERVES) {
        startedRef.current = performance.now();
        setAim(null);
        setPhase("aim");
        return;
      }
      setPhase("sending");
      try {
        setResult(await playDuel(duel.id, done.map(({ aim: a, power: p }) => ({ aim: a, power: p }))));
        setPhase("done");
      } catch (requestError) {
        setError(requestError.message);
        setPhase("done");
      }
    }, PAUSE_MS);
    return () => clearTimeout(timer);
  }, [phase, flight, elapsed, serves, duel.id]);

  const tap = () => {
    unlockSound();
    if (phase === "aim") {
      setAim(aimNow);
      startedRef.current = performance.now();
      setPhase("power");
    } else if (phase === "power") {
      const spot = landing(aim, powerNow, wind);
      playHit("saque", { volume: 0.9 });
      setFlight({ serve: { aim, power: powerNow, ...spot, points: pointsAt(spot.x, spot.depth) }, points: pointsAt(spot.x, spot.depth) });
      startedRef.current = performance.now();
      setPhase("flying");
    }
  };

  // ---------- Dibujo ----------
  const layout = courtLayout(box.width, box.height - 40, 1.2);
  const toScreen = (u, v) => {
    const point = projectCourt(u, v, layout.tilt);
    return { left: layout.cx + point.x * layout.w, top: layout.cy + point.y * layout.w, s: point.s };
  };
  const server = toScreen(SERVER.u, SERVER.v);
  const total = serves.reduce((sum, serve) => sum + serve.points, 0);

  let ball = null;
  if (flight) {
    const progress = Math.min(1, elapsed / FLIGHT_MS);
    // Si se queda en la red, el balón para en la red.
    const end = { u: drawU(Math.max(-0.2, Math.min(1.2, flight.serve.x))), v: drawV(Math.max(0, Math.min(1.25, flight.serve.depth))) };
    const start = { u: SERVER.u - 0.03, v: SERVER.v };
    const ground = toScreen(start.u + (end.u - start.u) * progress, start.v + (end.v - start.v) * progress);
    const lift = 4 * progress * (1 - progress) * BALL_PEAK * ground.s + (1 - progress) * FIGURE_H * 1.05 * server.s;
    ball = { ground, lift };
  }
  const reticle = aimNow !== null && phase !== "flying" && phase !== "landed" ? toScreen(drawU(-0.15 + aimNow * 1.3), drawV(0.66)) : null;
  const last = phase === "landed" ? serves[serves.length - 1] : null;

  return (
    <div className="force-dark fixed inset-0 z-[70] flex flex-col bg-canvas text-ink" role="dialog" aria-modal="true" aria-label={`Duelo de saques contra ${duel.opponent.name}`}>
      <div className="flex items-center gap-3 px-4 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="min-w-0 flex-1">
          <p className="truncate font-title text-lg leading-tight">Contra {duel.opponent.name}</p>
          <p className="text-xs font-semibold text-ink-muted">
            Saque <span className="font-score text-sm text-ink">{Math.min(index + 1, SERVES)}</span> de {SERVES} · <span className="font-score text-sm text-ink">{total}</span> puntos
          </p>
        </div>
        {phase !== "done" && phase !== "sending" && <WindBadge wind={wind} />}
        <IconButton icon={X} label="Salir del duelo" onClick={onClose} disabled={phase === "sending"} />
      </div>

      <div ref={boxRef} className="relative min-h-0 flex-1 overflow-hidden">
        <button
          type="button"
          onClick={tap}
          disabled={!["aim", "power"].includes(phase)}
          aria-label={phase === "aim" ? "Fijar la dirección" : "Fijar la fuerza"}
          className="absolute inset-0 z-[5] cursor-pointer touch-manipulation select-none focus-visible:outline-none"
        />
        <div
          aria-hidden="true"
          className="going-court pointer-events-none absolute overflow-hidden rounded-inner shadow-[0_24px_40px_rgba(0,0,0,0.45)]"
          style={{
            width: layout.w,
            height: layout.w * LONG,
            left: layout.cx - layout.w / 2,
            top: layout.cy - (layout.w * LONG) / 2,
            transform: `perspective(${layout.w * DEPTH}px) rotateX(${layout.tilt}rad)`,
          }}
        >
          <CourtDrawing beach={false} showZones={false} />
          {/* Las zonas del campo contrario con lo que vale cada una. */}
          {ZONE_POINTS.map((row, rowIndex) =>
            row.map((points, column) => (
              <span
                key={`${rowIndex}-${column}`}
                className={cx("absolute flex items-center justify-center font-score text-2xl", ZONE_STYLE[points])}
                style={{
                  left: `${5 + column * 30}%`,
                  width: "30%",
                  top: `${((95 - (rowIndex + 1) * 30) / 190) * 100}%`,
                  height: `${(30 / 190) * 100}%`,
                  outline: "1px solid rgba(255,255,255,0.18)",
                }}
              >
                {points}
              </span>
            )),
          )}
        </div>

        {reticle && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute rounded-full border-[3px] border-white shadow-[0_0_0_3px_rgba(0,0,0,0.35)]"
            style={{ left: reticle.left, top: reticle.top, width: 30 * reticle.s, height: 18 * reticle.s, transform: "translate(-50%, -50%)" }}
          />
        )}

        {/* Quien saca, de pie detrás de su fondo. */}
        <div className="pointer-events-none absolute" style={{ left: server.left, top: server.top, transform: "translate(-50%, -100%)" }}>
          {sprite ? (
            <img src={sprite} alt="" className={cx("block drop-shadow-[0_3px_3px_rgba(0,0,0,0.5)]", phase === "flying" && "duel-jump")} style={{ height: FIGURE_H * server.s, width: (FIGURE_H * server.s * 2) / 3 }} />
          ) : (
            <span className="block rounded-full bg-zinc-900 ring-4 ring-club" style={{ width: 40, height: 40 }} />
          )}
        </div>

        {ball && (
          <>
            <span aria-hidden="true" className="pointer-events-none absolute rounded-[50%] bg-black/40 blur-[1px]" style={{ left: ball.ground.left, top: ball.ground.top, width: 14 * ball.ground.s, height: 6 * ball.ground.s, transform: "translate(-50%, -50%)" }} />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute rounded-full bg-[radial-gradient(circle_at_35%_35%,#fff7d6,#f5c542_55%,#1f4fa3_56%,#2b6be0)] shadow-md"
              style={{ left: ball.ground.left, top: ball.ground.top - ball.lift, width: 16 * ball.ground.s, height: 16 * ball.ground.s, transform: "translate(-50%, -50%)" }}
            />
          </>
        )}

        {last && (
          <p className="pointer-events-none absolute inset-x-0 top-4 z-10 text-center" role="status">
            <span className={cx("inline-block rounded-full px-4 py-1.5 font-score text-2xl shadow-card", last.points ? "bg-club text-on-club" : "bg-black/70 text-white")}>
              {last.points ? `+${last.points}` : outcomeOf(last.x, last.depth)}
            </span>
          </p>
        )}

        {phase === "power" && (
          <div aria-hidden="true" className="pointer-events-none absolute bottom-6 right-4 z-10 flex h-44 w-5 flex-col-reverse overflow-hidden rounded-full bg-black/50 ring-2 ring-white/60">
            <span className="block w-full rounded-full bg-gradient-to-t from-emerald-400 via-amber-300 to-rose-500" style={{ height: `${Math.round((powerNow ?? 0) * 100)}%` }} />
          </div>
        )}
      </div>

      <div className="px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2 text-center">
        {phase === "aim" && <p className="font-title text-base">Toca para fijar la <strong>dirección</strong></p>}
        {phase === "power" && <p className="font-title text-base">Toca para fijar la <strong>fuerza</strong>: poca se queda en la red y mucha se va fuera</p>}
        {(phase === "flying" || phase === "landed") && <p className="text-sm text-ink-muted">…</p>}
        {phase === "sending" && <p role="status" className="text-sm text-ink-muted">Guardando tus saques…</p>}
        {phase === "done" && (
          <div className="space-y-3">
            {error ? (
              <Notice tone="error">{error}</Notice>
            ) : result?.result ? (
              <p className="font-title text-xl">
                {result.result === "won" ? "¡Has ganado!" : result.result === "lost" ? "Has perdido" : "Empate"} {result.mine.score} – {result.theirs.score}
                {result.coins > 0 && <span className="block text-sm font-semibold text-ink-muted">+{result.coins} Club Coins</span>}
              </p>
            ) : (
              <p className="font-title text-lg">
                Has hecho <span className="font-score">{result?.mine?.score ?? total}</span> puntos. Ahora le toca a {duel.opponent.name}: te avisamos cuando juegue.
              </p>
            )}
            <Button block onClick={() => (result ? onDone(result) : onClose())}>Volver a los duelos</Button>
          </div>
        )}
      </div>
    </div>
  );
}
