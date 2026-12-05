import { suggestedTeamName } from "@/app/teams.js";

// Modelos de equipos para empezar rápido (los usan «Equipos del club» y el asistente de alta de un club).
// Luego se cambia lo que haga falta. Los equipos nuevos se guardan con las mismas reglas del servidor (backend/teams.py).

const RESERVED = new Set(["general", "familia"]);

export const slug = (text) =>
  text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "equipo";

/** Una dirección interna única para el equipo («cadete-femenino», «cadete-femenino-2»...). */
export function uniqueId(base, taken) {
  let id = slug(base);
  if (RESERVED.has(id)) id = `${id}-equipo`;
  let candidate = id;
  for (let n = 2; taken.has(candidate); n += 1) candidate = `${id}-${n}`.slice(0, 40);
  return candidate;
}

export const team = (category, gender, extra = {}) => ({
  category,
  gender,
  letter: null,
  beach: false,
  best_of: 5,
  schedule: [{ days: [1, 3], start: null, end: null }],
  ...extra,
});

export const TEMPLATES = [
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

/** Los equipos nuevos con su nombre sugerido y una dirección que no choca con los que ya hay. */
export function withIds(newTeams, existing) {
  const taken = new Set(existing.map((item) => item.id));
  return newTeams.map((item) => {
    const name = item.name || suggestedTeamName(item);
    const id = uniqueId(name, taken);
    taken.add(id);
    return { match_phrase: null, ...item, id, name };
  });
}
