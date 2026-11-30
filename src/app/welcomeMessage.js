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
      if (trainingMine === "going") lines.push("Ya estamos apuntados. ¡Qué ganas!");
      else if (trainingMine === "not_going") lines.push("Esta vez me lo pierdo… con lo que me gusta entrenar.");
      else lines.push("¿Vamos? Contesta aquí abajo.");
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
const IMPATIENT = ["Eh, ¿te aclaras?", "¡Decídete ya, tío!", "Me estás mareando… ¡elige una!", "¡Que me hago un lío! ¿Vamos o no vamos?"];

// `taps`: los momentos (ms) de tus últimas respuestas, contando la de ahora. Con 3 o más en 25 s se impacienta.
export function reactionFor(kind, taps = [], pick = 0, now = Date.now()) {
  const recent = taps.filter((time) => now - time <= 25000).length;
  if (recent >= 3) return { text: IMPATIENT[Math.min(recent - 3, IMPATIENT.length - 1)], gesture: false, emotion: "annoyed" };
  const options = REACTIONS[kind] ?? REACTIONS.going;
  const happy = ["going", "both", "match_going"].includes(kind);
  return { text: options[pick % options.length], gesture: happy, emotion: happy ? "happy" : "sad" };
}

// Consejos sobre la app: el botón del personaje suelta uno cada vez. Lo que haces tú (contestar, comprar, mirar el
// ranking) se dice hablándote a ti; el personaje solo habla de lo suyo (su voz, su look).
export const TIPS = [
  "En Inicio contestas tú si vienes al entreno. Si dices que vas, ganas +10 coins; si no contestas, pierdes 10.",
  "Con «Voy a los dos» contestas a este entreno y al siguiente de una vez.",
  "Si en un entreno sois pocos, pulsa «Pedir ayuda»: avisa al chat general y quien diga «Voy» se apunta.",
  "¿No sabes llegar al pabellón? Toca «Cómo llegar» y se abre el mapa.",
  "En «Esta semana» ves de un vistazo qué días hay entreno o partido.",
  "En «Quién va al entreno» ves quién ha dicho que va, con su cara en la pista.",
  "También puedes decir si vienes a los partidos, justo debajo de los entrenos.",
  "Arriba puedes cambiar de equipo para ver los entrenos y partidos de otro.",
  "Tu saldo de Club Coins lo ves arriba, al lado de tu foto.",
  "En Plantillas está todo el equipo, con sus fotos y sus puestos.",
  "En la Pizarra están las jugadas en 3D. Mueve la cámara para verlas desde otro lado.",
  "En Ranking ves la nota de la semana y la del mes, y puedes filtrar por posición.",
  "El ranking tiene premios: toca «Ver premios» para saber cuáles hay.",
  "Tus notas con detalle y los comentarios solo los vemos tú y tus entrenadores.",
  "En Chat hablas con todo el club y con tu equipo.",
  "En Eventos están los próximos eventos del club.",
  "En Partidos jugados ves los resultados y el informe de cada partido.",
  "Si un partido se juega en directo, puedes seguirlo desde el Inicio.",
  "Por ganar un partido en directo hay +50 Club Coins.",
  "En la Tienda Club compras peinados, camisetas, accesorios y efectos con tus Club Coins.",
  "Cuando compres algo en la tienda, pruébamelo antes: puedes mover la cámara para verme.",
  "En Perfil me cambias el look: pelo, cara, ropa y hasta mis accesorios.",
  "Mi altura sale de la que pongas en tu Perfil. Si cambias la tuya, cambio yo.",
  "En Perfil > Apariencia eliges el modo claro, oscuro o automático.",
  "Instala la app en la pantalla de inicio del móvil para abrirla como una app de verdad.",
  "Activa las notificaciones para enterarte de entrenos, partidos y mensajes.",
  "Tus datos son tuyos: desde Perfil puedes borrar tu cuenta cuando quieras.",
  "Si no te gusta mi voz, cámbiala con el altavoz que tengo al lado.",
  "Toca mi bocadillo y repito lo que te acabo de decir.",
  "Toca el lápiz que tengo arriba y vas directo a cambiarme el look.",
];

// Elige el siguiente consejo: ninguno se repite hasta haberlos oído todos, y al volver a empezar no sale primero el
// último que se dijo. `seen` son los ya dichos (en orden); devuelve el consejo y los dichos actualizados.
export function pickTip(tips, seen = [], random = Math.random) {
  const known = seen.filter((tip) => tips.includes(tip));
  let pool = tips.filter((tip) => !known.includes(tip));
  let history = known;
  if (pool.length === 0) {
    const last = known[known.length - 1];
    history = [];
    pool = tips.length > 1 ? tips.filter((tip) => tip !== last) : tips;
  }
  const tip = pool[Math.min(pool.length - 1, Math.floor(random() * pool.length))];
  return { tip, seen: [...history, tip] };
}

const SEEN_KEY = "rotta-consejos-vistos";

// Lo mismo, guardando en el móvil cuáles ha oído ya esta persona.
export function nextTip(random = Math.random) {
  let seen = [];
  try {
    seen = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]");
    if (!Array.isArray(seen)) seen = [];
  } catch {
    seen = [];
  }
  const picked = pickTip(TIPS, seen, random);
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(picked.seen));
  } catch {
    // Sin almacenamiento: vale hasta que se cierre la app.
  }
  return picked.tip;
}
