import { cx } from "@/app/ui/index.js";

// Los cuatro pasos del alta de un club: así se ve siempre en qué punto se está y cuánto falta.
export const WIZARD_STEPS = ["Tu cuenta", "Tu club", "Tus equipos", "Invita a tu gente"];

export default function WizardSteps({ current }) {
  return (
    <nav aria-label="Pasos para crear tu club" className="mb-5">
      <p className="mb-2 text-xs font-semibold text-ink-muted">
        Paso {current} de {WIZARD_STEPS.length} · <span className="text-ink">{WIZARD_STEPS[current - 1]}</span>
      </p>
      <ol className="flex gap-1.5">
        {WIZARD_STEPS.map((label, index) => {
          const number = index + 1;
          const state = number < current ? "done" : number === current ? "current" : "next";
          return (
            <li key={label} className="min-w-0 flex-1" aria-current={state === "current" ? "step" : undefined}>
              <span className={cx("block h-1.5 rounded-full", state === "next" ? "bg-line" : "bg-club")} />
              <span className="sr-only">{label}{state === "done" ? " (hecho)" : state === "current" ? " (en curso)" : ""}</span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
