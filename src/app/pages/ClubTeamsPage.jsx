import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { ChevronRight, Plus, Swords, Trash2, Trophy, Users } from "lucide-react";
import { getClubStructure, saveClubStructure } from "@/app/api.js";
import { CardTitle } from "@/app/components/RankingVisuals.jsx";
import { CATEGORIES, GENDERS, WEEKDAY_SHORT, daysLabel, loadClubStructure, suggestedTeamName } from "@/app/teams.js";
import { Button, ChipGroup, Dialog, Field, Input, Notice, PageHeader, Select } from "@/app/ui/index.js";

// Equipos del club (D25): el responsable pone los suyos (categoría, sexo, letra, playa, horario) y los grupos del
// ranking con lo que ven los compañeros. Se guarda todo junto con «Guardar cambios» (PUT /api/club/structure).

const RESERVED = new Set(["general", "familia"]);
const VISIBILITY = [
  ["nada", "Nada: cada uno solo lo suyo"],
  ["podio", "Podio: los tres primeros, sin nota"],
  ["puesto", "Puesto: la lista, sin notas"],
  ["nota", "Nota: la lista con la nota global"],
];
const LETTERS = ["", "A", "B", "C", "D"];

const slug = (text) =>
  text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "equipo";

function uniqueId(base, taken) {
  let id = slug(base);
  if (RESERVED.has(id)) id = `${id}-equipo`;
  let candidate = id;
  for (let n = 2; taken.has(candidate); n += 1) candidate = `${id}-${n}`.slice(0, 40);
  return candidate;
}

const team = (category, gender, extra = {}) => ({ category, gender, letter: null, beach: false, best_of: 5, schedule: [{ days: [1, 3], start: null, end: null }], ...extra });

// Modelos para empezar rápido: luego se cambia lo que haga falta.
const TEMPLATES = [
  {
    id: "cantera",
    name: "Club de cantera",
    detail: "Escuela, alevín, infantil, cadete, juvenil y sénior",
    teams: [
      team("escuela", "mixto", { best_of: 3 }),
      ...["alevin", "infantil", "cadete", "juvenil", "senior"].flatMap((category) => [team(category, "femenino"), team(category, "masculino")]),
    ],
  },
  { id: "senior", name: "Solo sénior", detail: "Sénior femenino y masculino", teams: [team("senior", "femenino"), team("senior", "masculino")] },
  { id: "playa", name: "Vóley playa", detail: "Sénior femenino y masculino de playa", teams: [team("senior", "femenino", { beach: true }), team("senior", "masculino", { beach: true })] },
];

function withIds(newTeams, existing) {
  const taken = new Set(existing.map((item) => item.id));
  return newTeams.map((item) => {
    const name = item.name || suggestedTeamName(item);
    const id = uniqueId(name, taken);
    taken.add(id);
    return { match_phrase: null, ...item, id, name };
  });
}

function TeamDialog({ initial, onSave, onDelete, onClose }) {
  const id = useId();
  const [draft, setDraft] = useState(initial);
  // El nombre sigue a la categoría, el sexo y la letra mientras no se escriba uno a mano.
  const [customName, setCustomName] = useState(initial.name && initial.name !== suggestedTeamName(initial));
  const session = draft.schedule[0] ?? { days: [], start: null, end: null };
  const change = (patch) =>
    setDraft((current) => {
      const next = { ...current, ...patch };
      return customName || "name" in patch ? next : { ...next, name: suggestedTeamName(next) };
    });
  const changeSession = (patch) => change({ schedule: [{ ...session, ...patch }] });
  const timesOk = (!session.start && !session.end) || (session.start && session.end && session.end > session.start);
  const valid = draft.name.trim() && session.days.length > 0 && timesOk;

  return (
    <Dialog
      title={initial.id ? "Editar equipo" : "Nuevo equipo"}
      onClose={onClose}
      placement="auto"
      footer={
        <div className="flex w-full items-center gap-2">
          {onDelete && <Button variant="danger-quiet" icon={Trash2} onClick={onDelete}>Quitar</Button>}
          <Button className="ml-auto" variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button disabled={!valid} onClick={() => onSave({ ...draft, name: draft.name.trim() })}>Hecho</Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field id={`${id}-cat`} label="Categoría">
            <Select id={`${id}-cat`} value={draft.category ?? ""} onChange={(event) => change({ category: event.target.value || null })}>
              <option value="">Sin categoría</option>
              {CATEGORIES.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </Select>
          </Field>
          <Field id={`${id}-letter`} label="Letra" hint="Si hay varios">
            <Select id={`${id}-letter`} value={draft.letter ?? ""} onChange={(event) => change({ letter: event.target.value || null })}>
              {LETTERS.map((letter) => <option key={letter} value={letter}>{letter || "Ninguna"}</option>)}
            </Select>
          </Field>
        </div>
        <ChipGroup label="Sexo" value={draft.gender ?? ""} onChange={(gender) => change({ gender: gender || null })} options={[{ value: "", label: "Sin indicar" }, ...GENDERS.map(([value, text]) => ({ value, label: text }))]} />
        <Field id={`${id}-name`} label="Nombre" hint={customName ? "Escrito a mano" : "Sale solo; puedes cambiarlo"}>
          <Input
            id={`${id}-name`}
            value={draft.name}
            maxLength={60}
            onChange={(event) => {
              setCustomName(true);
              change({ name: event.target.value });
            }}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex min-h-11 items-center gap-2 text-sm font-semibold text-ink">
            <input type="checkbox" className="h-5 w-5 accent-[rgb(var(--c-club))]" checked={draft.beach} onChange={(event) => change({ beach: event.target.checked })} />
            Vóley playa
          </label>
          <Field id={`${id}-sets`} label="Partidos a">
            <Select id={`${id}-sets`} value={draft.best_of} onChange={(event) => change({ best_of: Number(event.target.value) })}>
              <option value={5}>3 sets ganados</option>
              <option value={3}>2 sets ganados</option>
            </Select>
          </Field>
        </div>
        <ChipGroup
          label="Días de entrenamiento"
          multiple
          value={session.days.map(String)}
          onChange={(days) => changeSession({ days: days.map(Number).sort() })}
          options={WEEKDAY_SHORT.map((day, index) => ({ value: String(index), label: day }))}
        />
        <div className="grid grid-cols-2 gap-3">
          <Field id={`${id}-start`} label="Empieza" optional>
            <Input id={`${id}-start`} type="time" value={session.start ?? ""} onChange={(event) => changeSession({ start: event.target.value || null })} />
          </Field>
          <Field id={`${id}-end`} label="Acaba" optional error={timesOk ? undefined : "Pon las dos horas, y que acabe después"}>
            <Input id={`${id}-end`} type="time" value={session.end ?? ""} onChange={(event) => changeSession({ end: event.target.value || null })} />
          </Field>
        </div>
      </div>
    </Dialog>
  );
}

function GroupCard({ group, teams, onChange, onDelete }) {
  const id = useId();
  return (
    <li className="space-y-3 rounded-inner bg-raised p-3">
      <div className="flex items-end gap-2">
        <Field id={`${id}-name`} label="Nombre del ranking" className="min-w-0 flex-1">
          <Input id={`${id}-name`} value={group.name} maxLength={60} onChange={(event) => onChange({ ...group, name: event.target.value })} />
        </Field>
        <Button variant="danger-quiet" icon={Trash2} aria-label={`Quitar el ranking ${group.name}`} title="Quitar" className="w-11 px-0" onClick={onDelete} />
      </div>
      <ChipGroup label="Equipos que se clasifican juntos" multiple value={group.teams} onChange={(chosen) => onChange({ ...group, teams: chosen })} options={teams.map((item) => ({ value: item.id, label: item.name }))} />
      <Field id={`${id}-month`} label="Premio del mes" hint="Por ejemplo: Jugadora del mes">
        <Input id={`${id}-month`} value={group.month_title} maxLength={40} onChange={(event) => onChange({ ...group, month_title: event.target.value })} />
      </Field>
      <Field id={`${id}-vis`} label="Qué ven los compañeros">
        <Select id={`${id}-vis`} value={group.ranking_visibility} onChange={(event) => onChange({ ...group, ranking_visibility: event.target.value })}>
          {VISIBILITY.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </Select>
      </Field>
    </li>
  );
}

export default function ClubTeamsPage({ onAccessLost }) {
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const handleError = useCallback((requestError) => {
    if (requestError.status === 401) return onAccessLost();
    setError(requestError.message);
  }, [onAccessLost]);

  useEffect(() => {
    getClubStructure()
      .then((data) => {
        setSaved(data);
        setDraft(data);
      })
      .catch(handleError);
  }, [handleError]);

  const dirty = useMemo(() => JSON.stringify(saved) !== JSON.stringify(draft), [saved, draft]);
  // Un club sin configurar tiene un solo equipo neutro («Primer equipo»): se le ofrecen los modelos.
  const fresh = draft && draft.teams.length === 1 && draft.teams[0].id === "equipo" && !draft.teams[0].category;

  const update = (patch) => {
    setDone("");
    setDraft((current) => ({ ...current, ...patch }));
  };

  const applyTemplate = (template) => {
    const kept = fresh ? [] : draft.teams;
    update({ teams: [...kept, ...withIds(template.teams, kept)] });
  };

  const saveTeam = (next) => {
    if (editing.index === null) update({ teams: [...draft.teams, ...withIds([next], draft.teams)] });
    else update({ teams: draft.teams.map((item, index) => (index === editing.index ? { ...item, ...next } : item)) });
    setEditing(null);
  };

  const deleteTeam = (index) => {
    const removed = draft.teams[index].id;
    update({
      teams: draft.teams.filter((_, position) => position !== index),
      groups: draft.groups.map((group) => ({ ...group, teams: group.teams.filter((item) => item !== removed) })).filter((group) => group.teams.length),
      shared_matches: draft.shared_matches.map((together) => together.filter((item) => item !== removed)).filter((together) => together.length > 1),
    });
    setEditing(null);
  };

  const addGroup = () => {
    const taken = new Set(draft.groups.map((group) => group.id));
    const first = draft.teams.find((item) => !draft.groups.some((group) => group.teams.includes(item.id))) ?? draft.teams[0];
    update({ groups: [...draft.groups, { id: uniqueId(first.name, taken), name: first.name, teams: [first.id], month_title: "Mejor del mes", ranking_visibility: "nada" }] });
  };

  const save = async () => {
    if (draft.teams.length === 0) return setError("El club necesita al menos un equipo");
    if (draft.groups.some((group) => !group.name.trim() || group.teams.length === 0 || !group.month_title.trim())) return setError("Cada ranking necesita un nombre, un premio del mes y al menos un equipo");
    const sharing = draft.shared_matches.flat();
    if (draft.shared_matches.some((together) => together.length < 2)) return setError("En los partidos compartidos elige al menos dos equipos (o quita esa fila)");
    if (new Set(sharing).size !== sharing.length) return setError("Un equipo solo puede estar en un grupo de partidos compartidos");
    setBusy(true);
    setError("");
    try {
      const data = await saveClubStructure(draft);
      setSaved(data);
      setDraft(data);
      await loadClubStructure();
      setDone("Guardado. Ya se ven los equipos nuevos en toda la app.");
    } catch (requestError) {
      handleError(requestError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 pb-20">
      <PageHeader title="Equipos del club" />
      {error && <Notice tone="error">{error}</Notice>}
      {done && <Notice tone="success">{done}</Notice>}
      {!draft && !error && <p role="status" className="text-ink-muted">Cargando…</p>}

      {draft && (fresh || draft.teams.length < 3) && (
        <section aria-labelledby="templates-title" className="ui-card space-y-3 rounded-card bg-card p-card">
          <h2 id="templates-title" className="font-title text-base text-ink">{fresh ? "Empieza con un modelo" : "Añadir de un modelo"}</h2>
          <ul className="grid gap-2 sm:grid-cols-3">
            {TEMPLATES.map((template) => (
              <li key={template.id}>
                <button type="button" onClick={() => applyTemplate(template)} className="flex min-h-14 w-full flex-col items-start rounded-inner bg-raised px-3 py-2 text-left ring-1 ring-line transition-ui hover:ring-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rotta-text">
                  <span className="text-sm font-semibold text-ink">{template.name}</span>
                  <span className="text-xs text-ink-muted">{template.detail}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {draft && (
        <section aria-labelledby="teams-title" className="ui-card space-y-3 rounded-card bg-card p-card">
          {/* Añadir va en la cabecera de la tarjeta, no en una franja propia. */}
          <div className="flex items-center justify-between gap-2">
            <CardTitle id="teams-title" icon={Users}>Equipos · {draft.teams.length}</CardTitle>
            <Button size="sm" icon={Plus} onClick={() => setEditing({ index: null, team: team(null, null, { name: "Equipo" }) })}>Añadir</Button>
          </div>
          <ul className="divide-y divide-line">
            {draft.teams.map((item, index) => (
              <li key={item.id}>
                <button type="button" onClick={() => setEditing({ index, team: item })} className="flex min-h-14 w-full items-center gap-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rotta-text">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-ink">{item.name}</span>
                    <span className="block truncate text-xs text-ink-muted">
                      {[item.beach ? "Playa" : null, daysLabel(item.schedule[0]?.days ?? []), item.schedule[0]?.start ? `${item.schedule[0].start}–${item.schedule[0].end}` : null].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-ink-muted" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {draft && (
        <section aria-labelledby="groups-title" className="ui-card space-y-3 rounded-card bg-card p-card">
          <CardTitle id="groups-title" icon={Trophy}>Rankings</CardTitle>
          <p className="text-sm text-ink-muted">Cada ranking junta los equipos que se clasifican juntos. Las notas de cada jugador solo las ven él y sus entrenadores.</p>
          {draft.groups.length > 0 && (
            <ul className="space-y-2">
              {draft.groups.map((group, index) => (
                <GroupCard
                  key={group.id}
                  group={group}
                  teams={draft.teams}
                  onChange={(next) => update({ groups: draft.groups.map((item, position) => (position === index ? next : item)) })}
                  onDelete={() => update({ groups: draft.groups.filter((_, position) => position !== index) })}
                />
              ))}
            </ul>
          )}
          <Button variant="secondary" size="sm" icon={Plus} onClick={addGroup}>Añadir ranking</Button>
        </section>
      )}

      {draft && draft.teams.length > 1 && (
        <section aria-labelledby="shared-title" className="ui-card space-y-3 rounded-card bg-card p-card">
          <CardTitle id="shared-title" icon={Swords}>Partidos compartidos</CardTitle>
          <p className="text-sm text-ink-muted">Equipos que entrenan por separado pero juegan los mismos partidos (por ejemplo, dos grupos de escuela).</p>
          {draft.shared_matches.length > 0 && (
            <ul className="space-y-2">
              {draft.shared_matches.map((together, index) => (
                <li key={index} className="flex items-start gap-2 rounded-inner bg-raised p-3">
                  <ChipGroup
                    className="min-w-0 flex-1"
                    label="Juegan juntos"
                    multiple
                    value={together}
                    onChange={(chosen) => update({ shared_matches: draft.shared_matches.map((item, position) => (position === index ? chosen : item)) })}
                    options={draft.teams.map((item) => ({ value: item.id, label: item.name }))}
                  />
                  <Button variant="danger-quiet" icon={Trash2} aria-label="Quitar" title="Quitar" className="w-11 shrink-0 px-0" onClick={() => update({ shared_matches: draft.shared_matches.filter((_, position) => position !== index) })} />
                </li>
              ))}
            </ul>
          )}
          <Button variant="secondary" size="sm" icon={Plus} onClick={() => update({ shared_matches: [...draft.shared_matches, []] })}>Añadir</Button>
        </section>
      )}

      {dirty && (
        <div className="fixed inset-x-0 bottom-20 z-30 flex justify-center px-gutter md:bottom-6">
          <Button busy={busy} busyLabel="Guardando…" onClick={save} className="shadow-card">Guardar cambios</Button>
        </div>
      )}

      {editing && (
        <TeamDialog
          initial={editing.team}
          onSave={saveTeam}
          onDelete={editing.index === null ? null : () => deleteTeam(editing.index)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
