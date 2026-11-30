// Peinados extra, hechos con formas sencillas y colgados del hueso de la cabeza (`Head`, origen en la barbilla:
// centro de la cabeza en (0, 0.235, 0), radio ~0.235, cara hacia +z). Cada uno parte de un peinado del modelo
// (`base`, el que se ve debajo) y le suma piezas: moños, coletas, crestas, rastas…
// Los ids deben coincidir con HAIR_STYLES de looks.js y con backend/characters.py.
import * as THREE from "three";
import { cone, group, piece, sphere } from "@/app/character/accessories3D.js";

const CENTER = new THREE.Vector3(0, 0.235, 0);
const UP = new THREE.Vector3(0, 1, 0);

// Cilindro entre dos puntos (rastas, mechones).
const rod = (from, to, radius, material, taper = 1) => {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const length = a.distanceTo(b);
  const mesh = piece(new THREE.CylinderGeometry(radius * taper, radius, length, 8), material);
  mesh.position.copy(a.clone().add(b).multiplyScalar(0.5));
  mesh.quaternion.setFromUnitVectors(UP, b.clone().sub(a).normalize());
  return mesh;
};

// Cadena de bolas a lo largo de unos puntos, cada vez más finas (coletas, trenzas).
const strand = (points, from, to, material, { stretch = 1 } = {}) =>
  points.map((point, index) => {
    const t = index / Math.max(1, points.length - 1);
    return piece(sphere(from + (to - from) * t), material, point, [0, 0, 0], [1, stretch, 1]);
  });

// Pincho clavado en la cabeza en la dirección `normal` (desde el centro).
const spike = (normal, material, { radius = 0.045, height = 0.17, surface = 0.235 } = {}) => {
  const n = new THREE.Vector3(...normal).normalize();
  const mesh = piece(cone(radius, height, 8), material);
  mesh.position.copy(CENTER).addScaledVector(n, surface + height * 0.35);
  mesh.quaternion.setFromUnitVectors(UP, n);
  return mesh;
};

// `main` y `tie` son los materiales del pelo (el segundo color sirve para gomas y puntas).
export const EXTRA_HAIR = {
  // Más arriba y atrás que antes: ya no tapa los ojos. Lo que se pone en la cabeza se sube (`lift`) para no hundirse.
  afro: { base: "rapado", lift: 0.16, build: ({ main }) => piece(sphere(0.27, 24), main, [0, 0.4, -0.1], [0, 0, 0], [1.1, 0.95, 1]) },
  mohicano: {
    base: "rapado",
    lift: 0.1,
    hideUnder: true,
    build: ({ main }) =>
      group(
        [0.13, 0.07, 0.01, -0.06, -0.12, -0.18].map((z, index) => {
          const surface = 0.235 + 0.235 * Math.sqrt(Math.max(0, 1 - (z / 0.235) ** 2));
          const height = 0.2 - Math.abs(index - 2) * 0.012;
          const mesh = piece(cone(0.05, height, 8), main, [0, surface + height / 2 - 0.035, z], [-0.12, 0, 0]);
          return mesh;
        }),
      ),
  },
  puas: {
    base: "rapado",
    lift: 0.12,
    hideUnder: true,
    build: ({ main }) =>
      group(
        spike([0, 1, 0], main, { height: 0.22 }),
        // Segunda vuelta, más abajo y hacia fuera; delante se deja libre la frente.
        [20, 80, 140, 200, 260, 320].filter((deg) => deg < 55 || deg > 305 ? false : true).map((deg) => {
          const a = (deg * Math.PI) / 180;
          return spike([Math.sin(a) * 0.75, 0.62, Math.cos(a) * 0.75], main, { height: 0.19 });
        }),
        [-0.78, 0.78].map((x) => spike([x, 0.55, 0.3], main, { height: 0.16, radius: 0.04 })),
        [-0.9, 0.9].map((x) => spike([x, 0.1, -0.2], main, { height: 0.15, radius: 0.04 })),
      ),
  },
  coletas: {
    base: "corto",
    build: ({ main, tie }) =>
      group(
        [-1, 1].map((s) => [
          piece(sphere(0.034), tie, [0.205 * s, 0.4, -0.03]),
          strand([[0.235 * s, 0.33, -0.035], [0.255 * s, 0.25, -0.035], [0.265 * s, 0.17, -0.035], [0.27 * s, 0.09, -0.035]], 0.062, 0.04, main, { stretch: 1.25 }),
          piece(cone(0.04, 0.1, 8), main, [0.27 * s, 0.0, -0.035], [Math.PI, 0, 0]),
        ]),
      ),
  },
  "cola-alta": {
    base: "raya",
    hideUnder: true,
    build: ({ main, tie }) =>
      group(
        piece(sphere(0.045), tie, [0, 0.47, -0.17]),
        strand([[0, 0.52, -0.2], [0, 0.6, -0.27], [0, 0.63, -0.36], [0, 0.56, -0.43], [0, 0.44, -0.46], [0, 0.31, -0.45]], 0.075, 0.035, main, { stretch: 1.2 }),
      ),
  },
  "monos-dobles": {
    base: "raya",
    hideUnder: true,
    build: ({ main, tie }) =>
      group(
        [-1, 1].map((s) => [piece(sphere(0.105), main, [0.14 * s, 0.53, -0.03]), piece(sphere(0.04), tie, [0.14 * s, 0.46, 0.0], [0, 0, 0], [1.2, 0.6, 1])]),
      ),
  },
  bob: {
    base: "corto",
    build: ({ main }) =>
      group(
        [-1, 1].map((s) => piece(sphere(0.085), main, [0.205 * s, 0.2, -0.02], [0, 0, 0], [0.75, 1.9, 1.7])),
        piece(sphere(0.22), main, [0, 0.19, -0.15], [0, 0, 0], [1, 0.95, 0.55]),
      ),
  },
  "trenzas-dobles": {
    base: "raya",
    build: ({ main, tie }) =>
      group(
        [-1, 1].map((s) => [
          Array.from({ length: 8 }, (_, index) => {
            const zig = index % 2 ? 0.014 : -0.014;
            return piece(sphere(0.04 - index * 0.0022), main, [(0.225 + zig + index * 0.004) * s, 0.34 - index * 0.04, -0.03], [0, 0, 0], [1, 1.25, 1]);
          }),
          piece(sphere(0.026), tie, [0.245 * s, 0.01, -0.03]),
        ]),
      ),
  },
  rastas: {
    base: "rapado",
    hideUnder: true,
    build: ({ main, tie }) =>
      group(
        [-120, -90, -60, -30, 0, 30, 60, 90, 120].map((deg, index) => {
          // Alrededor de la cabeza, menos por delante.
          const a = ((180 + deg) * Math.PI) / 180;
          const length = 0.3 + (index % 3) * 0.06;
          const topAt = [Math.sin(a) * 0.19, 0.44, Math.cos(a) * 0.19];
          const bottomAt = [Math.sin(a) * 0.27, 0.44 - length, Math.cos(a) * 0.27];
          return [rod(topAt, bottomAt, 0.026, main, 1.1), piece(sphere(0.022), tie, bottomAt)];
        }),
      ),
  },
  mullet: {
    base: "corto",
    build: ({ main }) =>
      group(
        piece(sphere(0.2), main, [0, 0.13, -0.19], [0, 0, 0], [0.95, 1.25, 0.5]),
        [-1, 1].map((s) => piece(sphere(0.07), main, [0.18 * s, 0.17, -0.12], [0, 0, 0], [0.6, 1.6, 1])),
      ),
  },
  "tupe-alto": {
    base: "corto",
    lift: 0.12,
    build: ({ main }) =>
      group(
        piece(sphere(0.19), main, [0, 0.52, 0.1], [-0.35, 0, 0], [1, 0.62, 1]),
        piece(sphere(0.12), main, [0, 0.55, -0.0], [-0.2, 0, 0], [1.25, 0.7, 1.4]),
      ),
  },
};

export const EXTRA_HAIR_IDS = Object.keys(EXTRA_HAIR);

// Gorros y cascos que cubren la cabeza: con ellos, el pelo que sobresale por arriba se esconde.
export const COVERING_HEADGEAR = new Set(["gorro-fiesta", "gorro-mago", "gorra", "gorro-lana", "sombrero-pirata", "casco-vikingo", "corona-real"]);

// Cómo encajan un peinado extra y lo que lleva en la cabeza, para que no se atraviesen:
// `hide` esconde el peinado (se queda el de debajo) y `lift` sube el accesorio (metros) sobre el volumen del pelo.
export function hairHeadgearFit(hairStyle, headId) {
  const extra = EXTRA_HAIR[hairStyle];
  if (!extra || !headId || headId === "none") return { lift: 0, hide: false };
  if (extra.hideUnder && COVERING_HEADGEAR.has(headId)) return { lift: 0, hide: true };
  // Un gorro se asienta en el pelo (sube menos); cuernos, orejas y demás se ponen encima del volumen.
  const lift = extra.lift ?? 0;
  return { lift: COVERING_HEADGEAR.has(headId) ? lift * 0.6 : lift, hide: false };
}

// Cuelga del hueso `Head` las piezas del peinado extra. Devuelve las mallas creadas (para el trazo).
export function attachExtraHair(model, hairStyle, materials, { hide = false } = {}) {
  const extra = EXTRA_HAIR[hairStyle];
  const head = extra && !hide ? model.getObjectByName("Head") : null;
  if (!extra || !head || !materials.main) return [];
  const holder = group(extra.build(materials));
  holder.name = "Acc_hair";
  head.add(holder);
  const created = [];
  holder.traverse((object) => {
    if (object.isMesh) created.push(object);
  });
  return created;
}
