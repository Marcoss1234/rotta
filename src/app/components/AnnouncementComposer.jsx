import { useEffect, useMemo, useState } from "react";
import { Eye, Send, Trash2 } from "lucide-react";
import { deleteAnnouncement, listSentAnnouncements, sendAnnouncement } from "@/app/api.js";
import AnnouncementPopup from "@/app/components/AnnouncementPopup.jsx";
import { Button, Dialog, Field, IconButton, Notice, Select, Textarea } from "@/app/ui/index.js";

const MAX_LENGTH = 280;

// Cuándo se envió: «hoy 19:20», «ayer»…
function sentText(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86400000);
  const hour = date.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  if (days <= 0) return `hoy ${hour}`;
  if (days === 1) return `ayer ${hour}`;
  return date.toLocaleDateString("es-ES", { day: "numeric", month: "short" });
}

// Mensaje al equipo: el texto le sale a cada persona del equipo en el Inicio, con tu personaje «diciéndolo».
export default function AnnouncementComposer({ user, teams, defaultTeamId, onClose, onAccessLost }) {
  // Un entrenador escribe a sus equipos; el administrador, a cualquiera.
  const allowed = useMemo(() => {
    if (user.role === "admin") return teams;
    const mine = new Set([user.team_id, ...(user.coached_team_ids ?? [])]);
    return teams.filter((team) => mine.has(team.id));
  }, [teams, user]);
  const [teamId, setTeamId] = useState(() => (allowed.some((team) => team.id === defaultTeamId) ? defaultTeamId : allowed[0]?.id ?? ""));
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [sent, setSent] = useState(null);
  // El enviado que se está viendo, con la misma ventana que le sale al equipo.
  const [preview, setPreview] = useState(null);

  const handle = (requestError) => {
    if (requestError.status === 401 || requestError.status === 403) onAccessLost?.();
    setError(requestError.message);
  };
  const loadSent = () => listSentAnnouncements().then(setSent).catch(() => setSent([]));
  useEffect(() => {
    loadSent();
  }, []);

  const submit = async (event) => {
    event.preventDefault();
    if (!text.trim() || !teamId) return;
    setBusy(true);
    setError("");
    setDone(false);
    try {
      await sendAnnouncement(teamId, text.trim());
      setText("");
      setDone(true);
      loadSent();
    } catch (requestError) {
      handle(requestError);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id) => {
    try {
      await deleteAnnouncement(id);
      setSent((list) => list.filter((item) => item.id !== id));
    } catch (requestError) {
      handle(requestError);
    }
  };
  const shortName = (id) => teams.find((team) => team.id === id)?.name.replace(/^Club /, "") ?? "";

  return (
    <Dialog
      title="Mensaje al equipo"
      description="Le sale a cada persona del equipo al entrar, con tu personaje diciéndolo."
      onClose={onClose}
      busy={busy}
      placement="auto"
    >
      <form onSubmit={submit} className="space-y-4">
        {allowed.length > 1 && (
          <Field id="announcement-team" label="Para quién">
            <Select id="announcement-team" value={teamId} onChange={(event) => setTeamId(event.target.value)}>
              {allowed.map((team) => (
                <option key={team.id} value={team.id}>{team.name}</option>
              ))}
            </Select>
          </Field>
        )}
        {allowed.length === 1 && <p className="text-sm font-semibold text-ink">Para: {allowed[0].name}</p>}
        <Field id="announcement-text" label="Mensaje" hint={`${text.length}/${MAX_LENGTH}`}>
          <Textarea id="announcement-text" rows={4} maxLength={MAX_LENGTH} value={text} onChange={(event) => setText(event.target.value)} placeholder="Por ejemplo: mañana traed el uniforme blanco" />
        </Field>
        {error && <Notice tone="error" inline>{error}</Notice>}
        {done && <p role="status" className="text-sm font-semibold text-ink">¡Enviado! Les saldrá cuando abran la app.</p>}
        <Button type="submit" icon={Send} busy={busy} busyLabel="Enviando…" disabled={!text.trim() || !teamId} block>
          Enviar mensaje
        </Button>
      </form>

      {sent && sent.length > 0 && (
        <section aria-label="Enviados" className="mt-6 space-y-2">
          <h3 className="text-sm font-bold text-ink">Enviados</h3>
          <ul className="space-y-1.5">
            {sent.map((item) => (
              <li key={item.id} className="flex items-start gap-2 rounded-control bg-raised px-3 py-2">
                <button
                  type="button"
                  onClick={() => setPreview(item)}
                  aria-label={`Ver cómo lo ve el equipo: ${item.text}`}
                  className="min-w-0 flex-1 rounded-control text-left transition-ui hover:bg-ink/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rotta-text"
                >
                  <span className="block break-words text-sm text-ink">{item.text}</span>
                  <span className="flex items-center gap-1 text-xs text-ink-muted">
                    <Eye aria-hidden="true" className="h-3.5 w-3.5" />
                    {shortName(item.team_id)} · {sentText(item.created_at)} · Toca para verlo
                  </span>
                </button>
                <IconButton icon={Trash2} label="Retirar este mensaje" size="sm" onClick={() => remove(item.id)} />
              </li>
            ))}
          </ul>
          <p className="text-xs text-ink-muted">Toca uno para ver cómo le sale al equipo. Si lo retiras, a quien aún no lo haya visto ya no le saldrá.</p>
        </section>
      )}
      {preview && <AnnouncementPopup announcement={preview} onClose={() => setPreview(null)} />}
    </Dialog>
  );
}
