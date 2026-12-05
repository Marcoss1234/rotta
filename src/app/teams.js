import { clubHeaders } from "@/app/club.js";

// Los equipos son de cada club: el servidor los da en /api/club/structure (backend/teams.py) y
// loadClubStructure() los carga al arrancar la app, antes de pintar nada. Mientras tanto, o si falla, vale un equipo
// neutro (como DEFAULT_STRUCTURE en backend/teams.py). Nada del TNT (D25): su club de ejemplo solo está en las pruebas.
const DEFAULT_STRUCTURE = {
  teams: [{ id: "equipo", name: "Primer equipo", match_phrase: null, beach: false, best_of: 5, category: null, gender: null, letter: null, schedule: [{ days: [1, 3], start: null, end: null }] }],
  shared_matches: [],
  groups: [],
};

// Días de la semana como los guarda el servidor: 0 es lunes.
export const WEEKDAY_NAMES = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
export const WEEKDAY_SHORT = ["L", "M", "X", "J", "V", "S", "D"];

// "Lunes", "Martes y jueves", "Lunes, miércoles y viernes".
export function daysLabel(days) {
  const names = days.map((day, index) => (index === 0 ? WEEKDAY_NAMES[day] : WEEKDAY_NAMES[day].toLowerCase()));
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} y ${names.at(-1)}`;
}

// El horario que guarda el entrenador, con la forma de siempre ({ days: "Martes y jueves", time: "19:15–20:45" }).
export const sessionsToSchedules = (sessions) =>
  sessions.map((session) => ({
    days: daysLabel(session.days),
    time: session.start ? `${session.start}–${session.end}` : "Horario por consultar",
  }));

let structure = DEFAULT_STRUCTURE;

// Se leen siempre al pintar, así que cogen los equipos del club una vez cargados (son `let` a propósito).
// El horario de serie de cada equipo, mientras no llega el que ha guardado su entrenador.
export let TEAM_SCHEDULES = {};
// Cómo se nombra cada equipo en el calendario: "Partido del Femenino".
export let MATCH_TEAM_PHRASE = {};

export function applyStructure(next) {
  structure = next;
  TEAM_SCHEDULES = Object.fromEntries(next.teams.map((team) => [team.id, sessionsToSchedules(team.schedule)]));
  MATCH_TEAM_PHRASE = Object.fromEntries(next.teams.map((team) => [team.id, team.match_phrase || `de ${team.name}`]));
}
applyStructure(DEFAULT_STRUCTURE);

/** Carga los equipos del club. Si no se puede, se queda con los de serie: la app sigue funcionando. */
export async function loadClubStructure() {
  try {
    const response = await fetch("/api/club/structure", { credentials: "include", headers: clubHeaders() });
    if (!response.ok) return;
    const data = await response.json();
    if (Array.isArray(data?.teams) && data.teams.length) applyStructure(data);
  } catch {
    // Sin conexión: valen los de serie.
  }
}

// Un club sin configurar tiene un solo equipo neutro («Primer equipo», sin categoría): todavía no ha elegido sus equipos.
export const isNeutralStructure = (data = structure) =>
  data.teams.length === 1 && data.teams[0].id === "equipo" && !data.teams[0].category;

// El nombre de un equipo del club (o null si ya no existe).
export const teamNameOf = (id) => structure.teams.find((team) => team.id === id)?.name ?? null;

export const isTeamId = (id) => structure.teams.some((team) => team.id === id);

// El equipo que se enseña si la persona no tiene uno (o el suyo ya no existe).
export const defaultTeamId = () => structure.teams[0].id;

// El grupo del ranking de un equipo (un grupo puede juntar varios, como la Escuela), o null.
export const groupOfTeam = (teamId) => structure.groups.find((group) => group.teams.includes(teamId))?.id ?? null;

// El grupo del ranking que se abre por defecto para una persona: el de su equipo y, si no tiene (un entrenador), el
// del primer equipo que entrena. Vale para cualquier club, sin suponer nombres de equipos.
export const ownGroupOf = (user) =>
  [user?.team_id, ...(user?.coached_team_ids ?? [])].map(groupOfTeam).find(Boolean) ?? null;

// Vóley playa: pista de arena y sin pabellón.
// Para el muñeco de serie (sin personaje elegido): de chica si el equipo es femenino. Lo dice el equipo, no su nombre.
export const isFemaleTeam = (id) => structure.teams.some((team) => team.id === id && team.gender === "femenino");

export const isBeachTeam = (id) => structure.teams.some((team) => team.id === id && team.beach);

// Equipos que entrenan aparte pero juegan los mismos partidos (como las dos Escuelas).
export const shareMatches = (first, second) =>
  first === second || structure.shared_matches.some((together) => together.includes(first) && together.includes(second));

// Cómo se suelen organizar los clubs de voley (igual que CATEGORIES y GENDERS en backend/teams.py).
export const CATEGORIES = [
  ["escuela", "Escuela"], ["benjamin", "Benjamín"], ["alevin", "Alevín"], ["infantil", "Infantil"], ["cadete", "Cadete"],
  ["juvenil", "Juvenil"], ["junior", "Júnior"], ["senior", "Sénior"], ["veteranos", "Veteranos"], ["otra", "Otra"],
];
export const GENDERS = [["masculino", "Masculino"], ["femenino", "Femenino"], ["mixto", "Mixto"]];
const label = (list, id) => list.find(([value]) => value === id)?.[1];

/** El nombre que sale solo: «Cadete Femenino A» (como suggested_name en el servidor). */
export function suggestedTeamName({ category, gender, letter, beach }) {
  const parts = [category && category !== "otra" ? label(CATEGORIES, category) : null, label(GENDERS, gender), beach ? "Playa" : null, letter];
  return parts.filter(Boolean).join(" ") || "Equipo";
}
