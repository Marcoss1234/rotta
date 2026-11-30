import { greeting } from "@/app/coins.js";
import { matchDayLabel } from "@/app/matches.js";

// Lo que te dice tu personaje al entrar al Inicio: saludo, próximo entreno y próximo partido (con lo que ya contestaste).
// Devuelve una lista de frases cortas; sin datos, solo el saludo.
export function welcomeLines({ training = null, trainingMine = null, match = null, hour = new Date().getHours() }) {
  // El personaje eres tú: habla en primera persona y no se presenta (los dos sois el mismo).
  const lines = [`¡${greeting(hour)}!`];

  if (training?.known) {
    if (training.inProgress) lines.push("¡Estamos entrenando ahora mismo!");
    else {
      const when = training.title.replace(/,\s*/, " a las ").replace(/^./, (letter) => letter.toLowerCase());
      lines.push(`El próximo entreno es ${when}.`);
      if (trainingMine === "going") lines.push("Ya me he apuntado. ¡Qué ganas!");
      else if (trainingMine === "not_going") lines.push("Esta vez me lo pierdo… con lo que me gusta entrenar.");
      else lines.push("¿Voy? Dímelo aquí abajo.");
    }
  }

  if (match?.opponent) {
    const label = matchDayLabel(match.date);
    const [year, month, day] = match.date.split("-").map(Number);
    const short = new Date(year, month - 1, day).toLocaleDateString("es-ES", { weekday: "long", day: "numeric" });
    const when = label === "Hoy" || label === "Mañana" ? label.toLowerCase() : `el ${short}`;
    lines.push(`Tenemos partido ${when}${match.time ? ` a las ${match.time}` : ""} contra ${match.opponent}.`);
  }
  return lines;
}

// Lo que dice al contestar «Voy» o «No voy». Si contestas muchas veces seguidas, se mosquea.
const REACTIONS = {
  going: ["¡Sí! Yo quería ir. ¡Qué ganas de pista!", "¡Perfecto, voy con todo!", "¡Vamos allá, hoy me lo voy a pasar genial!"],
  not_going: ["Jo… yo quería ir, pero bueno.", "Qué rabia, con las ganas que tenía de entrenar…", "Me pierdo el entreno, pero el próximo no falto."],
  both: ["¡A los dos! Yo no me pierdo nada."],
  match_going: ["¡A por ese partido! Yo quiero jugar.", "¡Contad conmigo en pista!"],
  match_not_going: ["Con lo que me gustaría jugar… ¡suerte, equipo!", "Me da pena perdérmelo, pero os animaré."],
};
const IMPATIENT = ["Eh, ¿te aclaras?", "¡Decídete ya, tío!", "Me estás mareando… ¡elige una!", "¡Que me hago un lío! ¿Voy o no voy?"];

// `taps`: los momentos (ms) de tus últimas respuestas, contando la de ahora. Con 3 o más en 25 s se impacienta.
export function reactionFor(kind, taps = [], pick = 0, now = Date.now()) {
  const recent = taps.filter((time) => now - time <= 25000).length;
  if (recent >= 3) return { text: IMPATIENT[Math.min(recent - 3, IMPATIENT.length - 1)], gesture: false, emotion: "annoyed" };
  const options = REACTIONS[kind] ?? REACTIONS.going;
  const happy = ["going", "both", "match_going"].includes(kind);
  return { text: options[pick % options.length], gesture: happy, emotion: happy ? "happy" : "sad" };
}

// El tutorial: el personaje (tú) te enseña la app paso a paso, en primera persona.
export const TUTORIAL_STEPS = [
  "¡Te enseño la app! Soy tu personaje y voy a ir contigo a todas partes.",
  "En Inicio contesto si voy al entreno o al partido. Si voy, gano +10 coins; si no contesto, pierdo 10.",
  "En Plantillas está todo mi equipo, y en la Pizarra preparamos las jugadas. La encuentras en Menú.",
  "En Ranking miro mi puesto y mi nota de la semana. ¡Siempre se puede subir!",
  "Con los Club Coins me compro cosas en la Tienda Club: peinados, gorros, capas, alas…",
  "En Perfil me cambio el look, y en Chat hablo con el equipo. Tócame y celebro. ¡A jugar!",
];
