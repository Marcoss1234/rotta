import { useCallback, useEffect, useState } from "react";
import { Swords } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { challengeDuel, declineDuel, listDuels } from "@/app/api.js";
import { ARCADE_CHOICES, PULL_CHOICES, challengeSim, loadSimChoice, saveSimChoice } from "@/app/serveConfig.js";
import Avatar from "@/app/components/Avatar.jsx";
import DuelSummary from "@/app/components/DuelSummary.jsx";
import { Badge, Button, Card, CardHeader, EmptyState, Field, Notice, PageHeader, Select } from "@/app/ui/index.js";

// Duelos de saques: saque contra recepción en tres turnos (reta → recibe y saca → recibe). Las reglas y el juego están
// en DuelGame.jsx; aquí se ve lo que te toca, a lo que esperas y lo ya terminado.

const TODO_TEXT = {
  serve: "Haz tus 5 saques",
  "receive+serve": "Recibe sus 5 saques y haz los tuyos",
  receive: "Recibe sus 5 saques",
};
const hoursLeft = (duel) => Math.max(1, Math.round((new Date(duel.expires_at).getTime() - Date.now()) / 3600000));
const FINAL = { declined: "Rechazado", expired: "Caducado" };

function DuelRow({ duel, children, detail }) {
  return (
    <li className="flex items-center gap-3 py-2.5">
      <Avatar name={duel.opponent.name} className="h-10 w-10 text-sm" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold text-ink">{duel.opponent.name}</p>
        <p className="text-xs text-ink-muted">{detail}</p>
      </div>
      {children}
    </li>
  );
}

export default function DuelsPage({ user, onAccessLost }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [rivalId, setRivalId] = useState("");
  const navigate = useNavigate();
  const play = (duel) => navigate(`/app/duelos/jugar/${duel.id}`);

  const load = useCallback(async () => {
    try {
      setData(await listDuels());
      setError("");
    } catch (requestError) {
      if (requestError.status === 401) onAccessLost();
      setError(requestError.status === 403 ? "Los duelos son para jugadores y entrenadores." : requestError.message);
    }
  }, [onAccessLost]);

  useEffect(() => {
    load();
  }, [load]);

  const [simChoice, setSimChoice] = useState(() => loadSimChoice());
  const changeSim = (patch) => setSimChoice((current) => saveSimChoice({ ...current, ...patch }));

  const challenge = async () => {
    if (!rivalId || busy) return;
    setBusy(true);
    setError("");
    try {
      const duel = await challengeDuel(rivalId, challengeSim(simChoice));
      setRivalId("");
      play(duel);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const decline = async (duel) => {
    setBusy(true);
    try {
      await declineDuel(duel.id);
      await load();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusy(false);
    }
  };

  const duels = data?.duels ?? [];
  const mine = duels.filter((duel) => duel.my_turn);
  const waiting = duels.filter((duel) => duel.status === "pending" && !duel.my_turn);
  const done = duels.filter((duel) => duel.status !== "pending");

  return (
    <div className="space-y-4">
      <PageHeader title="Duelos de saques" subtitle="Saca y recibe contra alguien del club" />
      {error && <Notice tone="error">{error}</Notice>}

      <Card as="section" aria-label="Retar a alguien" className="space-y-3">
        <CardHeader title="Retar a alguien" subtitle="Tú sacas primero; luego él recibe y saca; al final recibes tú. Ganas con más puntos." />
        <Field id="duel-rival" label="Contra quién">
          <Select id="duel-rival" value={rivalId} onChange={(event) => setRivalId(event.target.value)}>
            <option value="">Elige a alguien…</option>
            {(data?.rivals ?? []).map((rival) => (
              <option key={rival.id} value={rival.id}>
                {rival.name}
              </option>
            ))}
          </Select>
        </Field>
        <details className="rounded-2xl bg-white/5 px-3 py-2 text-sm" data-testid="sim-panel">
          <summary className="cursor-pointer font-semibold text-ink">Pruebas del saque</summary>
          <div className="mt-3 space-y-3">
            <p className="text-xs text-ink-muted">Lo que elijas se guarda en este móvil y vale para los duelos que lances ahora (el rival ve lo mismo). Los duelos ya empezados no cambian.</p>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={simChoice.on === true} onChange={(event) => changeSim({ on: event.target.checked })} />
              <span>Física nueva del balón (efectos y flotante de verdad)</span>
            </label>
            <Field id="sim-depth" label="Lo lejos que cae depende de">
              <Select id="sim-depth" value={simChoice.depth ?? "length"} onChange={(event) => changeSim({ depth: event.target.value })}>
                <option value="length">El largo del trazo</option>
                <option value="speed">La velocidad del dedo (como antes)</option>
              </Select>
            </Field>
            <Field id="sim-pull" label="Corrección hacia donde dibujas">
              <Select id="sim-pull" value={String(simChoice.pull ?? 0.6)} onChange={(event) => changeSim({ pull: Number(event.target.value) })}>
                {PULL_CHOICES.map((value) => (
                  <option key={value} value={value}>{Math.round(value * 100)} %</option>
                ))}
              </Select>
            </Field>
            <Field id="sim-arcade" label="Exageración de los efectos">
              <Select id="sim-arcade" value={String(simChoice.arcade ?? 1.4)} onChange={(event) => changeSim({ arcade: Number(event.target.value) })}>
                {ARCADE_CHOICES.map((value) => (
                  <option key={value} value={value}>x{value}</option>
                ))}
              </Select>
            </Field>
          </div>
        </details>
        <div className="flex items-center gap-3">
          <Button onClick={challenge} disabled={!rivalId || busy || data?.challenges_left === 0} icon={Swords}>
            Retar y sacar
          </Button>
          {data && (
            <p className="text-xs text-ink-muted">
              {data.challenges_left <= 50 ? `Te quedan ${data.challenges_left} retos hoy · ` : ""}
              {data.coins_today}/{data.rules.daily_coins} coins de duelos hoy
            </p>
          )}
        </div>
      </Card>

      {data && mine.length > 0 && (
        <Card as="section" aria-label="Te toca" className="space-y-1">
          <CardHeader title="Te toca" />
          <ul className="divide-y divide-white/10">
            {mine.map((duel) => (
              <DuelRow key={duel.id} duel={duel} detail={`${TODO_TEXT[duel.todo]} · ${hoursLeft(duel)} h`}>
                {!duel.challenged_by_me && duel.turn === 2 && (
                  <Button variant="quiet" size="sm" onClick={() => decline(duel)} disabled={busy}>
                    Rechazar
                  </Button>
                )}
                <Button size="sm" onClick={() => play(duel)}>
                  Jugar
                </Button>
              </DuelRow>
            ))}
          </ul>
        </Card>
      )}

      {data && waiting.length > 0 && (
        <Card as="section" aria-label="Esperando" className="space-y-1">
          <CardHeader title="Esperando al otro" />
          <ul className="divide-y divide-white/10">
            {waiting.map((duel) => (
              <DuelRow key={duel.id} duel={duel} detail={`Le toca a ${duel.opponent.name} · le quedan ${hoursLeft(duel)} h`}>
                <Badge>Esperando</Badge>
              </DuelRow>
            ))}
          </ul>
        </Card>
      )}

      {data && done.length > 0 && (
        <Card as="section" aria-label="Terminados" className="space-y-1">
          <CardHeader title="Terminados" />
          <ul className="divide-y divide-white/10">
            {done.map((duel) =>
              duel.status === "finished" ? (
                <li key={duel.id} className="py-3">
                  <p className="mb-1.5 text-sm font-semibold text-ink">Contra {duel.opponent.name}</p>
                  <DuelSummary duel={duel} />
                </li>
              ) : (
                <DuelRow key={duel.id} duel={duel} detail="Sin ganador">
                  <Badge>{FINAL[duel.status] ?? duel.status}</Badge>
                </DuelRow>
              ),
            )}
          </ul>
        </Card>
      )}

      {data && duels.length === 0 && <EmptyState>Aún no hay duelos. Reta a alguien del club y demuestra quién saca y recibe mejor.</EmptyState>}

    </div>
  );
}
