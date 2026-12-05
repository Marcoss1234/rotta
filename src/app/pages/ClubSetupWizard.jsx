import { useEffect, useId, useState } from "react";
import { Copy, Plus, Share2, Trash2 } from "lucide-react";
import { getClubStructure, saveClubStructure, saveOnboarding } from "@/app/api.js";
import { AuthCard, AuthShell } from "@/app/components/auth/AuthShell.jsx";
import WizardSteps from "@/app/components/auth/WizardSteps.jsx";
import { TEMPLATES, team, withIds } from "@/app/clubTemplates.js";
import { inviteLink } from "@/app/invite.js";
import { WEEKDAY_SHORT, loadClubStructure } from "@/app/teams.js";
import { Button, ChipGroup, Field, Input, Notice, cx } from "@/app/ui/index.js";

// Pasos 3 y 4 del alta de un club (docs/alta-club-asistente.md): los equipos con su horario y las invitaciones.
// Se enseña al administrador de un club recién creado hasta que lo termina; por dónde va se guarda en el servidor
// (/api/club/onboarding), así que si cierra a medias, al volver sigue donde lo dejó.

const SINGLE = { id: "solo", name: "Un solo equipo", detail: "Todo el club es un equipo" };

// Un club sin configurar tiene un único equipo neutro («Primer equipo»): ese no cuenta como elegido.
const isFresh = (structure) => structure.teams.length === 1 && structure.teams[0].id === "equipo" && !structure.teams[0].category;

/** Los problemas de cada equipo (por posición): nombre, días de entreno y horas (las dos o ninguna). */
export function teamProblems(teams) {
  return teams.map((item) => {
    const session = item.schedule[0] ?? { days: [], start: null, end: null };
    const found = {};
    if (!item.name.trim()) found.name = "Ponle un nombre al equipo";
    if (session.days.length === 0) found.days = "Elige al menos un día de entrenamiento";
    const hasTimes = Boolean(session.start || session.end);
    if (hasTimes && (!session.start || !session.end || session.end <= session.start)) found.times = "Pon las dos horas, y que acabe después de empezar";
    return found;
  });
}

function TeamCard({ item, index, problems, canRemove, onChange, onRemove }) {
  const id = useId();
  const session = item.schedule[0] ?? { days: [], start: null, end: null };
  const changeSession = (patch) => onChange({ ...item, schedule: [{ ...session, ...patch }] });
  return (
    <li className="space-y-3 rounded-inner bg-raised p-3.5">
      <div className="flex items-end gap-2">
        <Field id={`${id}-name`} label={`Equipo ${index + 1}`} error={problems.name} className="min-w-0 flex-1">
          <Input id={`${id}-name`} value={item.name} maxLength={60} onChange={(event) => onChange({ ...item, name: event.target.value })} error={problems.name} />
        </Field>
        {canRemove && <Button variant="danger-quiet" icon={Trash2} aria-label={`Quitar ${item.name || "este equipo"}`} title="Quitar" className="w-11 px-0" onClick={onRemove} />}
      </div>
      <ChipGroup
        label="Días de entrenamiento"
        multiple
        value={session.days.map(String)}
        onChange={(days) => changeSession({ days: days.map(Number).sort() })}
        options={WEEKDAY_SHORT.map((day, position) => ({ value: String(position), label: day }))}
      />
      {problems.days && <p className="text-sm font-semibold text-danger-text">{problems.days}</p>}
      <div className="grid grid-cols-2 gap-3">
        <Field id={`${id}-start`} label="Empieza" optional>
          <Input id={`${id}-start`} type="time" value={session.start ?? ""} onChange={(event) => changeSession({ start: event.target.value || null })} />
        </Field>
        <Field id={`${id}-end`} label="Acaba" optional error={problems.times}>
          <Input id={`${id}-end`} type="time" value={session.end ?? ""} onChange={(event) => changeSession({ end: event.target.value || null })} error={problems.times} />
        </Field>
      </div>
    </li>
  );
}

function TeamsStep({ onSaved, onAccessLost }) {
  const [structure, setStructure] = useState(null);
  const [teams, setTeams] = useState(null); // null = todavía hay que elegir un modelo
  const [problems, setProblems] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getClubStructure()
      .then((data) => {
        setStructure(data);
        if (!isFresh(data)) setTeams(data.teams); // ya se guardaron (se interrumpió justo después): se pueden retocar
      })
      .catch((requestError) => (requestError.status === 401 ? onAccessLost() : setError(requestError.message)));
  }, [onAccessLost]);

  const choose = (template) => {
    setProblems(null);
    setTeams(template.id === "solo" ? withIds([team(null, null, { name: "Mi equipo" })], []) : withIds(template.teams, []));
  };
  const change = (index, next) => {
    setTeams((current) => current.map((item, position) => (position === index ? next : item)));
    setProblems(null);
  };
  const add = () => setTeams((current) => [...current, ...withIds([team(null, null, { name: `Equipo ${current.length + 1}` })], current)]);
  const remove = (index) => {
    setTeams((current) => current.filter((_, position) => position !== index));
    setProblems(null);
  };

  const save = async () => {
    const found = teamProblems(teams);
    setProblems(found);
    setError("");
    if (found.some((item) => Object.keys(item).length)) return;
    setBusy(true);
    try {
      const kept = new Set(teams.map((item) => item.id));
      // Los equipos se renombran con lo escrito (el código interno no cambia al guardar de nuevo).
      const saved = await saveClubStructure({
        ...structure,
        teams: teams.map((item) => ({ ...item, name: item.name.trim() })),
        groups: structure.groups.map((group) => ({ ...group, teams: group.teams.filter((id) => kept.has(id)) })).filter((group) => group.teams.length),
        shared_matches: structure.shared_matches.map((together) => together.filter((id) => kept.has(id))).filter((together) => together.length > 1),
      });
      await loadClubStructure();
      const progress = await saveOnboarding(4);
      onSaved(saved, progress);
    } catch (requestError) {
      setBusy(false);
      if (requestError.status === 401) onAccessLost();
      else setError(requestError.message);
    }
  };

  if (!structure && !error) return <p role="status" className="text-ink-muted">Cargando…</p>;

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <h1 tabIndex={-1} className="font-display text-2xl font-extrabold leading-tight text-ink focus:outline-none">Tus equipos</h1>
        <p className="text-sm text-ink-muted">
          {teams ? "Revisa el nombre de cada equipo y cuándo entrena. Si aún no sabes la hora, déjala vacía: se puede cambiar cuando quieras." : "Elige el que más se parezca a tu club. Luego cambias lo que haga falta."}
        </p>
      </header>
      {error && <Notice tone="error">{error}</Notice>}
      {structure && !teams && (
        <ul className="space-y-2">
          {[...TEMPLATES, SINGLE].map((template) => (
            <li key={template.id}>
              <button
                type="button"
                onClick={() => choose(template)}
                className={cx(
                  "flex min-h-14 w-full flex-col items-start rounded-card bg-raised px-4 py-2.5 text-left ring-1 ring-line transition-ui",
                  "hover:ring-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rotta-text",
                )}
              >
                <span className="font-semibold text-ink">{template.name}</span>
                <span className="text-sm text-ink-muted">{template.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {teams && (
        <>
          <ul className="space-y-3">
            {teams.map((item, index) => (
              <TeamCard key={item.id} item={item} index={index} problems={problems?.[index] ?? {}} canRemove={teams.length > 1} onChange={(next) => change(index, next)} onRemove={() => remove(index)} />
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" icon={Plus} onClick={add}>Añadir equipo</Button>
            {isFresh(structure) && <Button variant="quiet" size="sm" onClick={() => setTeams(null)}>Elegir otro modelo</Button>}
          </div>
          {problems?.some((item) => Object.keys(item).length) && <Notice tone="error">Revisa los equipos marcados.</Notice>}
          <Button size="lg" block busy={busy} busyLabel="Guardando…" onClick={save}>Guardar y seguir</Button>
        </>
      )}
    </div>
  );
}

function InviteRow({ item }) {
  const link = inviteLink(item.id);
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const share = () => navigator.share({ title: `Únete a ${item.name}`, text: `Entra en la app del club con este enlace (${item.name}):`, url: link }).catch(() => {});
  return (
    <li className="space-y-2 rounded-inner bg-raised p-3.5">
      <p className="font-semibold text-ink">{item.name}</p>
      <p className="break-all text-xs text-ink-muted" data-testid={`invite-link-${item.id}`}>{link}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" icon={Copy} onClick={copy} aria-label={`Copiar enlace de ${item.name}`}>{copied ? "Copiado" : "Copiar enlace"}</Button>
        {canShare && <Button size="sm" icon={Share2} onClick={share} aria-label={`Compartir enlace de ${item.name}`}>Compartir</Button>}
      </div>
    </li>
  );
}

function InviteStep({ onBack, onFinished, onAccessLost }) {
  const [teams, setTeams] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getClubStructure()
      .then((data) => setTeams(data.teams))
      .catch((requestError) => (requestError.status === 401 ? onAccessLost() : setError(requestError.message)));
  }, [onAccessLost]);

  const finish = async () => {
    setBusy(true);
    setError("");
    try {
      onFinished(await saveOnboarding(4, true));
    } catch (requestError) {
      setBusy(false);
      if (requestError.status === 401) onAccessLost();
      else setError(requestError.message);
    }
  };

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <h1 tabIndex={-1} className="font-display text-2xl font-extrabold leading-tight text-ink focus:outline-none">Invita a tu gente</h1>
        <p className="text-sm text-ink-muted">
          Manda a cada equipo su enlace por WhatsApp o donde quieras. Quien entre pedirá acceso a ese equipo y tú lo aceptas en Solicitudes: nadie entra solo.
          Puedes saltarte este paso y hacerlo luego desde «Equipos del club».
        </p>
      </header>
      {error && <Notice tone="error">{error}</Notice>}
      {!teams && !error && <p role="status" className="text-ink-muted">Cargando…</p>}
      {teams && <ul className="space-y-3">{teams.map((item) => <InviteRow key={item.id} item={item} />)}</ul>}
      <div className="flex gap-2">
        <Button variant="secondary" size="lg" disabled={busy} onClick={onBack}>Atrás</Button>
        <Button size="lg" className="flex-1" busy={busy} busyLabel="Terminando…" disabled={!teams} onClick={finish}>Terminar</Button>
      </div>
    </div>
  );
}

/** El asistente de alta (pasos 3 y 4). `onboarding`: lo guardado en el servidor; `onProgress` recibe el nuevo estado. */
export default function ClubSetupWizard({ onboarding, onProgress, onAccessLost }) {
  const [step, setStep] = useState(onboarding.step === 4 ? 4 : 3);
  return (
    <AuthShell compact>
      <AuthCard>
        <WizardSteps current={step} />
        {step === 3 ? (
          <TeamsStep
            onAccessLost={onAccessLost}
            onSaved={(_structure, progress) => {
              onProgress(progress);
              setStep(4);
            }}
          />
        ) : (
          <InviteStep onAccessLost={onAccessLost} onBack={() => setStep(3)} onFinished={onProgress} />
        )}
      </AuthCard>
    </AuthShell>
  );
}
