import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronRight, X } from "lucide-react";
import { getClubStructure, listUsers, saveOnboarding } from "@/app/api.js";
import InviteRow from "@/app/components/InviteRow.jsx";
import { useClubIdentity } from "@/app/clubIdentity.js";
import { isNeutralStructure } from "@/app/teams.js";
import { Button, Dialog, cx } from "@/app/ui/index.js";

// La lista de inicio de un club recién creado (primera tarjeta de Inicio del administrador, docs/alta-club-asistente.md).
// Se marca sola con los datos reales del club. Se cierra con la X o, sola, al completarla. Los clubs que no pasaron por el
// asistente de alta no la tienen (no hay `onboarding` en su servidor).

const plural = (count, one, many) => (count === 1 ? one : many.replace("{n}", count));

/** Los cinco pasos y si están hechos, a partir de los datos reales. Se exporta para probarlo aparte. */
export function checklistSteps({ structure, users, hasCrest, inviteShared, userId }) {
  const teams = structure.teams;
  const withoutTimes = teams.filter((team) => !team.schedule.some((session) => session.start && session.end));
  const approved = users.filter((user) => user.status === "approved");
  // Copiar o compartir un enlace solo prepara la invitación: no sabemos si ha llegado a alguien. Con otra persona ya
  // registrada (o con solicitud), sí hay gente dentro.
  const othersJoined = users.some((user) => user.id !== userId);
  const withoutCoach = teams.filter((team) => !approved.some((user) => (user.role === "entrenador" || user.role === "admin") && user.coached_team_ids?.includes(team.id)));
  return [
    {
      id: "crest",
      title: "Nombre y escudo del club",
      done: hasCrest,
      detail: hasCrest ? "Ya lo tiene" : "El nombre ya está; falta el escudo",
      action: { to: "/app/perfil", label: "Poner el escudo" },
    },
    {
      id: "teams",
      title: "Equipos creados",
      done: !isNeutralStructure(structure),
      detail: isNeutralStructure(structure) ? "Todavía no has elegido tus equipos" : `${teams.length} ${plural(teams.length, "equipo", "equipos")}`,
      action: { to: "/app/equipos", label: "Ver equipos" },
    },
    {
      id: "schedule",
      title: "Horario de cada equipo",
      done: withoutTimes.length === 0,
      detail: withoutTimes.length === 0 ? "Todos tienen hora" : plural(withoutTimes.length, "Falta la hora de 1 equipo", "Falta la hora de {n} equipos"),
      action: { to: "/app/equipos", label: "Poner horarios" },
    },
    {
      id: "coaches",
      title: "Entrenadores en sus equipos",
      done: withoutCoach.length === 0,
      detail: withoutCoach.length === 0 ? "Todos tienen entrenador" : plural(withoutCoach.length, "1 equipo sin entrenador", "{n} equipos sin entrenador"),
      action: { to: "/app/usuarios", label: "Asignar" },
    },
    {
      id: "invite",
      title: "Invitaciones preparadas",
      done: inviteShared || othersJoined,
      detail: othersJoined
        ? "Ya hay gente con cuenta o con solicitud"
        : inviteShared
          ? "Enlaces copiados o compartidos; aún no ha entrado nadie"
          : "Aún no has copiado ni compartido ningún enlace",
      action: { dialog: "invite", label: "Compartir enlaces" },
    },
  ];
}

function StepRow({ step, onOpen }) {
  const action = step.action;
  const buttonClass = "inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-3 text-sm font-bold text-club-ui transition-ui hover:bg-club-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rotta-text";
  return (
    <li className="flex items-center gap-3 py-1.5" data-testid={`checklist-${step.id}`} data-done={step.done}>
      <span
        aria-hidden="true"
        className={cx("flex h-7 w-7 shrink-0 items-center justify-center rounded-full ring-1", step.done ? "bg-voy text-snow ring-voy" : "bg-raised text-transparent ring-control")}
      >
        <Check className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cx("block text-sm font-bold", step.done ? "text-ink-muted line-through decoration-1" : "text-ink")}>
          {step.title}
          <span className="sr-only">{step.done ? " (hecho)" : " (pendiente)"}</span>
        </span>
        <span className="block text-xs text-ink-muted">{step.detail}</span>
      </span>
      {!step.done &&
        (action.to ? (
          <Link to={action.to} className={buttonClass}>
            {action.label}
            <ChevronRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        ) : (
          <button type="button" onClick={() => onOpen(action.dialog)} className={buttonClass}>
            {action.label}
            <ChevronRight aria-hidden="true" className="h-4 w-4" />
          </button>
        ))}
    </li>
  );
}

// reopened: el administrador la abre otra vez desde Inicio (ya cerrada o completada): no se cierra sola, se queda
// aunque esté completa, y la X solo la esconde (onDismiss), sin tocar lo guardado en el servidor.
export default function StartChecklist({ userId, onboarding, onChange, onAccessLost, reopened = false, onDismiss = () => {} }) {
  const club = useClubIdentity();
  const [data, setData] = useState(null);
  const [inviting, setInviting] = useState(false);
  const closing = useRef(false);

  const fail = (error) => {
    if (error.status === 401) onAccessLost?.();
  };

  useEffect(() => {
    let cancelled = false;
    Promise.all([getClubStructure(), listUsers()])
      .then(([structure, users]) => !cancelled && setData({ structure, users }))
      .catch(fail);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const steps = useMemo(
    () => (data ? checklistSteps({ ...data, hasCrest: Boolean(club.custom?.crest), inviteShared: onboarding.invite_shared, userId }) : null),
    [data, club.custom?.crest, onboarding.invite_shared, userId],
  );

  const close = () => {
    if (reopened) return onDismiss();
    if (closing.current) return;
    closing.current = true;
    saveOnboarding({ checklist_closed: true })
      .then(onChange)
      .catch((error) => {
        closing.current = false;
        fail(error);
      });
  };

  const done = steps?.filter((step) => step.done).length ?? 0;
  // Completada: se cierra sola y no vuelve.
  useEffect(() => {
    if (!reopened && steps && done === steps.length) close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [steps, done]);

  if (!steps || (!reopened && done === steps.length)) return null;
  const complete = done === steps.length;

  return (
    <section aria-labelledby="checklist-title" data-testid="start-checklist" className="rounded-3xl bg-card p-4 shadow-card ring-1 ring-line sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id="checklist-title" className="font-display text-lg font-extrabold text-ink">Pon en marcha tu club</h2>
          <p className="text-sm text-ink-muted">{complete ? "Todo listo: " : ""}{done} de {steps.length} pasos hechos</p>
        </div>
        <button
          type="button"
          onClick={close}
          aria-label="Cerrar la lista de inicio"
          title="Cerrar"
          className="-mr-2 -mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-muted transition-ui hover:bg-raised hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rotta-text"
        >
          <X aria-hidden="true" className="h-5 w-5" />
        </button>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line" role="progressbar" aria-label="Pasos hechos" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done}>
        <div className="h-full rounded-full bg-club transition-all" style={{ width: `${(done / steps.length) * 100}%` }} />
      </div>
      <ul className="mt-2 divide-y divide-line">
        {steps.map((step) => (
          <StepRow key={step.id} step={step} onOpen={() => setInviting(true)} />
        ))}
      </ul>
      {inviting && (
        <Dialog
          title="Invita a tu gente"
          description="Manda a cada equipo su enlace. Quien entre pedirá acceso a ese equipo y tú lo aceptas en Solicitudes: nadie entra solo."
          onClose={() => setInviting(false)}
          placement="auto"
          footer={<Button variant="secondary" onClick={() => setInviting(false)}>Cerrar</Button>}
        >
          <ul className="space-y-3">
            {data.structure.teams.map((item) => (
              <InviteRow
                key={item.id}
                item={item}
                onShared={() => saveOnboarding({ invite_shared: true }).then(onChange).catch(fail)}
              />
            ))}
          </ul>
        </Dialog>
      )}
    </section>
  );
}
