// Dibujo en 3D de los accesorios de la tienda (src/app/character/accessories.js), hechos con formas sencillas.
// Cada uno se cuelga de un hueso del modelo y se mueve con él. Medidas en metros del modelo:
//  - Cabeza (hueso `Head`, origen en la barbilla): centro en (0, 0.235, 0), radio ~0.235, cara hacia +z.
//  - Espalda y cuello (hueso `spine_03`): el cuello arranca en y ≈ +0.11 y la espalda de la camiseta está en z ≈ -0.125.
//  - Cintura (hueso `pelvis`): la espalda del pantalón está en z ≈ -0.12.
import * as THREE from "three";

const GOLD = "#e8b923";

const standard = (color, { metal = 0, rough = 0.62, double = false, emissive = null } = {}) => {
  const material = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, side: double ? THREE.DoubleSide : THREE.FrontSide });
  if (emissive) {
    material.emissive = new THREE.Color(emissive);
    material.emissiveIntensity = 0.55;
  }
  material.name = "Acc";
  return material;
};

// `ink: false` en las piezas finas o abiertas (capas, membranas): con el trazo se verían raras.
export const piece = (geometry, color, position = [0, 0, 0], rotation = [0, 0, 0], scale = [1, 1, 1], options = {}) => {
  const mesh = new THREE.Mesh(geometry, color.isMaterial ? color : standard(color, options));
  mesh.position.set(...position);
  mesh.rotation.set(...rotation);
  mesh.scale.set(...scale);
  mesh.userData.noInk = options.ink === false;
  return mesh;
};

export const sphere = (radius = 1, detail = 14) => new THREE.SphereGeometry(radius, detail, Math.round(detail * 0.7));
export const cone = (radius, height, segments = 14) => new THREE.ConeGeometry(radius, height, segments);
export const cylinder = (top, bottom, height, segments = 14) => new THREE.CylinderGeometry(top, bottom, height, segments);
export const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
export const torus = (radius, tube, arc = Math.PI * 2) => new THREE.TorusGeometry(radius, tube, 8, 28, arc);

export const group = (...children) => {
  const holder = new THREE.Group();
  children.flat(Infinity).forEach((child) => holder.add(child));
  return holder;
};
// Lo mismo a cada lado: `side` vale -1 (izquierda) y 1 (derecha).
export const both = (build) => [-1, 1].map((side) => build(side));

// Cono con la punta torcida hacia fuera (orejas, cuernos).
const horn = (side, color, { x, y, z = 0, radius, height, tilt, lean = 0 }) =>
  piece(cone(radius, height), color, [x * side, y + height / 2, z], [lean, 0, -side * tilt]);

// Bola con la media esfera de arriba (gorros y cascos).
const dome = (color, radius, { y = 0.235, squash = 1.02, cover = 1.12 } = {}) =>
  piece(new THREE.SphereGeometry(radius, 22, 14, 0, Math.PI * 2, 0, cover), color, [0, y, 0], [0, 0, 0], [1, squash, 1.02]);

// Tubo siguiendo unos puntos (colas).
const tube = (points, radius, color, segments = 24) =>
  piece(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), segments, radius, 10, false), color);


// Estrella de cinco puntas con las puntas y los valles redondeados (que parezca de pegatina o de juguete, no un recorte).
// `outer`: radio hasta la punta; `inner`: radio de los valles; `round`: cuánto se redondea (0 = esquinas vivas).
export const starShape = (outer, inner = outer * 0.47, round = 0.2, points = 5) => {
  const vertices = Array.from({ length: points * 2 }, (_, index) => {
    const radius = index % 2 ? inner : outer;
    const angle = Math.PI / 2 + (index / (points * 2)) * Math.PI * 2;
    return [Math.cos(angle) * radius, Math.sin(angle) * radius];
  });
  const towards = (from, to, amount) => [from[0] + (to[0] - from[0]) * amount, from[1] + (to[1] - from[1]) * amount];
  const shape = new THREE.Shape();
  vertices.forEach((vertex, index) => {
    const before = towards(vertex, vertices[(index + vertices.length - 1) % vertices.length], round);
    const after = towards(vertex, vertices[(index + 1) % vertices.length], round);
    if (index === 0) shape.moveTo(before[0], before[1]);
    else shape.lineTo(before[0], before[1]);
    shape.quadraticCurveTo(vertex[0], vertex[1], after[0], after[1]);
  });
  shape.closePath();
  return shape;
};

// Estrella con grosor (en metros) y los bordes biselados, centrada en el origen y mirando a +z.
export const starGeometry = (outer, thickness = 0.02, options = {}) => {
  const bevel = thickness * 0.22;
  const depth = thickness - bevel * 2;
  const geometry = new THREE.ExtrudeGeometry(starShape(outer - bevel, (options.inner ?? outer * 0.47) - bevel, options.round ?? 0.2), {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 5,
  });
  geometry.translate(0, 0, -depth / 2);
  return geometry;
};

// Estrella con contorno: una estrella negra algo mayor y más fina detrás, de modo que se ve un borde limpio como el
// del resto del dibujo (el trazo automático sale a rayas en las piezas con bisel).
// `facing`: 1 si se ve desde delante (+z), -1 si se ve desde detrás (mochilas) y 0 si se ve por los dos lados (el contorno
// va entonces en el centro, más fino): así el contorno va siempre por detrás de la estrella.
const inkedStar = (outer, thickness, color, material = {}, shape = {}, facing = 1) =>
  group(
    piece(starGeometry(outer + 0.006, thickness * 0.7, shape), "#0b0b0e", [0, 0, -facing * thickness * 0.1], [0, 0, 0], [1, 1, 1], { ink: false, rough: 1 }),
    piece(starGeometry(outer, thickness, shape), color, [0, 0, facing * thickness * 0.05], [0, 0, 0], [1, 1, 1], { ink: false, ...material }),
  );

const place = (object, position, rotation = [0, 0, 0]) => {
  object.position.set(...position);
  object.rotation.set(...rotation);
  return object;
};

// Muelle (hélice fina) de abajo a arriba, para antenas con estrellas.
const spring = (height, radius, turns, tubeRadius, color) => {
  const steps = turns * 12;
  const points = Array.from({ length: steps + 1 }, (_, index) => {
    const t = index / steps;
    const angle = t * turns * Math.PI * 2;
    return [Math.cos(angle) * radius, t * height, Math.sin(angle) * radius];
  });
  return tube(points, tubeRadius, color, steps * 2);
};

const HEAD = {
  "orejas-gato": () =>
    group(
      both((s) => horn(s, "#3a3a46", { x: 0.12, y: 0.39, z: -0.01, radius: 0.1, height: 0.21, tilt: 0.3 })),
      both((s) => horn(s, "#f9a8d4", { x: 0.117, y: 0.4, z: 0.022, radius: 0.062, height: 0.14, tilt: 0.3 })),
    ),
  "orejas-conejo": () =>
    group(
      both((s) => piece(sphere(1), "#f4f4f5", [0.09 * s, 0.66, -0.03], [0, 0, -s * 0.18], [0.05, 0.21, 0.028])),
      both((s) => piece(sphere(1), "#f9a8d4", [0.09 * s, 0.66, -0.01], [0, 0, -s * 0.18], [0.028, 0.15, 0.02], { ink: false })),
    ),
  "orejas-oso": () =>
    group(
      both((s) => piece(sphere(0.1), "#92400e", [0.17 * s, 0.43, -0.01], [0, 0, 0], [1, 1, 0.7])),
      both((s) => piece(sphere(0.06), "#e0b07a", [0.17 * s, 0.43, 0.025], [0, 0, 0], [1, 1, 0.6], { ink: false })),
    ),
  "cuernos-diablo": () =>
    group(both((s) => [
      horn(s, "#d4141f", { x: 0.1, y: 0.42, z: 0.02, radius: 0.055, height: 0.21, tilt: 0.3, lean: -0.15 }),
      piece(cone(0.034, 0.1), "#d4141f", [0.165 * s, 0.63, -0.005], [-0.15, 0, s * 0.35]),
    ])),
  "cuernos-ciervo": () => {
    const antler = (s) => {
      const wood = "#a16207";
      return group(
        piece(cylinder(0.014, 0.022, 0.26, 8), wood, [0.12 * s, 0.56, 0], [0, 0, -s * 0.3]),
        piece(cylinder(0.01, 0.015, 0.14, 8), wood, [0.19 * s, 0.6, 0.0], [0, 0, -s * 0.9]),
        piece(cylinder(0.01, 0.014, 0.12, 8), wood, [0.16 * s, 0.7, 0.0], [0, 0, -s * 0.55]),
        piece(cylinder(0.008, 0.012, 0.1, 8), wood, [0.225 * s, 0.67, 0.0], [0, 0, -s * 0.2]),
      );
    };
    return group(both(antler));
  },
  "cuerno-unicornio": () => {
    const axis = new THREE.Vector3(0, Math.cos(0.3), Math.sin(0.3));
    const base = new THREE.Vector3(0, 0.47, 0.08);
    const rings = [0.18, 0.4, 0.62].map((t) => {
      const at = base.clone().addScaledVector(axis, 0.28 * t);
      return piece(torus(0.045 * (1 - t) + 0.004, 0.006), GOLD, [at.x, at.y, at.z], [Math.PI / 2 - 0.3, 0, 0], [1, 1, 1], { metal: 0.3 });
    });
    const middle = base.clone().addScaledVector(axis, 0.14);
    return group(piece(cone(0.06, 0.34, 16), "#f5f3ff", [middle.x, middle.y + 0.04, middle.z], [0.3, 0, 0]), rings);
  },
  aureola: () => piece(torus(0.14, 0.017), "#fde047", [0, 0.62, 0], [Math.PI / 2 - 0.12, 0, 0], [1, 1, 1], { emissive: "#fbbf24", rough: 0.35 }),
  antenas: () =>
    group(both((s) => [
      piece(cylinder(0.006, 0.006, 0.22, 6), "#27272a", [0.07 * s, 0.57, 0.08], [0.2, 0, -s * 0.2]),
      piece(sphere(0.03), "#4ade80", [0.098 * s, 0.685, 0.1], [0, 0, 0], [1, 1, 1], { emissive: "#22c55e" }),
    ])),
  // Diadema con dos estrellas en muelles: una grande y una pequeña, que brillan un poco.
  "diadema-estrellas": () => {
    const arm = (side, tilt, height, outer) => {
      const base = [0.085 * side, 0.5, 0];
      const top = [base[0] + Math.sin(tilt) * side * height, base[1] + Math.cos(tilt) * height];
      const spiral = spring(height, 0.009, 4, 0.0042, "#facc15");
      spiral.userData.noInk = true;
      const holder = group(spiral);
      holder.position.set(base[0], base[1], base[2]);
      holder.rotation.z = -side * tilt;
      // facing 0: se ve igual por delante que por detrás.
      const star = inkedStar(outer, 0.024, "#fde047", { emissive: "#f59e0b", rough: 0.32 }, {}, 0);
      star.position.set(top[0], top[1] + outer * 0.62, 0);
      star.rotation.z = side * 0.2;
      return [holder, star];
    };
    return group(
      // Por fuera del pelo (la cabeza mide 0,235 de radio y el pelo ocupa unos 3 cm más).
      piece(torus(0.283, 0.012, Math.PI * 0.86), "#4c3fb1", [0, 0.235, -0.012], [0.12, 0, Math.PI / 2 - (Math.PI * 0.86) / 2], [1, 1, 1], { rough: 0.45 }),
      arm(-1, 0.3, 0.1, 0.07),
      arm(1, 0.3, 0.085, 0.048),
    );
  },
  "gorro-fiesta": () =>
    group(
      piece(cone(0.12, 0.3, 20), "#f472b6", [0, 0.6, 0.0], [0.12, 0, 0.1]),
      piece(torus(0.11, 0.012), "#fde047", [0, 0.47, 0.012], [Math.PI / 2 + 0.12, 0, 0.1]),
      piece(sphere(0.035), "#fde047", [-0.03, 0.76, -0.005]),
    ),
  "gorro-mago": () =>
    group(
      piece(cylinder(0.3, 0.3, 0.014, 28), "#5b21b6", [0, 0.4, 0]),
      piece(cone(0.17, 0.4, 20), "#6d28d9", [0, 0.6, -0.02], [-0.12, 0, 0.1]),
      piece(torus(0.165, 0.014), "#fde047", [0, 0.415, 0], [Math.PI / 2, 0, 0]),
      piece(sphere(0.03), "#fde047", [0.03, 0.55, 0.14], [0, 0, 0], [1, 1, 0.5], { emissive: "#facc15" }),
    ),
  gorra: () =>
    group(
      dome("#ef4444", 0.29),
      piece(torus(0.262, 0.016), "#b91c1c", [0, 0.36, 0], [Math.PI / 2, 0, 0]),
      piece(new THREE.CylinderGeometry(0.22, 0.22, 0.016, 22, 1, false, -Math.PI / 2, Math.PI), "#b91c1c", [0, 0.37, 0.14], [0.12, 0, 0], [1, 1, 1.15]),
      piece(sphere(0.022), "#fafafa", [0, 0.525, 0]),
    ),
  "gorro-lana": () =>
    group(
      dome("#3b82f6", 0.292),
      piece(torus(0.268, 0.034), "#1d4ed8", [0, 0.36, 0], [Math.PI / 2, 0, 0]),
      piece(sphere(0.065), "#f4f4f5", [0, 0.555, 0]),
    ),
  "sombrero-pirata": () =>
    group(
      dome("#18181b", 0.29, { cover: 1.02 }),
      piece(cylinder(0.37, 0.37, 0.016, 26), "#18181b", [0, 0.39, 0], [0, 0, 0], [1.05, 1, 0.95]),
      piece(torus(0.248, 0.013), GOLD, [0, 0.41, 0], [Math.PI / 2, 0, 0], [1, 1, 1], { metal: 0.3 }),
      piece(sphere(0.036), "#f4f4f5", [0, 0.46, 0.255], [0, 0, 0], [1, 1.1, 0.5]),
    ),
  "casco-vikingo": () =>
    group(
      dome("#9ca3af", 0.292),
      piece(torus(0.266, 0.026), "#6b7280", [0, 0.36, 0], [Math.PI / 2, 0, 0], [1, 1, 1], { metal: 0.2 }),
      piece(box(0.028, 0.11, 0.022), "#6b7280", [0, 0.31, 0.262]),
      both((s) => [
        piece(sphere(0.04), "#9ca3af", [0.275 * s, 0.37, 0]),
        piece(cone(0.045, 0.22, 12), "#f5f5f4", [0.33 * s, 0.48, 0], [0, 0, -s * 0.6]),
        piece(cone(0.03, 0.11, 10), "#f5f5f4", [0.42 * s, 0.62, 0], [0, 0, -s * 0.2]),
      ]),
    ),
  "corona-real": () => {
    const spikes = Array.from({ length: 6 }, (_, index) => {
      const angle = (index / 6) * Math.PI * 2;
      return group(
        piece(cone(0.034, 0.1, 4), GOLD, [Math.sin(angle) * 0.165, 0.555, Math.cos(angle) * 0.165], [0, 0, 0], [1, 1, 1], { metal: 0.3, rough: 0.35 }),
        piece(sphere(0.016), index % 2 ? "#ef4444" : "#38bdf8", [Math.sin(angle) * 0.165, 0.615, Math.cos(angle) * 0.165], [0, 0, 0], [1, 1, 1], { emissive: index % 2 ? "#dc2626" : "#0ea5e9" }),
      );
    });
    return group(piece(cylinder(0.172, 0.172, 0.07, 24, 1), GOLD, [0, 0.5, 0], [0, 0, 0], [1, 1, 1], { metal: 0.3, rough: 0.35 }), spikes);
  },
};

// Capa: un paño que cae desde los hombros y se abre un poco hacia abajo, con pliegues.
const cape = (color) => () => {
  const width = 0.36;
  const height = 0.6;
  const cloth = new THREE.PlaneGeometry(width, height, 10, 14);
  const position = cloth.attributes.position;
  for (let index = 0; index < position.count; index += 1) {
    const x = position.getX(index);
    const y = position.getY(index);
    const t = Math.max(0, (height / 2 - y) / height);
    position.setX(index, x * (1 + 0.4 * t));
    position.setZ(index, -0.015 - 0.17 * t ** 1.4 + 0.012 * Math.sin(x * 38) * t);
  }
  cloth.computeVertexNormals();
  return group(
    piece(cloth, color, [0, 0.11 - height / 2, -0.115], [0, 0, 0], [1, 1, 1], { double: true, ink: false, rough: 0.8 }),
    piece(cylinder(0.011, 0.011, 0.34, 8), GOLD, [0, 0.105, -0.11], [0, 0, Math.PI / 2], [1, 1, 1], { metal: 0.3 }),
    both((s) => piece(sphere(0.022), GOLD, [0.16 * s, 0.105, -0.095], [0, 0, 0], [1, 1, 1], { metal: 0.3 })),
  );
};

// Algo largo colgado en diagonal de la espalda: `center` es la mitad de su largo (para girarlo por el medio).
const slung = (inner, center, angle, { y = -0.04, z = -0.165, x = 0 } = {}) => {
  inner.position.y = -center;
  const outer = group(inner);
  outer.position.set(x, y, z);
  outer.rotation.z = angle;
  return outer;
};

// Un ala colocada en la espalda: más grande de lo realista para que se vea junto a la cabeza enorme.
const placeWing = (inner, side, { x = 0.05, y = 0.0, z = -0.15, turn = 0.45, size = 1.6 } = {}) => {
  const placed = group(inner);
  placed.position.set(x * side, y, z);
  placed.rotation.y = side * turn;
  placed.scale.setScalar(size);
  return placed;
};

const wing = (build) => () => group(both(build));

const BACK = {
  "capa-roja": cape("#dc2626"),
  "capa-azul": cape("#2563eb"),
  "capa-negra": cape("#1f1f24"),
  "capa-dorada": cape(GOLD),
  "alas-angel": wing((s) => {
    const feathers = [0, 1, 2, 3, 4].map((index) => {
      const angle = 0.25 + index * 0.3;
      const length = 0.36 - index * 0.03;
      return piece(sphere(1), "#f8fafc", [Math.sin(angle) * (length / 2) * s, Math.cos(angle) * (length / 2), 0], [0, 0, -s * angle], [0.055, length / 2, 0.012]);
    });
    return placeWing(group(feathers), s, { y: 0.0, size: 1.7 });
  }),
  "alas-murcielago": wing((s) => {
    const shape = new THREE.Shape();
    [[0, 0], [0.03, 0.32], [0.13, 0.2], [0.21, 0.31], [0.27, 0.13], [0.36, 0.12], [0.25, -0.1], [0.12, -0.07], [0, -0.04]].forEach(([x, y], index) => (index ? shape.lineTo(x, y) : shape.moveTo(x, y)));
    const membrane = piece(new THREE.ShapeGeometry(shape), "#581c87", [0, 0, 0], [0, 0, 0], [1, 1, 1], { double: true, ink: false });
    const bones = [[0.03, 0.32], [0.21, 0.31], [0.36, 0.12]].map(([x, y]) => {
      const length = Math.hypot(x, y);
      return piece(cylinder(0.007, 0.01, length, 6), "#2e1065", [x / 2, y / 2, 0], [0, 0, -Math.atan2(x, y)]);
    });
    const flat = group(membrane, bones);
    flat.scale.x = s;
    return placeWing(flat, s, { y: -0.02, turn: 0.5, size: 1.5 });
  }),
  "alas-mariposa": wing((s) =>
    placeWing(
      group(
        piece(sphere(1), "#f472b6", [0.14 * s, 0.14, 0], [0, 0, -s * 0.5], [0.17, 0.115, 0.012]),
        piece(sphere(0.045), "#fde047", [0.16 * s, 0.15, 0.012], [0, 0, 0], [1, 1, 0.4], { ink: false }),
        piece(sphere(1), "#7dd3fc", [0.1 * s, -0.04, 0], [0, 0, s * 0.45], [0.1, 0.075, 0.012]),
      ),
    s,
    { x: 0.04, y: -0.04, turn: 0.4, size: 1.6 },
    )),
  espada: () =>
    slung(
      group(
        piece(box(0.06, 0.5, 0.014), "#cbd5e1", [0, 0.28, 0], [0, 0, 0], [1, 1, 1], { metal: 0.3, rough: 0.3 }),
        piece(cone(0.02, 0.06, 4), "#cbd5e1", [0, 0.56, 0], [0, 0, 0], [1, 1, 0.25], { metal: 0.3 }),
        piece(box(0.13, 0.025, 0.03), GOLD, [0, 0.02, 0], [0, 0, 0], [1, 1, 1], { metal: 0.3 }),
        piece(cylinder(0.014, 0.014, 0.11, 8), "#7c2d12", [0, -0.045, 0]),
        piece(sphere(0.024), GOLD, [0, -0.115, 0], [0, 0, 0], [1, 1, 1], { metal: 0.3 }),
      ),
      0.22,
      Math.PI - 0.7,
    ),
  katana: () =>
    slung(
      group(
        piece(box(0.026, 0.52, 0.008), "#e5e7eb", [0, 0.3, 0], [0, 0, 0], [1, 1, 1], { metal: 0.3, rough: 0.25 }),
        piece(cylinder(0.04, 0.04, 0.012, 14), "#7f1d1d", [0, 0.04, 0], [Math.PI / 2, 0, 0]),
        piece(cylinder(0.014, 0.014, 0.16, 8), "#18181b", [0, -0.04, 0]),
        piece(cylinder(0.0155, 0.0155, 0.018, 8), "#b91c1c", [0, -0.01, 0]),
        piece(cylinder(0.0155, 0.0155, 0.018, 8), "#b91c1c", [0, -0.07, 0]),
      ),
      0.23,
      -(Math.PI - 0.75),
    ),
  escudo: () =>
    group(
      piece(cylinder(0.19, 0.19, 0.025, 28), "#b91c1c", [0, 0, 0], [Math.PI / 2, 0, 0]),
      piece(torus(0.19, 0.013), GOLD, [0, 0, 0], [0, 0, 0], [1, 1, 1], { metal: 0.3 }),
      piece(sphere(0.06), GOLD, [0, 0, -0.022], [0, 0, 0], [1, 1, 0.5], { metal: 0.3 }),
    )
      .translateZ(-0.155)
      .translateY(-0.1),
  mochila: () =>
    group(
      piece(box(0.22, 0.28, 0.1), "#f97316", [0, -0.02, -0.185]),
      piece(box(0.17, 0.12, 0.03), "#c2410c", [0, -0.06, -0.245]),
      piece(box(0.025, 0.3, 0.012), "#9a3412", [0.07, 0.0, -0.125], [0, 0, 0.1]),
      piece(box(0.025, 0.3, 0.012), "#9a3412", [-0.07, 0.0, -0.125], [0, 0, -0.1]),
    ),
  // Mochila con forma de estrella, con bolsillo, asa y tirantes.
  "mochila-estrella": () =>
    group(
      place(inkedStar(0.135, 0.09, "#facc15", { rough: 0.4 }, { round: 0.2 }, -1), [0, -0.015, -0.187]),
      place(inkedStar(0.078, 0.018, "#ca8a04", { rough: 0.5 }, { round: 0.22 }, -1), [0, -0.02, -0.241]),
      piece(torus(0.032, 0.0065, Math.PI), "#a16207", [0, 0.12, -0.187], [0, 0, 0], [1, 1, 1], { ink: false }),
      piece(box(0.022, 0.28, 0.01), "#a16207", [0.062, 0.0, -0.13], [0, 0, 0.09], [1, 1, 1], { ink: false }),
      piece(box(0.022, 0.28, 0.01), "#a16207", [-0.062, 0.0, -0.13], [0, 0, -0.09], [1, 1, 1], { ink: false }),
    ),
  arco: () =>
    slung(
      group(
        piece(torus(0.28, 0.012, Math.PI), "#92400e", [0, 0, 0], [0, 0, -Math.PI / 2], [1, 1, 1], { rough: 0.7 }),
        piece(cylinder(0.003, 0.003, 0.56, 4), "#f5f5f4", [0, 0, 0], [0, 0, 0], [1, 1, 1], { ink: false }),
      ),
      0,
      0.5,
      { y: -0.08 },
    ),
};

// Pegatina en el moflete (el izquierdo del personaje): pegada a la cara y mirando hacia fuera. Borde blanco, estrella
// amarilla y un brillito, sin trazo negro (es una pegatina plana y fina).
const cheekSticker = () => {
  const center = new THREE.Vector3(0, 0.235, 0);
  const normal = new THREE.Vector3(0.42, -0.44, 0.8).normalize();
  const holder = group(
    piece(starGeometry(0.052, 0.006, { round: 0.26 }), "#ffffff", [0, 0, 0], [0, 0, 0], [1, 1, 1], { ink: false, rough: 0.3 }),
    piece(starGeometry(0.041, 0.008, { round: 0.26 }), "#facc15", [0, 0, 0.003], [0, 0, 0], [1, 1, 1], { ink: false, rough: 0.28, emissive: "#f59e0b" }),
  );
  // Un poco girada, como si se hubiera pegado a mano.
  holder.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
  holder.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -0.16));
  holder.position.copy(center).addScaledVector(normal, 0.2395);
  return holder;
};

// Cara (hueso `Head`). La cara del modelo está en z ≈ +0.22; los ojos, a y ≈ 0.27; la boca, a y ≈ 0.11.
const FACE = {
  "pegatina-estrella": cheekSticker,
  "nariz-payaso": () => piece(sphere(0.042), "#ef4444", [0, 0.185, 0.232], [0, 0, 0], [1, 1, 0.9], { rough: 0.35 }),
  "parche-pirata": () =>
    group(
      piece(sphere(0.06), "#18181b", [0.085, 0.27, 0.205], [0, 0.35, 0], [1.1, 0.95, 0.35]),
      piece(torus(0.236, 0.007), "#18181b", [0, 0.31, 0], [Math.PI / 2 - 0.35, 0, 0.0], [1, 0.98, 1], { ink: false }),
    ),
  "bigote-falso": () =>
    group(both((s) => piece(sphere(0.028), "#27272a", [0.033 * s, 0.152, 0.224], [0, 0, s * 0.3], [1.3, 0.45, 0.5], { ink: false }))),
};

const scarf = (color, trim) => () =>
  group(
    piece(torus(0.088, 0.034), color, [0, 0.07, 0], [Math.PI / 2 - 0.1, 0, 0], [1.4, 0.95, 1.3]),
    piece(box(0.08, 0.26, 0.026), color, [0.07, -0.05, 0.1], [0.12, 0, -0.1]),
    piece(box(0.082, 0.02, 0.028), trim, [0.074, -0.15, 0.108], [0.12, 0, -0.1]),
  );

const NECK = {
  "bufanda-roja": scarf("#dc2626", "#f4f4f5"),
  "bufanda-azul": scarf("#2563eb", "#f4f4f5"),
  pajarita: () =>
    group(
      both((s) => piece(cone(0.045, 0.085, 3), "#dc2626", [0.05 * s, 0.075, 0.1], [0, 0, s * Math.PI / 2], [1, 1, 0.55])),
      piece(sphere(0.022), "#991b1b", [0, 0.075, 0.108]),
    ),
  "medalla-oro": () =>
    group(
      piece(torus(0.09, 0.005), "#dc2626", [0, 0.085, 0.01], [Math.PI / 2 - 0.35, 0, 0], [1, 1, 1], { ink: false }),
      piece(cylinder(0.04, 0.04, 0.012, 18), GOLD, [0, -0.03, 0.12], [Math.PI / 2 - 0.1, 0, 0], [1, 1, 1], { metal: 0.3, rough: 0.3 }),
      piece(sphere(0.014), "#fff3b0", [0, -0.03, 0.128], [0, 0, 0], [1, 1, 0.4], { ink: false }),
    ),
  // Cadena fina dorada con una estrella de colgante y un brillito.
  "collar-estrella": () =>
    group(
      piece(torus(0.09, 0.0055), GOLD, [0, 0.085, 0.01], [Math.PI / 2 - 0.35, 0, 0], [1, 1, 1], { ink: false, metal: 0.4, rough: 0.3 }),
      place(inkedStar(0.064, 0.02, GOLD, { metal: 0.45, rough: 0.28 }, { round: 0.24 }), [0, -0.05, 0.126], [-0.12, 0, 0]),
      piece(sphere(0.0095), "#fff7c2", [0, -0.047, 0.141], [0, 0, 0], [1, 1, 0.5], { ink: false, emissive: "#fde68a" }),
    ),
  "collar-flores": () =>
    group(
      Array.from({ length: 9 }, (_, index) => {
        const angle = (index / 9) * Math.PI * 2;
        return piece(sphere(0.026), ["#f472b6", "#fde047", "#fb923c"][index % 3], [Math.sin(angle) * 0.1, 0.075, Math.cos(angle) * 0.115]);
      }),
    ),
};

// Cola (hueso `pelvis`): sale por detrás, a la altura de la cintura.
const TAIL = {
  "cola-gato": () => tube([[0, 0.0, -0.12], [0, -0.04, -0.28], [0.02, 0.08, -0.42], [0.1, 0.24, -0.43], [0.07, 0.4, -0.36]], 0.032, "#3f3f46"),
  "cola-zorro": () => {
    const spine = new THREE.CatmullRomCurve3([[0, 0.0, -0.12], [0, -0.03, -0.3], [0, -0.1, -0.46], [0, -0.05, -0.62]].map((p) => new THREE.Vector3(...p)));
    return group(
      Array.from({ length: 8 }, (_, index) => {
        const t = index / 7;
        const at = spine.getPoint(t);
        const radius = 0.05 + 0.07 * Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.85);
        return piece(sphere(radius), t > 0.72 ? "#fafafa" : "#f97316", [at.x, at.y, at.z], [0, 0, 0], [1, 1, 1.2]);
      }),
    );
  },
  "cola-diablo": () =>
    group(
      tube([[0, 0.0, -0.12], [0, -0.04, -0.28], [0.05, 0.1, -0.4], [-0.02, 0.26, -0.4]], 0.022, "#d4141f"),
      piece(cone(0.07, 0.13, 3), "#d4141f", [-0.02, 0.35, -0.4], [0, 0, 0.1], [1, 1, 0.3]),
    ),
  "cola-dragon": () =>
    group(
      tube([[0, 0.0, -0.12], [0, -0.06, -0.3], [0.05, -0.04, -0.46], [0.02, 0.1, -0.56]], 0.045, "#22c55e"),
      [0.2, 0.45, 0.7].map((t, index) => piece(cone(0.026, 0.08, 6), "#15803d", [0.04 * t, -0.04 + 0.12 * t * t + 0.045, -0.2 - 0.34 * t], [0, 0, 0], [1, 1 - index * 0.1, 1])),
      piece(cone(0.06, 0.13, 4), "#15803d", [0.02, 0.15, -0.56], [0, 0, 0.1], [1, 1, 0.35]),
    ),
};

const BUILDERS = {
  head: { bone: "Head", items: HEAD },
  back: { bone: "spine_03", items: BACK },
  face: { bone: "Head", items: FACE },
  neck: { bone: "spine_03", items: NECK },
  tail: { bone: "pelvis", items: TAIL },
};

export const ACCESSORY_BUILDERS = Object.fromEntries(Object.entries(BUILDERS).map(([kind, { items }]) => [kind, Object.keys(items)]));

// Cuelga de los huesos de `model` lo que lleva `look` (acc_head, acc_back…). Devuelve las mallas que ha creado.
// `headLift`: metros que sube lo de la cabeza (cuando el peinado tiene volumen, para que no se hunda en el pelo).
export function attachAccessories(model, look, { headLift = 0 } = {}) {
  const created = [];
  Object.entries(BUILDERS).forEach(([kind, { bone, items }]) => {
    const id = look[`acc_${kind}`];
    const build = id && id !== "none" ? items[id] : null;
    const parent = build ? model.getObjectByName(bone) : null;
    if (!build || !parent) return;
    const holder = build();
    holder.name = `Acc_${kind}`;
    if (kind === "head") holder.position.y += headLift;
    parent.add(holder);
    holder.traverse((object) => {
      if (object.isMesh) created.push(object);
    });
  });
  return created;
}
