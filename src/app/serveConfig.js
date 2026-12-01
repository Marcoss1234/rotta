// Pruebas de la física del saque desde el móvil (sin tocar código): lo que eliges aquí se manda al retar y el duelo lo guarda para los dos.
// Se puede cambiar en el panel «Pruebas del saque» de Duelos o por la dirección: ?sim=on|off&simPull=0.6&simArcade=1.4&simDepth=length|speed.
// De serie no manda nada: el duelo usa lo que diga el servidor (apagado salvo que lo encienda su entorno).
const KEY = "rotta-saque-sim";

export const PULL_CHOICES = [0, 0.3, 0.6, 1];
export const ARCADE_CHOICES = [1, 1.4, 2, 3];

const read = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
  } catch {
    return {};
  }
};
const write = (choice) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(choice));
  } catch {
    // sin almacenamiento: vale igual para esta visita
  }
};

// Lo guardado, con lo que diga la dirección por encima (y se guarda).
export function loadSimChoice(search = typeof window === "undefined" ? "" : window.location.search) {
  const choice = read();
  const params = new URLSearchParams(search);
  let changed = false;
  if (params.has("sim")) {
    choice.on = params.get("sim") === "on";
    changed = true;
  }
  if (params.has("simPull") && Number.isFinite(Number(params.get("simPull")))) {
    choice.pull = Number(params.get("simPull"));
    changed = true;
  }
  if (params.has("simArcade") && Number.isFinite(Number(params.get("simArcade")))) {
    choice.arcade = Number(params.get("simArcade"));
    changed = true;
  }
  if (params.has("simDepth")) {
    choice.depth = params.get("simDepth") === "speed" ? "speed" : "length";
    changed = true;
  }
  if (changed) write(choice);
  return choice;
}
export function saveSimChoice(choice) {
  write(choice);
  return choice;
}

// Lo que se manda al retar: solo lo elegido (o nada si no se ha tocado nada).
export function challengeSim(choice) {
  const sim = {};
  if (typeof choice.on === "boolean") sim.on = choice.on;
  if (Number.isFinite(choice.pull)) sim.pull = choice.pull;
  if (Number.isFinite(choice.arcade)) sim.arcade = choice.arcade;
  if (choice.depth === "length" || choice.depth === "speed") sim.depth = choice.depth;
  return Object.keys(sim).length ? sim : undefined;
}
