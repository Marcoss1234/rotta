// Genera los casos de referencia de la física del saque (la web y el servidor tienen que dar lo mismo con cada uno).
// Uso: node tools/vectores-saque.mjs   (escribe backend/tests/data/serve_sim_vectors.json)
import { writeFileSync, mkdirSync } from "node:fs";
import { simulateServe } from "../src/app/serveSim.js";

const wind = (x, d) => ({ x, d });
const cases = [
  ["centro", { aim: 0.5, power: 0.7, curve: 0, kind: "power", vel: 0.5 }, wind(0, 0), 1, {}],
  ["rapido", { aim: 0.5, power: 0.7, curve: 0, kind: "power", vel: 1 }, wind(0, 0), 2, {}],
  ["lento", { aim: 0.3, power: 0.8, curve: 0, kind: "power", vel: 0 }, wind(0.03, -0.02), 3, {}],
  ["curva derecha", { aim: 0.5, power: 0.7, curve: 1, kind: "power", vel: 0.5 }, wind(0, 0), 4, {}],
  ["curva izquierda con viento", { aim: 0.6, power: 0.75, curve: -0.8, kind: "power", vel: 0.6 }, wind(-0.05, 0.04), 5, {}],
  ["efecto arriba", { aim: 0.5, power: 0.8, curve: 0, kind: "power", vel: 0.9, top: 0.9 }, wind(0, 0), 6, {}],
  ["flotante 1", { aim: 0.5, power: 0.7, curve: 0, kind: "float", vel: 0.5 }, wind(0, 0), 7, {}],
  ["flotante 2 (otra semilla)", { aim: 0.5, power: 0.7, curve: 0, kind: "float", vel: 0.5 }, wind(0, 0), 12345, {}],
  ["flotante con viento", { aim: 0.2, power: 0.9, curve: 0.3, kind: "float", vel: 0.3 }, wind(0.06, 0.05), 99, {}],
  ["corto", { aim: 0.5, power: 0.35, curve: 0, kind: "power", vel: 0.5 }, wind(0, 0), 8, {}],
  ["a la red", { aim: 0.5, power: 0.1, curve: 0, kind: "power", vel: 0.5 }, wind(0, 0), 9, {}],
  ["fuera", { aim: 0.98, power: 1, curve: 0.5, kind: "power", vel: 0.8 }, wind(0.08, 0.06), 10, {}],
  ["sin corregir", { aim: 0.5, power: 0.7, curve: 1, kind: "power", vel: 0.5 }, wind(0, 0), 11, { pull: 0 }],
  ["corrige del todo", { aim: 0.5, power: 0.7, curve: 1, kind: "power", vel: 0.5 }, wind(0, 0), 11, { pull: 1 }],
  ["arcade 2", { aim: 0.5, power: 0.7, curve: 1, kind: "float", vel: 0.5 }, wind(0, 0), 13, { arcade: 2 }],
].map(([name, shot, w, seed, cfg]) => ({ name, shot, wind: w, seed, cfg, result: simulateServe(shot, w, seed, { on: true, ...cfg }) }));

mkdirSync(new URL("../backend/tests/data/", import.meta.url), { recursive: true });
writeFileSync(new URL("../backend/tests/data/serve_sim_vectors.json", import.meta.url), JSON.stringify(cases, null, 1) + "\n");
console.log(`${cases.length} casos escritos`);
