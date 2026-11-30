// El club de ejemplo de las pruebas (el mismo que EXAMPLE_STRUCTURE en backend/teams.py): sénior masculino y
// femenino, dos escuelas que comparten partidos y playa. No es el de serie de la app (D25).
export const EXAMPLE_STRUCTURE = {
  teams: [
    { id: "masculino", category: "senior", gender: "masculino", name: "Club Masculino", match_phrase: "del Masculino", beach: false, best_of: 5, schedule: [{ days: [1, 3], start: "19:15", end: "20:45" }] },
    { id: "femenino", category: "senior", gender: "femenino", name: "Club Senior Femenino", match_phrase: "del Femenino", beach: false, best_of: 5, schedule: [{ days: [1, 3], start: "20:45", end: "22:15" }] },
    { id: "escuela-lm", name: "Club Escuela LM", match_phrase: "de la Escuela", beach: false, best_of: 3, schedule: [{ days: [0, 2], start: "17:45", end: "19:15" }] },
    { id: "escuela-mj", name: "Club Escuela MJ", match_phrase: "de la Escuela", beach: false, best_of: 3, schedule: [{ days: [1, 3], start: "17:45", end: "19:15" }] },
    { id: "playa", name: "Club Playa", match_phrase: "de Playa", beach: true, best_of: 5, schedule: [{ days: [1, 3], start: null, end: null }] },
  ],
  shared_matches: [["escuela-lm", "escuela-mj"]],
  groups: [
    { id: "masculino", category: "senior", gender: "masculino", name: "Club Masculino", teams: ["masculino"], month_title: "Jugador del mes" },
    { id: "femenino", name: "Club Senior Femenino", teams: ["femenino"], month_title: "Jugadora del mes" },
    { id: "escuela", name: "Club Escuela", teams: ["escuela-lm", "escuela-mj"], month_title: "Estrella del mes" },
  ],
};

