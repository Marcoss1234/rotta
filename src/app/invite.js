import { clubSlug } from "@/app/club.js";
import { sendRequestedTeam } from "@/app/api.js";

// Enlace de invitación de un equipo (A4): /app?club=<club>&equipo=<equipo>. Quien entra por él crea su cuenta como
// siempre y su solicitud llega con el equipo ya puesto; la sigue aceptando un responsable o un entrenador.
const KEY = `rotta-equipo-pedido${clubSlug ? `-${clubSlug}` : ""}`;
const TEAM = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;

try {
  const fromLink = new URLSearchParams(window.location.search).get("equipo");
  if (fromLink && TEAM.test(fromLink)) window.localStorage.setItem(KEY, fromLink);
} catch {
  // Sin almacenamiento: el enlace vale solo si entra en esta misma visita.
}

/** El equipo del enlace de invitación con el que se ha abierto la app (o null): sirve para decírselo antes de crear la cuenta. */
export function invitedTeamId() {
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

/** Si quien espera acceso llegó por un enlace de equipo, lo apunta en su solicitud (una vez). */
export async function rememberInvitedTeam(user) {
  let team = null;
  try {
    team = window.localStorage.getItem(KEY);
  } catch {
    return;
  }
  if (!team || user?.status !== "pending") return;
  if (user.requested_team_id !== team) {
    try {
      await sendRequestedTeam(team);
    } catch {
      return; // Un equipo que ya no existe o sin conexión: se revisa a mano, como siempre.
    }
  }
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nada.
  }
}

/** El enlace para invitar a un equipo, listo para compartir. */
export function inviteLink(teamId) {
  const url = new URL("/app", window.location.origin);
  if (clubSlug) url.searchParams.set("club", clubSlug);
  url.searchParams.set("equipo", teamId);
  return url.toString();
}
