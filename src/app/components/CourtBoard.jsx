import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Info } from "lucide-react";
import CourtStands from "@/app/components/CourtStands.jsx";
import { positionTone } from "@/app/components/RankingVisuals.jsx";
import { POSITIONS } from "@/app/roles.js";
import { courtColors } from "@/app/courtColors.js";
import { spriteFor, WALK_FRAMES, walkFramesFor } from "@/app/character/playerSprites.js";
import { Button, IconButton, cx } from "@/app/ui/index.js";

// ---------- Pista semi-3D: la cancha inclinada (CSS) y cada jugador de pie, con la imagen de su personaje ----------
// La inclinación y la perspectiva se calculan aquí con la misma cuenta que hace el navegador, para poner a cada
// personaje en su sitio (más pequeño al fondo) y saber dónde cae al soltarlo.
// La inclinación de serie (ordenador y tableta). En el móvil se elige la que deja la pista más grande en el hueco que
// hay: en pantallas bajas (el iPhone con las barras de Safari) se tumba más para poder ocupar todo el ancho.
const TILT = (48 * Math.PI) / 180;
const MIN_TILT_DEG = 40;
const MAX_TILT_DEG = 56;
const DEPTH = 3; // Distancia de la vista, en anchos de pista.
const LONG = 1.9; // Largo de la pista (con su zona libre) entre su ancho.
// Un punto de la pista (u, v de 0 a 1, v = 0 al fondo) en la pantalla, desde el centro de la pista y en anchos de
// pista; `s` es cuánto se ve de grande ahí. `tilt`: la inclinación (radianes).
export function projectCourt(u, v, tilt = TILT) {
  const depth = (v - 0.5) * LONG;
  const s = DEPTH / (DEPTH - depth * Math.sin(tilt));
  return { x: (u - 0.5) * s, y: depth * Math.cos(tilt) * s, s };
}
// Al revés: de la pantalla a la pista.
export function unprojectCourt(x, y, tilt = TILT) {
  const depth = (y * DEPTH) / (DEPTH * Math.cos(tilt) + y * Math.sin(tilt));
  const s = DEPTH / (DEPTH - depth * Math.sin(tilt));
  return { u: x / s + 0.5, v: depth / LONG + 0.5 };
}
// Alto de la figura en px a tamaño 1, y el sitio que hay que dejar abajo (sus nombres).
const FIGURE_H = 72;
// En el ordenador la pista va en una columna y los personajes se veían pequeños: allí van más grandes.
// Los personajes crecen con la pista, con la proporción del móvil (que se ve bien): en el ordenador, con una pista
// más grande, se veían pequeños.
// (El personaje llena ahora todo el alto de su imagen; antes, un 70 %: de ahí 0,68 en vez de 0,95.)
const PHONE_FIGURE = 0.68;
const PHONE_COURT_W = 280;
const figureFor = (w) => Math.min(1.3, Math.max(0.6, (PHONE_FIGURE * w) / PHONE_COURT_W));
const FOOTROOM = 24;
// Lo grande que sale la pista con una inclinación: arriba se deja sitio para que asomen los del fondo.
function sizeWith(tilt, width, height, figure) {
  const far = projectCourt(0.5, 0, tilt);
  const near = projectCourt(0.5, 1, tilt);
  // Solo medio cuerpo: el resto de los del fondo puede asomar por encima (no se recorta por arriba).
  const headroom = Math.round(FIGURE_H * figure * far.s * 0.55);
  // Entera dentro del ancho (si se salía por los lados se veía cortada), con un pequeño margen.
  const byWidth = (width - 6) / near.s;
  const byHeight = height > 0 ? (height - headroom - FOOTROOM) / (near.y - far.y) : Infinity;
  return { tilt, far, near, headroom, w: Math.max(140, Math.min(byWidth, byHeight, 520)) };
}
// El ancho de la pista para que quepa en el hueco (alto 0: sin límite de alto), su inclinación y dónde va su centro.
function courtLayout(width, height, figure = 1) {
  let best = sizeWith(TILT, width, height, figure);
  if (height > 0) {
    // De menos a más tumbada: se queda con la primera que da el tamaño más grande.
    best = null;
    for (let degrees = MIN_TILT_DEG; degrees <= MAX_TILT_DEG; degrees += 1) {
      const option = sizeWith((degrees * Math.PI) / 180, width, height, figure);
      if (!best || option.w > best.w + 0.5) best = option;
    }
  }
  const { tilt, far, near, headroom, w } = best;
  const needed = headroom + (near.y - far.y) * w + FOOTROOM;
  // Si sobra alto, la pista va centrada en el hueco.
  const spare = height > 0 ? Math.max(0, (height - needed) / 2) : 0;
  const cy = spare + headroom - far.y * w;
  return { w, tilt, cx: width / 2, cy, height: Math.ceil(needed) };
}
// El puesto abreviado, debajo de cada personaje.
const POSITION_ABBR = { Colocador: "COL", Opuesto: "OPU", Receptor: "REC", Central: "CEN", Líbero: "LÍB" };
// En las pruebas (sin 3D) se quedan las chapas.
const SPRITES = import.meta.env.MODE !== "test";

const DRAG_THRESHOLD = 4;
// Con el dedo la chapa sube un poco para que se vea; con ratón va justo debajo del puntero.
const TOUCH_LIFT = 56;
const KEYBOARD_STEP = 0.02;
const EDGE_SCROLL_TOP = 60;
const EDGE_SCROLL_BOTTOM = 40;
const EDGE_SCROLL_STEP = 8;
const clamp = (value) => Math.min(0.97, Math.max(0.03, value));

const shortName = (name) => name.trim().split(/\s+/)[0];
const initials = (name) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("");

// `stretch`: llena el hueco aunque la pista quede algo más ancha de lo real (el directo en el móvil).
// Siempre una pista de verdad (D27): antes Plantilla y el directo la pintaban con los colores del tema y se veía rara.
export function CourtDrawing({ beach, horizontal = false, showZones = true, stretch = false }) {
  const { surround, floor, front: frontZone, line, zones } = courtColors(beach);
  const viewBox = horizontal ? "0 0 190 100" : "0 0 100 190";

  return (
    <svg viewBox={viewBox} preserveAspectRatio={stretch ? "none" : undefined} aria-hidden="true" className="absolute inset-0 h-full w-full">
      <g transform={horizontal ? "translate(0 100) rotate(-90)" : undefined}>
      <rect x="0" y="0" width="100" height="190" fill={surround} />
      <rect x="5" y="5" width="90" height="180" fill={floor} />
      <rect x="5" y="65" width="90" height="60" fill={frontZone} />
      <rect x="5" y="5" width="90" height="180" fill="none" stroke={line} strokeWidth="0.9" />
      {!beach && (
        <g stroke={line} strokeWidth="0.6">
          <line x1="5" y1="65" x2="95" y2="65" />
          <line x1="5" y1="125" x2="95" y2="125" />
        </g>
      )}

      {!beach && showZones && (
        <g fontSize="7" fontWeight="700" textAnchor="middle" fill={zones}>
          <text x="20" y="38">1</text><text x="50" y="38">6</text><text x="80" y="38">5</text>
          <text x="20" y="84">2</text><text x="50" y="84">3</text><text x="80" y="84">4</text>
          <text x="20" y="112">4</text><text x="50" y="112">3</text><text x="80" y="112">2</text>
          <text x="20" y="158">5</text><text x="50" y="158">6</text><text x="80" y="158">1</text>
        </g>
      )}

      <rect x="2" y="93.4" width="96" height="3.2" fill="rgba(10,10,12,0.6)" stroke="#ffffff" strokeWidth="0.5" />
      <circle cx="2" cy="95" r="1.4" fill="#ffffff" />
      <circle cx="98" cy="95" r="1.4" fill="#ffffff" />
      </g>
    </svg>
  );
}

// La chapa: el aro del color de su puesto (el mismo de PositionTag); el líbero, rellena de su color.
// Debajo, solo el nombre en una pastilla (el puesto ya lo dice el color, con la leyenda encima de la pista).
// La pista va siempre en oscuro (force-dark).
function Badge({ player, lifted = false }) {
  const tone = positionTone(player.position);
  const libero = player.position === "Líbero";
  return (
    <span className="flex w-[4.25rem] select-none flex-col items-center gap-1">
      <span
        className={`relative flex h-11 w-11 items-center justify-center rounded-full border-[3px] text-sm font-extrabold shadow-[0_3px_8px_rgba(0,0,0,0.55)] motion-safe:transition-transform ${
          libero ? tone.chip : `${tone.chip} bg-zinc-950 text-white`
        } ${lifted ? "scale-110" : ""}`}
      >
        {player.picture ? (
          <>
            <img
              src={player.picture}
              alt=""
              draggable={false}
              referrerPolicy="no-referrer"
              className="pointer-events-none h-full w-full rounded-full object-cover"
            />
            {player.number !== null && (
              <span className="absolute -bottom-1 -right-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-zinc-950 px-1 text-[10px] font-extrabold text-white ring-2 ring-white">
                {player.number}
              </span>
            )}
          </>
        ) : (
          player.number ?? initials(player.name)
        )}
      </span>
      <span className="max-w-full truncate rounded-full bg-black/60 px-2 text-xs font-semibold leading-5 text-white">{shortName(player.name)}</span>
    </span>
  );
}

// Qué color es cada puesto (solo los que hay en el equipo), encima de la pista.
function PositionLegend({ players }) {
  const present = POSITIONS.filter((position) => players.some((player) => player.position === position));
  if (present.length === 0) return null;
  return (
    <ul aria-label="Color de cada puesto" className="flex flex-wrap gap-x-3 gap-y-1">
      {present.map((position) => (
        <li key={position} className="flex items-center gap-1.5 text-xs font-semibold text-ink-muted">
          <span aria-hidden="true" className={cx("h-2 w-2 rounded-full", positionTone(position).dot)} />
          {position}
        </li>
      ))}
    </ul>
  );
}

// El personaje de pie (la imagen de su personaje 3D), con su nombre, dorsal y el color de su puesto debajo de los pies.
// La caja termina en los pies: así se coloca con los pies justo en su sitio de la pista.
// flip: mirando a la derecha (las imágenes de la zancada miran a la izquierda); walking: balanceo de andar.
// Dorsal, nombre y puesto (abreviado y en su color: con los colores solos no se entendía).
function NameTag({ player, className, style }) {
  return (
    <span style={style} className={cx("flex items-center gap-1 whitespace-nowrap rounded-full bg-black/70 px-1.5 text-xs font-semibold leading-[15px] text-white", className)}>
      {player.number !== null && player.number !== undefined && <span className="font-score">{player.number}</span>}
      {shortName(player.name)}
      {POSITION_ABBR[player.position] && (
        <span className={cx("font-bold tracking-wide", positionTone(player.position).label)}>
          <span aria-hidden="true">{POSITION_ABBR[player.position]}</span>
          <span className="sr-only">{player.position}</span>
        </span>
      )}
    </span>
  );
}

// label: false en la pista, donde los nombres van en su propia capa por encima de todos (si no, el de delante tapa
// el nombre del de detrás).
function Figure({ player, src, flip = false, walking = false, size = 1, label = true }) {
  return (
    <span className="relative flex select-none flex-col items-center">
      <span className={cx("block", flip && "-scale-x-100")}>
        <img
          src={src}
          alt=""
          draggable={false}
          className={cx("pointer-events-none block drop-shadow-[0_3px_3px_rgba(0,0,0,0.5)]", walking && "figure-walk")}
          style={{ height: FIGURE_H * size, width: (FIGURE_H * size * 2) / 3 }}
        />
      </span>
      {label && <NameTag player={player} className="absolute left-1/2 top-full mt-0.5 -translate-x-1/2" />}
    </span>
  );
}

function Token({ player, sprite = null, size = 1, showName = true, canEdit, hidden, onPointerDown, onPointerUp, onKeyDown }) {
  const label = `${player.name}${player.number !== null ? `, dorsal ${player.number}` : ""}, ${player.position}`;
  const dimmed = hidden ? "opacity-30" : "";
  const look = sprite ? <Figure player={player} src={sprite} size={size} label={showName} /> : <Badge player={player} />;

  if (!canEdit) {
    return <div role="img" aria-label={label} title={player.name}>{look}</div>;
  }
  return (
    <button
      type="button"
      data-testid="court-token"
      data-player={player.name}
      aria-label={`Mover a ${label}`}
      aria-describedby="court-help"
      title={player.name}
      onPointerDown={(event) => onPointerDown(event, player)}
      onPointerUp={(event) => onPointerUp(event, player)}
      onKeyDown={(event) => onKeyDown(event, player)}
      // touch-none y sin menú de "guardar imagen": en el móvil, mantener pulsada la chapa no debe abrir nada.
      className={`cursor-grab touch-none select-none rounded-lg [-webkit-touch-callout:none] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rotta-text active:cursor-grabbing ${dimmed}`}
    >
      {look}
    </button>
  );
}

// Un toque rápido en una chapa abre esta ventanita para cambiar el puesto sin salir de la pista.
// Cada puesto con su color (el de PositionTag); el actual, marcado. Al tocar fuera, se cierra.
function PositionPicker({ player, onPick, onClose }) {
  const dialogRef = useRef(null);
  const currentRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    // El foco empieza en su puesto actual (no en el primero): así solo se ve una opción destacada.
    currentRef.current?.focus();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="position-picker-title"
      aria-describedby="position-picker-help"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      className="!m-auto w-[calc(100%-2rem)] max-w-xs rounded-card bg-card p-0 font-body text-ink shadow-card ring-1 ring-line backdrop:bg-canvas/75 backdrop:backdrop-blur-sm"
    >
      <div className="p-4">
        <p id="position-picker-title" className="flex items-baseline gap-2 font-display text-lg font-extrabold leading-tight">
          <span className="min-w-0 break-words">{player.name}</span>
          {player.number !== null && <span className="shrink-0 tabular-nums text-ink-muted">#{player.number}</span>}
        </p>
        <p id="position-picker-help" className="text-sm text-ink-muted">Elige su puesto</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {POSITIONS.map((position) => {
            const current = position === player.position;
            return (
              <button
                key={position}
                ref={current ? currentRef : undefined}
                type="button"
                aria-pressed={current}
                onClick={() => onPick(position)}
                className={cx(
                  "flex min-h-11 items-center gap-2 rounded-control px-3 text-left text-sm font-semibold ring-1 ring-inset transition",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rotta-text",
                  current ? "bg-club-soft text-ink ring-club-ui" : "text-ink ring-line hover:bg-raised hover:ring-control",
                )}
              >
                <span aria-hidden="true" className={cx("h-2 w-2 shrink-0 rounded-full", positionTone(position).dot)} />
                <span className="min-w-0 flex-1">{position}</span>
                {current && <Check aria-hidden="true" className="h-4 w-4 shrink-0 text-club-ui" />}
              </button>
            );
          })}
        </div>
        <Button variant="quiet" block onClick={onClose} className="mt-3">Cancelar</Button>
      </div>
    </dialog>
  );
}

// La pista entera, la leyenda de colores encima y el banquillo debajo; las gradas, al final.
// fit (móvil, pantalla fija): sin tarjeta alrededor; la pista, tan alta como quepa sin tapar el banquillo, que va
// en una fila que se desliza de lado. Las gradas, deslizando hacia abajo.
// Las imágenes de los personajes de la plantilla, según van llegando (las guardadas, al momento).
function useSprites(players, female) {
  const [sprites, setSprites] = useState({});
  useEffect(() => {
    if (!SPRITES) return undefined;
    let alive = true;
    players.forEach((player) => {
      spriteFor(player, female).then((url) => {
        if (alive && url) setSprites((current) => (current[player.id] === url ? current : { ...current, [player.id]: url }));
      });
    });
    return () => {
      alive = false;
    };
  }, [players, female]);
  return sprites;
}

export default function CourtBoard({ players, family = [], canEdit, beach, female = false, onMove, onChangePosition, fit = false }) {
  const courtRef = useRef(null);
  const dragRef = useRef(null);
  const [drag, setDrag] = useState(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  const [picking, setPicking] = useState(null);
  // En el móvil la explicación se abre con ⓘ (para dejarle sitio a la cancha); en el resto se ve siempre.
  const [helpOpen, setHelpOpen] = useState(false);
  const draggingId = drag?.player.id;
  const sprites = useSprites(players, female);
  // Las posturas de la zancada de quien se ha arrastrado (se piden al empezar a arrastrarlo).
  const [steps, setSteps] = useState({});
  // Tamaño del hueco de la pista: de ahí sale lo grande que se dibuja.
  const [box, setBox] = useState({ width: 320, height: 0 });
  useLayoutEffect(() => {
    const element = courtRef.current;
    if (!element) return undefined;
    const measure = () => {
      const width = element.clientWidth || 320;
      // En el móvil, el alto que queda libre (la pantalla no se desplaza: la pista ocupa todo lo que deja el banquillo).
      const height = fit ? element.parentElement?.clientHeight ?? 0 : 0;
      setBox((current) => (current.width === width && current.height === height ? current : { width, height }));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    if (fit && element.parentElement) observer.observe(element.parentElement);
    return () => observer.disconnect();
  }, [fit]);
  // Tamaño de los personajes según lo grande que sale la pista (dos pasadas: el sitio de arriba depende de ellos).
  // En el ordenador, un poco más (se mira desde más lejos que el móvil).
  const figure = figureFor(courtLayout(box.width, box.height, fit ? PHONE_FIGURE : 1.2).w) * (fit ? 1 : 1.15);
  const layout = courtLayout(box.width, box.height, figure);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  // Dónde caería al soltarlo (en la pista, de 0 a 1), o null si queda fuera.
  const pointOnCourt = (clientX, clientY) => {
    const element = courtRef.current;
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    const { w, cx, cy } = layoutRef.current;
    const point = unprojectCourt((clientX - rect.left - cx) / w, (clientY - rect.top - cy) / w, layoutRef.current.tilt);
    return point.u >= 0 && point.u <= 1 && point.v >= 0 && point.v <= 1 ? point : null;
  };
  const pointRef = useRef(pointOnCourt);
  pointRef.current = pointOnCourt;

  useEffect(() => {
    if (!draggingId) return undefined;

    // Mientras se arrastra no se selecciona texto de la página.
    const body = document.body.style;
    body.userSelect = "none";
    body.webkitUserSelect = "none";

    // En pantallas bajas no cabe toda la cancha: con el dedo cerca del borde, la página se desplaza
    // sola aunque no se mueva. Abajo se cuenta el menú, que ocupa parte de la pantalla.
    let edgeDirection = 0;
    // En el móvil lo que se desplaza es el contenido; en el ordenador, la ventana.
    const content = courtRef.current?.closest("main");
    const scroller = content && content.scrollHeight > content.clientHeight ? content : window;
    const timer = window.setInterval(() => {
      if (edgeDirection !== 0) scroller.scrollBy(0, edgeDirection * EDGE_SCROLL_STEP);
    }, 16);

    const bottomLimit = () => {
      const menu = document.querySelector("[data-bottom-menu]");
      const menuHeight = menu && getComputedStyle(menu).display !== "none" ? menu.getBoundingClientRect().height : 0;
      return window.innerHeight - menuHeight - EDGE_SCROLL_BOTTOM;
    };

    const finish = () => {
      edgeDirection = 0;
      dragRef.current = null;
      setDrag(null);
    };
    const handleMove = (event) => {
      const current = dragRef.current;
      if (!current) return;
      const moved =
        current.moved || Math.hypot(event.clientX - current.startX, event.clientY - current.startY) > DRAG_THRESHOLD;
      // Lo que lleva andado (para el paso que toca) y hacia qué lado mira (el último movimiento claro de lado).
      const dx = event.clientX - current.x;
      const travel = current.travel + Math.hypot(dx, event.clientY - current.y);
      const facing = Math.abs(dx) > 1.5 ? Math.sign(dx) : current.facing;
      dragRef.current = { ...current, x: event.clientX, y: event.clientY, moved, travel, facing };
      setDrag(dragRef.current);
      if (!moved) edgeDirection = 0;
      else if (event.clientY < EDGE_SCROLL_TOP) edgeDirection = -1;
      else if (event.clientY > bottomLimit()) edgeDirection = 1;
      else edgeDirection = 0;
    };
    const handleUp = (event) => {
      const current = dragRef.current;
      finish();
      if (!current) return;
      // Sin arrastrar: ha sido un toque, y se abre el cambio de puesto.
      if (!current.moved) {
        setPicking(current.player);
        return;
      }

      // Se coloca donde se ven sus pies (o la chapa), no donde está el dedo.
      const point = pointRef.current(event.clientX, event.clientY - current.lift);
      if (point) {
        onMoveRef.current(current.player, { x: clamp(point.u), y: clamp(point.v) });
      } else if (current.player.court) {
        onMoveRef.current(current.player, null);
      }
    };
    const handleKey = (event) => {
      if (event.key === "Escape") finish();
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", finish);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.clearInterval(timer);
      body.userSelect = "";
      body.webkitUserSelect = "";
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", finish);
      window.removeEventListener("keydown", handleKey);
    };
  }, [draggingId]);

  const startDrag = (event, player) => {
    if (event.button !== 0) return;
    event.preventDefault();
    dragRef.current = {
      player,
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
      lift: event.pointerType === "mouse" ? 0 : TOUCH_LIFT,
      moved: false,
      travel: 0,
      facing: -1,
    };
    setDrag(dragRef.current);
    // La primera vez que se le arrastra se dibujan las posturas de su zancada (luego ya están guardadas).
    if (SPRITES && sprites[player.id] && steps[player.id] === undefined) {
      setSteps((current) => ({ ...current, [player.id]: null }));
      walkFramesFor(player, female).then((frames) => setSteps((current) => ({ ...current, [player.id]: frames })));
    }
  };

  // Un toque muy rápido puede soltarse antes de que la pista empiece a escuchar el arrastre:
  // por eso el toque también se reconoce en la propia chapa.
  const endTap = (event, player) => {
    const current = dragRef.current;
    if (!current || current.moved || current.player.id !== player.id) return;
    dragRef.current = null;
    setDrag(null);
    setPicking(player);
  };

  // Alternativa con teclado: las flechas mueven la chapa y Suprimir la devuelve al banquillo.
  const handleTokenKey = (event, player) => {
    const steps = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (steps[event.key]) {
      event.preventDefault();
      const base = player.court ?? { x: 0.5, y: 0.75 };
      const [dx, dy] = steps[event.key];
      onMove(player, { x: clamp(base.x + dx * KEYBOARD_STEP), y: clamp(base.y + dy * KEYBOARD_STEP) });
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setPicking(player);
    } else if ((event.key === "Delete" || event.key === "Backspace") && player.court) {
      event.preventDefault();
      onMove(player, null);
    }
  };

  const onCourt = players.filter((player) => player.court);
  const onBench = players.filter((player) => !player.court);
  const moving = drag?.moved ? drag : null;
  // Dónde se dibuja cada uno en la pista inclinada: justo donde se ha puesto (se pueden juntar).
  const placed = onCourt.map((player) => {
    const at = projectCourt(player.court.x, player.court.y, layout.tilt);
    return { player, at, left: layout.cx + at.x * layout.w, top: layout.cy + at.y * layout.w };
  });
  const counter = (
    <span className="flex shrink-0 items-center gap-1">
      <span className="text-xs font-semibold text-ink-muted">
        <span className="font-score text-sm text-ink">{onCourt.length}</span> en pista
      </span>
      {canEdit && (
        <IconButton
          icon={Info}
          size="sm"
          label={helpOpen ? "Ocultar cómo se usa" : "Cómo se usa la pista"}
          aria-expanded={helpOpen}
          aria-controls="court-help"
          onClick={() => setHelpOpen((open) => !open)}
          className="-my-2 -mr-2"
        />
      )}
    </span>
  );
  const help = canEdit && (
    <p
      id="court-help"
      className={cx(
        "rounded-control bg-raised px-3 py-2 text-xs text-ink-muted",
        // En el móvil, un cartel encima de la pista (así no empuja nada ni hace que la pantalla se desplace).
        fit && "absolute inset-x-2 top-2 z-[400] shadow-card ring-1 ring-line",
        !helpOpen && "sr-only",
      )}
    >
      Arrastra a cada jugador a donde quieras. Se guarda solo, y si lo sacas de la pista vuelve al banquillo. Tócalo para cambiar su puesto.
      <span className="sr-only"> Con el teclado: flechas para mover, Intro para cambiar el puesto y Suprimir para devolverla al banquillo.</span>
    </p>
  );

  return (
    <section
      aria-labelledby="court-title"
      className={fit ? "flex h-full min-h-0 flex-col overflow-hidden pb-1" : "ui-card flex flex-col gap-3 rounded-card bg-card p-4 md:p-5"}
      data-testid="court-panel"
    >
      <div className={fit ? "flex min-h-0 flex-1 flex-col gap-2" : "contents"}>
      {/* En el móvil la pista empieza justo debajo de las pestañas: cuántos hay en pista y ⓘ van en el banquillo, y
          la leyenda y la ayuda, debajo de él. */}
      <div className={fit ? "sr-only" : "flex shrink-0 items-center justify-between gap-3"}>
        <h2 id="court-title" className="font-title text-lg leading-tight text-ink">Pista</h2>
        {!fit && counter}
      </div>
      {!fit && <PositionLegend players={players} />}
      {!fit && help}

      {/* La pista inclinada, tan grande como quepa (en el móvil, en el hueco que queda), con cada uno de pie en su sitio. */}
      <div className={fit ? "relative min-h-0 flex-1" : undefined}>
        {fit && help}
        <div
          ref={courtRef}
          data-testid="court"
          // isolate: el orden de los jugadores solo cuenta dentro de la pista, nunca por encima del menú.
          // force-dark: la pista, el banquillo y las gradas van siempre en oscuro (como la pizarra y el directo).
          className="force-dark relative isolate w-full overflow-x-clip"
          style={{ height: fit ? "100%" : layout.height }}
        >
          <div
            aria-hidden="true"
            className={cx("going-court absolute overflow-hidden rounded-inner shadow-[0_24px_40px_rgba(0,0,0,0.45)]", beach && "going-court-beach")}
            style={{
              width: layout.w,
              height: layout.w * LONG,
              left: layout.cx - layout.w / 2,
              top: layout.cy - (layout.w * LONG) / 2,
              transform: `perspective(${layout.w * DEPTH}px) rotateX(${layout.tilt}rad)`,
            }}
          >
            <CourtDrawing beach={beach} />
          </div>
          {placed.map(({ player, at, left, top }) => {
            const sprite = sprites[player.id];
            const layer = 1 + Math.round(player.court.y * 100);
            return (
              <div key={player.id}>
                {sprite && (
                  <span
                    aria-hidden="true"
                    className="absolute rounded-[50%] bg-black/40 blur-[2px]"
                    style={{ left, top, width: 30 * at.s, height: 10 * at.s, transform: "translate(-50%, -50%)", zIndex: layer }}
                  />
                )}
                <div
                  className="absolute"
                  style={{
                    left,
                    top,
                    zIndex: layer,
                    // Con personaje, los pies en su sitio; con chapa, el centro de la chapa.
                    // La figura se hace más grande o más pequeña por dentro (así su nombre no cambia de tamaño).
                    transform: sprite ? "translate(-50%, -100%)" : `translate(-50%, -22px) scale(${at.s})`,
                    transformOrigin: "50% 22px",
                  }}
                >
                  <Token
                    player={player}
                    sprite={sprite}
                    size={at.s * figure}
                    showName={false}
                    canEdit={canEdit}
                    hidden={moving?.player.id === player.id}
                    onPointerDown={startDrag}
                    onPointerUp={endTap}
                    onKeyDown={handleTokenKey}
                  />
                </div>
              </div>
            );
          })}
          {/* Los nombres, en su propia capa por encima de todos los personajes: así nunca los tapa el de delante. */}
          {placed.map(({ player, left, top }) =>
            sprites[player.id] && moving?.player.id !== player.id ? (
              <NameTag
                key={player.id}
                player={player}
                className="pointer-events-none absolute -translate-x-1/2"
                style={{ left, top: top + 2, zIndex: 300 }}
              />
            ) : null,
          )}
        </div>
      </div>

      {/* Banquillo: debajo de la pista; en el móvil, una fila que se desliza de lado. */}
      <div className={cx("force-dark mx-auto w-full shrink-0 rounded-card bg-raised text-ink", fit ? "px-3 pt-1.5" : "max-w-sm p-3")} data-testid="court-bench">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-baseline gap-1.5 font-title text-sm text-ink">
            Banquillo <span className="font-body text-xs font-semibold text-ink-muted">{onBench.length}</span>
          </h3>
          {fit && counter}
        </div>
        {onBench.length === 0 ? (
          <p className="mt-1 pb-1 text-sm text-ink-muted">Están todos en la pista.</p>
        ) : (
          <div className={fit ? "no-scrollbar -mx-3 flex gap-0.5 overflow-x-auto overscroll-contain px-3 pb-[1.4rem]" : "mt-2 flex flex-wrap gap-x-2 gap-y-7 pb-6"}>
            {onBench.map((player) => (
              <div key={player.id} className="flex shrink-0 justify-center" style={{ minWidth: sprites[player.id] ? (fit ? 60 : 76) : undefined }}>
                <Token
                  player={player}
                  sprite={sprites[player.id]}
                  size={fit ? 0.42 : 0.85}
                  canEdit={canEdit}
                  hidden={moving?.player.id === player.id}
                  onPointerDown={startDrag}
                  onPointerUp={endTap}
                  onKeyDown={handleTokenKey}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      </div>

      {/* Las gradas, solo en tableta y ordenador: en el móvil la pantalla no se desplaza. */}
      {!fit && <CourtStands family={family} />}

      {picking && (
        <PositionPicker
          player={picking}
          onClose={() => setPicking(null)}
          onPick={(position) => {
            setPicking(null);
            if (position !== picking.position) onChangePosition?.(picking, position);
          }}
        />
      )}

      {moving && (() => {
        const sprite = sprites[moving.player.id];
        if (!sprite) {
          return (
            <div aria-hidden="true" className="force-dark pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-[22px]" style={{ left: moving.x, top: moving.y - moving.lift }}>
              <Badge player={moving.player} lifted />
            </div>
          );
        }
        // Va andando: con sus posturas de la zancada si ya están (un paso cada 14 px), y si no, balanceándose.
        // Del tamaño que tendría en ese punto de la pista.
        const frames = steps[moving.player.id];
        const frame = frames ? frames[Math.floor(moving.travel / 14) % WALK_FRAMES] : sprite;
        const point = pointOnCourt(moving.x, moving.y - moving.lift);
        const scale = point ? projectCourt(point.u, point.v, layout.tilt).s : 1;
        return (
          <div
            aria-hidden="true"
            className="force-dark pointer-events-none fixed z-50"
            style={{ left: moving.x, top: moving.y - moving.lift, transform: "translate(-50%, -100%)" }}
          >
            <Figure player={moving.player} src={frame} size={scale * figure * 1.08} flip={frames ? moving.facing > 0 : false} walking={!frames} />
          </div>
        );
      })()}
    </section>
  );
}
