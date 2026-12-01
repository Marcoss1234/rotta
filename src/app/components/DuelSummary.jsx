import { RECEIVE_POINTS, FAULT_POINTS } from "@/app/duels.js";
import { cx } from "@/app/ui/index.js";

// El resultado de un duelo terminado: quién ganó y de dónde salen los puntos de cada uno.
const HEADLINE = { won: "¡Has ganado!", lost: "Has perdido", tie: "Empate" };

function Column({ title, stats, highlight }) {
  const rows = [
    ["Saques sin recibir", `${stats.aces}`, `+${stats.ace_points}`],
    ["Recepciones", `${stats.received}`, `+${stats.received * RECEIVE_POINTS}`],
    ["Saques del rival fuera", `${stats.faults_forced}`, `+${stats.faults_forced * FAULT_POINTS}`],
  ];
  return (
    <div className={cx("rounded-2xl p-3 ring-1", highlight ? "bg-club/15 ring-club/50" : "bg-white/5 ring-white/10")}>
      <p className="truncate text-xs font-semibold text-ink-muted">{title}</p>
      <p className="font-score text-3xl leading-tight text-ink">{stats.score}</p>
      <dl className="mt-1 space-y-0.5 text-xs">
        {rows.map(([label, count, points]) => (
          <div key={label} className="flex items-baseline justify-between gap-2">
            <dt className="text-ink-muted">
              {label} <span className="font-score text-ink">{count}</span>
            </dt>
            <dd className="font-score text-ink">{points}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export default function DuelSummary({ duel }) {
  if (!duel.mine || !duel.theirs) return null;
  return (
    <div className="space-y-2">
      <p className="font-title text-xl text-ink">
        {HEADLINE[duel.result]} <span className="font-score">{duel.mine.score} – {duel.theirs.score}</span>
      </p>
      <div className="grid grid-cols-2 gap-2 text-left">
        <Column title="Tú" stats={duel.mine} highlight={duel.result === "won"} />
        <Column title={duel.opponent.name} stats={duel.theirs} highlight={duel.result === "lost"} />
      </div>
      {duel.coins > 0 && <p className="text-sm font-semibold text-ink-muted">+{duel.coins} Club Coins</p>}
    </div>
  );
}
