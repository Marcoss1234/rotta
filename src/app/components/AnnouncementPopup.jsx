import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button, Dialog } from "@/app/ui/index.js";
import { lookFromSeed, normalizeLook } from "@/app/character/looks.js";
import { isFemaleTeam } from "@/app/teams.js";
import { speak, stopSpeaking, subscribeSpeaking } from "@/app/speech.js";
import useTyped from "@/app/useTyped.js";

const AvatarStage = lazy(() => import("@/app/character/AvatarStage.jsx"));

function canDraw3D() {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(window.WebGLRenderingContext && (canvas.getContext("webgl2") || canvas.getContext("webgl")));
  } catch {
    return false;
  }
}

// «Hoy, 19:20», «ayer» o el día: cuándo lo escribió.
function whenText(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86400000);
  const hour = date.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  if (days <= 0) return `Hoy, ${hour}`;
  if (days === 1) return `Ayer, ${hour}`;
  return date.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
}

// Un mensaje del entrenador: sale su personaje «diciéndolo» (con voz si la tienes activada). Se cierra con la X o con
// «Cerrar», y entonces no vuelve a salirte; con «Otra vez» lo repite.
export default function AnnouncementPopup({ announcement, onClose }) {
  const { author, text, team_id: teamId } = announcement;
  const with3D = useMemo(canDraw3D, []);
  const calm = useMemo(() => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false, []);
  const look = useMemo(() => normalizeLook(author.character) ?? lookFromSeed(author.id, isFemaleTeam(teamId)), [author, teamId]);
  const [voiceSpeaking, setVoiceSpeaking] = useState(false);
  useEffect(() => subscribeSpeaking(setVoiceSpeaking), []);
  useEffect(() => stopSpeaking, []);

  const [typed, replay] = useTyped(text, { instant: calm, speed: 22, key: announcement.id, onStart: () => speak(text) });
  const speaking = typed.length < text.length || voiceSpeaking;
  const firstName = author.name.split(" ")[0];

  return (
    <Dialog
      title={`Mensaje de ${firstName}`}
      description={`${announcement.team_name}${whenText(announcement.created_at) ? ` · ${whenText(announcement.created_at)}` : ""}`}
      onClose={onClose}
      placement="auto"
      media={
        with3D ? (
          <div className="relative -mx-5 -mt-1 mb-3 h-48 overflow-hidden rounded-card bg-raised md:-mx-6" data-testid="announcement-stage">
            <span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 -z-0 h-56 w-56 -translate-x-1/2 -translate-y-1/2 rounded-full bg-club/30 blur-3xl" />
            <Suspense fallback={null}>
              <AvatarStage look={look} name={firstName} heightCm={author.height_cm ?? null} focus="busto" speaking={speaking} />
            </Suspense>
          </div>
        ) : null
      }
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" icon={RotateCcw} onClick={replay}>
            Otra vez
          </Button>
          <Button onClick={onClose}>Cerrar</Button>
        </div>
      }
    >
      {/* El texto entero, invisible, reserva el alto para que el recuadro no salte mientras se escribe. */}
      <div className="rounded-2xl bg-raised px-4 py-3 text-base font-medium text-ink">
        <span className="sr-only" role="status">{text}</span>
        <span aria-hidden="true" className="grid">
          <span className="invisible col-start-1 row-start-1 whitespace-pre-line">{text}</span>
          <span className="col-start-1 row-start-1 whitespace-pre-line">{typed}</span>
        </span>
      </div>
    </Dialog>
  );
}
