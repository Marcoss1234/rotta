import { useCallback, useEffect, useState } from "react";
import { Swords } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { challengeDuel, declineDuel, listDuels } from "@/app/api.js";
import Avatar from "@/app/components/Avatar.jsx";
import { Badge, Button, Card, CardHeader, EmptyState, Field, Notice, PageHeader, Select } from "@/app/ui/index.js";

// Duelos de saques en directo: retas a alguien del club, le llega un aviso y, cuando entráis los dos, jugáis a la vez
// (el juego está en DuelGame.jsx). Aquí: retar, los retos que te llegan y los últimos duelos.

const REFRESH_MS = 8000; // para ver enseguida si alguien te reta
const FINAL = { declined: "Rechazado", cancelled: "Retirado", expired: "Caducado", abandoned: "Sin terminar" };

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

export default function DuelsPage({ onAccessLost }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [rivalId, setRivalId] = useState("");
  const navigate = useNavigate();
  const play = (duel) => navigate(`/app/duelos/jugar/${duel.id}`);

  const load = useCallback(async () => {
    try {
      const data = await listDuels();
      // TEMP CPU TEST: Añadir CPU a la lista de rivales
      if (data && data.rivals) {
        data.rivals.push({ id: "cpu", name: "CPU (Entrenamiento)" });
      }
      setData(data);
      setError("");
    } catch (requestError) {
      if (requestError.status === 401) onAccessLost();
      setError(requestError.status === 403 ? "Los duelos son para jugadores y entrenadores." : requestError.message);
    }
  }, [onAccessLost]);

  useEffect(() => {
    load();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [load]);

  const challenge = async () => {
    if (!rivalId || busy) return;
    setBusy(true);
    setError("");
    try {
      const duel = await challengeDuel(rivalId);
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

  const rules = data?.rules;
  const invites = data?.invites ?? [];
  const open = [...(data?.playing ?? []), ...(data?.outgoing ?? [])];
  const recent = data?.recent ?? [];

  return (
    <div className="space-y-4">
      <PageHeader title="Duelos de saques" subtitle="1 contra 1 en directo contra alguien del club" />
      {error && <Notice tone="error">{error}</Notice>}

      {invites.length > 0 && (
        <Card as="section" aria-label="Te retan" className="space-y-1">
          <CardHeader title="Te retan" subtitle="Entra ya: te está esperando" />
          <ul className="divide-y divide-white/10">
            {invites.map((duel) => (
              <DuelRow key={duel.id} duel={duel} detail="Duelo en directo">
                <Button variant="quiet" size="sm" onClick={() => decline(duel)} disabled={busy}>
                  No
                </Button>
                <Button size="sm" onClick={() => play(duel)}>
                  Jugar
                </Button>
              </DuelRow>
            ))}
          </ul>
        </Card>
      )}

      <Card as="section" aria-label="Retar a alguien" className="space-y-3">
        <CardHeader
          title="Retar a alguien"
          subtitle={`Le llega un aviso y jugáis a la vez: uno saca dibujando la línea y el otro recibe. Gana el primero a ${rules?.points_to_win ?? 5}.`}
        />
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
        <div className="flex items-center gap-3">
          <Button onClick={challenge} disabled={!rivalId || busy} icon={Swords}>
            Retar
          </Button>
          {data && (
            <p className="text-xs text-ink-muted">
              +{rules.win_coins} coins al ganar · {data.coins_today}/{rules.daily_coins} hoy
            </p>
          )}
        </div>
      </Card>

      {open.length > 0 && (
        <Card as="section" aria-label="Abiertos" className="space-y-1">
          <CardHeader title="Abiertos" />
          <ul className="divide-y divide-white/10">
            {open.map((duel) => (
              <DuelRow key={duel.id} duel={duel} detail={duel.status === "playing" ? `En juego · ${duel.my_points}–${duel.their_points}` : "Esperando a que entre"}>
                <Button size="sm" onClick={() => play(duel)}>
                  {duel.status === "playing" ? "Volver" : "Entrar"}
                </Button>
              </DuelRow>
            ))}
          </ul>
        </Card>
      )}

      {recent.length > 0 && (
        <Card as="section" aria-label="Últimos duelos" className="space-y-1">
          <CardHeader title="Últimos duelos" />
          <ul className="divide-y divide-white/10">
            {recent.map((duel) =>
              duel.status === "finished" ? (
                <DuelRow key={duel.id} duel={duel} detail={`${duel.my_points}–${duel.their_points}${duel.coins ? ` · +${duel.coins} coins` : ""}`}>
                  <Badge>{duel.result === "won" ? "Ganado" : "Perdido"}</Badge>
                </DuelRow>
              ) : (
                <DuelRow key={duel.id} duel={duel} detail="Sin ganador">
                  <Badge>{FINAL[duel.status] ?? duel.status}</Badge>
                </DuelRow>
              ),
            )}
          </ul>
        </Card>
      )}

      {data && !invites.length && !open.length && !recent.length && <EmptyState>Aún no hay duelos. Reta a alguien del club y demostrad quién saca y recibe mejor.</EmptyState>}
    </div>
  );
}
