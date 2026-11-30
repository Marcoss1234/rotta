import { ChevronDown } from "lucide-react";
import { cx } from "./cx.js";

/**
 * Un desplegable en forma de pastilla, del alto de las pestañas (44 px): para elegir algo que se cambia poco (el
 * equipo, una posición) sin gastar una franja entera de pastillas. Va en la misma fila que las pestañas.
 * options: [{ value, label }]; icon: icono a la izquierda; iconOnly: solo el icono (marcado si hay algo elegido).
 */
export function PillSelect({ label, value, onChange, options, icon: Icon, iconOnly = false, className }) {
  const active = iconOnly && Boolean(value);
  return (
    <span className={cx("relative inline-flex min-w-0", iconOnly && "shrink-0", className)}>
      {Icon && <Icon aria-hidden="true" className={cx("pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2", iconOnly ? "left-1/2 -translate-x-1/2" : "left-3", active ? "text-club-ui" : "text-ink-muted")} />}
      <select
        aria-label={label}
        title={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={cx(
          "min-h-11 appearance-none truncate rounded-full text-sm font-semibold ring-inset transition-ui focus:outline-none focus:ring-2 focus:ring-rotta-text",
          iconOnly ? "w-11 px-0 text-transparent" : cx("w-full max-w-[11rem] pr-7 text-ink", Icon ? "pl-9" : "pl-3"),
          active ? "bg-club-soft ring-2 ring-club-ui" : "bg-raised ring-1 ring-control",
        )}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} className="text-ink">{option.label}</option>
        ))}
      </select>
      {!iconOnly && <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />}
    </span>
  );
}

// En la pastilla cabe poco: «Sénior Femenino» pasa a «Sénior Fem.» (lo que distingue a los equipos queda a la vista).
export const shortTeamName = (name) =>
  name.replace(/^Club (Senior )?/, "").replace(/\bFemenino\b/, "Fem.").replace(/\bMasculino\b/, "Masc.");

// El equipo o grupo, con el nombre corto (sin «Club» ni «Senior»). Si solo hay uno, no sale.
export function TeamSelect({ teams, value, onChange, label = "Equipo", className }) {
  if (!teams || teams.length < 2) return null;
  return (
    <PillSelect
      label={label}
      value={value ?? ""}
      onChange={onChange}
      // Como mucho un 46 % de la fila: si el nombre no cabe se recorta él, no las pestañas de al lado.
      className={cx("max-w-[46%]", className)}
      options={teams.map((team) => ({ value: team.id, label: shortTeamName(team.name) }))}
    />
  );
}
