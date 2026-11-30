import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { canvasTexture, studioLighting } from "@/app/character/character3D.js";
import { gestureDuration } from "@/app/character/gestureTimes.js";
import { HAIR_COLORS, HAIR_STYLES, SKINS } from "@/app/character/looks.js";
import { createPoser } from "../editor-gestos/realPlayer.js";

// Prototipo F0 del personaje modular (docs/personaje-glb.md). Fuera de la app: solo con `npm run dev`.

// ---------- Lo que debe traer el .glb (para comprobarlo) ----------
const SIDES = ["l", "r"];
const REQUIRED_BONES = [
  "root", "pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "Head",
  ...SIDES.flatMap((s) => [`clavicle_${s}`, `upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`, `thigh_${s}`, `calf_${s}`, `foot_${s}`, `ball_${s}`]),
  ...SIDES.flatMap((s) => ["thumb", "index", "middle", "ring", "pinky"].flatMap((f) => [`${f}_01_${s}`, `${f}_02_${s}`, `${f}_03_${s}`, `${f}_04_leaf_${s}`])),
];
const REQUIRED_MESHES = ["Body", "HeadMesh", "Hand_L", "Hand_R", "Shirt", "Shorts", "Number_Back"];
const OPTIONAL_MESHES = ["Number_Front", "Ears", "KneePad_L", "KneePad_R", "Wristband_L", "Wristband_R", "Headband"];
const REQUIRED_MATERIALS = ["M_Skin", "M_Face", "M_Shirt", "M_Shorts", "M_Socks", "M_Shoes", "M_Hair", "M_NumberBack"];
const OPTIONAL_MATERIALS = ["M_Hair2", "M_Trim", "M_Sole", "M_NumberFront", "M_KneePad", "M_Wristband", "M_Headband", "M_GlassesFrame", "M_GlassesLens", "M_Crown"];
const MORPHS = ["Weight", "Muscle", "Blink_L", "Blink_R", "Smile", "Grin", "MouthOpen", "Focus", "BrowsUp", "Surprise", "Shout"];
// Lo que conserva su brillo (no pasa a bandas).
const SHINY = new Set(["M_Crown", "M_GlassesFrame", "M_GlassesLens"]);

// ---------- Maqueta con los mismos nombres (mientras no hay .glb) ----------
// T-pose, mirando a +z, izquierda del personaje = +x, pelvis a 0,95 m. Manos redondas flotantes, sin brazos.
function buildMockup(female = false) {
  const root = new THREE.Group();
  root.name = "Scene";
  const bones = {};
  const bone = (name, parent, at) => {
    const b = new THREE.Bone();
    b.name = name;
    b.userData.world = new THREE.Vector3(...at);
    b.position.copy(b.userData.world).sub(parent ? bones[parent].userData.world : new THREE.Vector3());
    if (parent) bones[parent].add(b);
    bones[name] = b;
    return b;
  };
  // Proporciones cartoon: cabeza enorme (casi un tercio de la altura), tronco corto en forma de judía, piernas
  // cortas, zapatillas grandes y manos redondas flotantes. Pelvis a 0,68 m (las posturas se escalan con ella).
  root.add(bone("root", null, [0, 0, 0]));
  bone("pelvis", "root", [0, 0.68, 0]);
  bone("spine_01", "pelvis", [0, 0.74, 0]);
  bone("spine_02", "spine_01", [0, 0.84, 0]);
  bone("spine_03", "spine_02", [0, 0.95, 0]);
  bone("neck_01", "spine_03", [0, 1.04, 0]);
  bone("Head", "neck_01", [0, 1.08, 0]);
  const armY = 0.98;
  SIDES.forEach((s, i) => {
    const x = i === 0 ? 1 : -1;
    bone(`clavicle_${s}`, "spine_03", [x * 0.04, armY, 0]);
    bone(`upperarm_${s}`, `clavicle_${s}`, [x * 0.14, armY, 0]);
    bone(`lowerarm_${s}`, `upperarm_${s}`, [x * 0.32, armY, 0]);
    bone(`hand_${s}`, `lowerarm_${s}`, [x * 0.5, armY, 0]);
    [["index", 0.02], ["middle", 0], ["ring", -0.018], ["pinky", -0.034]].forEach(([f, z]) => {
      bone(`${f}_01_${s}`, `hand_${s}`, [x * 0.55, armY, z]);
      bone(`${f}_02_${s}`, `${f}_01_${s}`, [x * 0.575, armY, z]);
      bone(`${f}_03_${s}`, `${f}_02_${s}`, [x * 0.6, armY, z]);
      bone(`${f}_04_leaf_${s}`, `${f}_03_${s}`, [x * 0.62, armY, z]);
    });
    bone(`thumb_01_${s}`, `hand_${s}`, [x * 0.52, armY - 0.01, 0.028]);
    bone(`thumb_02_${s}`, `thumb_01_${s}`, [x * 0.54, armY - 0.01, 0.045]);
    bone(`thumb_03_${s}`, `thumb_02_${s}`, [x * 0.555, armY - 0.01, 0.058]);
    bone(`thumb_04_leaf_${s}`, `thumb_03_${s}`, [x * 0.57, armY - 0.01, 0.066]);
    bone(`thigh_${s}`, "pelvis", [x * 0.085, 0.66, 0]);
    bone(`calf_${s}`, `thigh_${s}`, [x * 0.085, 0.36, 0]);
    bone(`foot_${s}`, `calf_${s}`, [x * 0.085, 0.07, 0]);
    bone(`ball_${s}`, `foot_${s}`, [x * 0.085, 0.02, 0.11]);
  });

  const materials = {};
  const mat = (name, color, extra = {}) => {
    if (!materials[name]) materials[name] = new THREE.MeshStandardMaterial({ name, color, roughness: 0.8, ...extra });
    return materials[name];
  };
  // Una pieza rígida pegada a un hueso, colocada en coordenadas del modelo.
  const put = (boneName, name, geometry, material, at, { rot = [0, 0, 0], scale = [1, 1, 1] } = {}) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.position.set(...at).sub(bones[boneName].userData.world);
    mesh.rotation.set(...rot);
    mesh.scale.set(...scale);
    mesh.castShadow = true;
    bones[boneName].add(mesh);
    return mesh;
  };
  const group = (boneName, name) => {
    const g = new THREE.Group();
    g.name = name;
    bones[boneName].add(g);
    g.position.copy(bones[boneName].userData.world).negate();
    return g;
  };
  const skin = mat("M_Skin", 0xf1c7a5);
  const shirt = mat("M_Shirt", 0x1f6feb);
  // Cabeza: centro y radio. Los peinados y accesorios se dibujan para una cabeza de 0,17 y se agrandan (fitHead).
  const head = 1.3;
  const headR = 0.25;
  const grow = headR / 0.17;
  const fitHead = (g) => g.children.forEach((mesh) => {
    mesh.position.set(mesh.position.x * grow, head + (mesh.position.y - head) * grow, mesh.position.z * grow);
    mesh.scale.multiplyScalar(grow);
  });
  // Cabeza grande y redonda; la cara es un casquete delante con la textura dibujada.
  put("Head", "HeadMesh", new THREE.SphereGeometry(headR, 44, 30), skin, [0, head, 0], { scale: [1.04, 1, 0.97] });
  put("Head", "HeadMesh", new THREE.SphereGeometry(headR * 1.006, 44, 30, Math.PI / 2 - 0.95, 1.9, Math.PI / 2 - 0.85, 1.7), mat("M_Face", 0xffffff, { transparent: true }), [0, head, 0], { scale: [1.04, 1, 0.97] });
  put("neck_01", "Body", new THREE.CylinderGeometry(0.04, 0.045, 0.08, 16), skin, [0, 1.06, 0]);
  // Camiseta en forma de judía, cuello y dorsales.
  put("spine_02", "Shirt", new THREE.CapsuleGeometry(0.16, 0.12, 8, 24), shirt, [0, 0.86, 0], { scale: [female ? 0.93 : 1, 1, 0.8] });
  put("spine_03", "Shirt", new THREE.TorusGeometry(0.055, 0.016, 8, 24), mat("M_Trim", 0xffffff), [0, 1.0, 0.004], { rot: [Math.PI / 2, 0, 0] });
  put("spine_03", "Number_Back", new THREE.PlaneGeometry(0.18, 0.18), mat("M_NumberBack", 0xffffff, { transparent: true }), [0, 0.88, -0.131], { rot: [0, Math.PI, 0] });
  put("spine_03", "Number_Front", new THREE.PlaneGeometry(0.08, 0.08), mat("M_NumberFront", 0xffffff, { transparent: true }), [0.05, 0.93, 0.124]);
  // Pantalón.
  put("pelvis", "Shorts", new THREE.CylinderGeometry(0.155, 0.17, 0.13, 24), mat("M_Shorts", 0x111827), [0, 0.68, 0], { scale: [1, 1, 0.8] });
  SIDES.forEach((s, i) => {
    const x = i === 0 ? 0.085 : -0.085;
    const S = s.toUpperCase();
    put(`thigh_${s}`, "Shorts", new THREE.CylinderGeometry(0.08, 0.075, 0.12, 18), mat("M_Shorts", 0x111827), [x, 0.59, 0]);
    // Piernas cortas, medias y zapatillas grandes.
    put(`thigh_${s}`, "Body", new THREE.CapsuleGeometry(0.056, 0.12, 6, 16), skin, [x, 0.47, 0]);
    put(`calf_${s}`, "Body", new THREE.CapsuleGeometry(0.05, 0.14, 6, 16), skin, [x, 0.22, 0]);
    put(`calf_${s}`, "Body", new THREE.CylinderGeometry(0.054, 0.05, 0.1, 16), mat("M_Socks", 0xf4f4f5), [x, 0.12, 0]);
    put(`foot_${s}`, "Body", new THREE.CapsuleGeometry(0.075, 0.14, 6, 16), mat("M_Shoes", 0xffffff), [x, 0.065, 0.045], { rot: [Math.PI / 2, 0, 0], scale: [1, 1, 0.8] });
    put(`foot_${s}`, "Body", new THREE.BoxGeometry(0.13, 0.03, 0.3), mat("M_Sole", 0xff6a2b), [x, 0.015, 0.045]);
    put(`calf_${s}`, `KneePad_${S}`, new THREE.CylinderGeometry(0.066, 0.064, 0.07, 18), mat("M_KneePad", 0x18181b), [x, 0.36, 0.004]);
    // Mano redonda flotante, grande.
    put(`hand_${s}`, `Hand_${S}`, new THREE.SphereGeometry(0.085, 24, 18), skin, [i === 0 ? 0.55 : -0.55, armY, 0]);
  });
  // Peinados (uno visible a la vez), todos colgando del hueso de la cabeza.
  const hairMat = mat("M_Hair", 0x2b1d16);
  const cap = (r, theta) => new THREE.SphereGeometry(r, 36, 20, 0, Math.PI * 2, 0, theta);
  const hairs = {
    corto: [[cap(0.178, 1.15), [0, head + 0.005, -0.01]], [new THREE.SphereGeometry(0.06, 14, 10), [-0.05, head + 0.15, 0.1], [1.4, 0.7, 1]]],
    rapado: [[cap(0.173, 1.3), [0, head, -0.005]]],
    tupe: [[cap(0.178, 1.1), [0, head + 0.005, -0.01]], [new THREE.SphereGeometry(0.075, 18, 14), [0, head + 0.15, 0.08], [1.3, 0.8, 1]]],
    rizos: [[cap(0.18, 1.2), [0, head + 0.01, -0.01]], ...Array.from({ length: 9 }, (_, k) => [new THREE.SphereGeometry(0.05, 12, 10), [Math.cos(k * 0.7) * 0.12, head + 0.12 + (k % 3) * 0.02, Math.sin(k * 0.7) * 0.12 - 0.02]])],
    raya: [[cap(0.178, 1.15), [0, head + 0.005, -0.01]], [new THREE.BoxGeometry(0.2, 0.05, 0.12), [0.04, head + 0.14, 0.06], [1, 1, 1], [0, 0, -0.25]]],
    coleta: [[cap(0.178, 1.2), [0, head + 0.005, -0.01]], [new THREE.CapsuleGeometry(0.045, 0.2, 6, 12), [0, head - 0.02, -0.2], [1, 1, 1], [0.5, 0, 0]]],
    "moño": [[cap(0.178, 1.2), [0, head + 0.005, -0.01]], [new THREE.SphereGeometry(0.07, 18, 14), [0, head + 0.16, -0.1]]],
    melena: [[cap(0.18, 1.25), [0, head + 0.005, -0.01]], [new THREE.CylinderGeometry(0.17, 0.2, 0.3, 28, 1, true, Math.PI * 0.35, Math.PI * 1.3), [0, head - 0.1, -0.01]]],
    trenza: [[cap(0.178, 1.2), [0, head + 0.005, -0.01]], ...Array.from({ length: 5 }, (_, k) => [new THREE.SphereGeometry(0.042 - k * 0.004, 12, 10), [0, head - 0.06 - k * 0.065, -0.17 - k * 0.012]])],
    media: [[cap(0.18, 1.25), [0, head + 0.005, -0.01]], [new THREE.CylinderGeometry(0.17, 0.19, 0.18, 28, 1, true, Math.PI * 0.35, Math.PI * 1.3), [0, head - 0.05, -0.01]]],
  };
  Object.entries(hairs).forEach(([id, pieces]) => {
    const g = group("Head", `Hair_${id}`);
    pieces.forEach(([geometry, at, scale = [1, 1, 1], rot = [0, 0, 0]]) => {
      const mesh = new THREE.Mesh(geometry, hairMat);
      mesh.position.set(...at);
      mesh.scale.set(...scale);
      mesh.rotation.set(...rot);
      mesh.castShadow = true;
      g.add(mesh);
    });
    fitHead(g);
  });
  // Accesorios de la tienda.
  const piece = (geometry, material, at, rot = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...at);
    mesh.rotation.set(...rot);
    mesh.castShadow = true;
    return mesh;
  };
  const band = group("Head", "Headband");
  band.add(piece(new THREE.TorusGeometry(0.172, 0.02, 8, 36), mat("M_Headband", 0xff3800), [0, head + 0.06, 0], [Math.PI / 2 - 0.15, 0, 0]));
  fitHead(band);
  const glasses = group("Head", "Glasses_deporte");
  glasses.add(piece(new THREE.BoxGeometry(0.26, 0.05, 0.04), mat("M_GlassesLens", 0x0c0c10, { metalness: 0.6, roughness: 0.1 }), [0, head + 0.01, 0.16]));
  fitHead(glasses);
  const crown = group("Head", "Crown_gold");
  crown.add(piece(new THREE.CylinderGeometry(0.1, 0.09, 0.07, 10, 1, true), mat("M_Crown", 0xf5c542, { metalness: 0.9, roughness: 0.25, side: THREE.DoubleSide }), [0, head + 0.2, -0.01]));
  fitHead(crown);
  skinPieces(root, bones);
  return root;
}

// Las piezas del cuerpo pasan a mallas con piel (como saldrían de Blender): una por nombre de objeto, con sus
// materiales, y cada vértice pegado a su hueso. Lo rígido (pelo, gafas, cinta, corona) sigue colgando del hueso.
function skinPieces(root, bones) {
  root.updateMatrixWorld(true);
  const order = Object.values(bones);
  const skeleton = new THREE.Skeleton(order);
  const byObject = new Map();
  root.traverse((object) => {
    if (!object.isMesh || !object.parent?.isBone) return;
    if (!byObject.has(object.name)) byObject.set(object.name, []);
    byObject.get(object.name).push(object);
  });
  byObject.forEach((pieces, name) => {
    const materials = [];
    const geometries = pieces.map((piece) => {
      const geometry = piece.geometry.clone();
      geometry.applyMatrix4(piece.matrixWorld);
      const boneIndex = order.indexOf(piece.parent);
      const count = geometry.attributes.position.count;
      geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Uint16Array(count * 4).map((_, k) => (k % 4 === 0 ? boneIndex : 0)), 4));
      geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(new Float32Array(count * 4).map((_, k) => (k % 4 === 0 ? 1 : 0)), 4));
      let slot = materials.indexOf(piece.material);
      if (slot < 0) slot = materials.push(piece.material) - 1;
      geometry.clearGroups();
      geometry.userData.slot = slot;
      return geometry;
    });
    const merged = mergeGeometries(geometries, false);
    // Un grupo por trozo con el hueco de su material (varios trozos pueden compartir material).
    let start = 0;
    geometries.forEach((geometry) => {
      const count = geometry.index ? geometry.index.count : geometry.attributes.position.count;
      merged.addGroup(start, count, geometry.userData.slot);
      start += count;
    });
    const mesh = new THREE.SkinnedMesh(merged, materials.length === 1 ? materials[0] : materials);
    mesh.name = name;
    mesh.castShadow = true;
    root.add(mesh);
    mesh.bind(skeleton, new THREE.Matrix4());
    pieces.forEach((piece) => piece.parent.remove(piece));
  });
}

// El .glb maestro de la maqueta (para abrirlo en Blender y mejorarlo).
export async function exportMockup() {
  const scene = new THREE.Scene();
  scene.add(buildMockup());
  return new GLTFExporter().parseAsync(scene, { binary: true });
}

// ---------- Sombreado por bandas y trazo ----------
const toonSteps = (levels) => {
  const data = new Uint8Array(levels.flatMap((level) => [level, level, level, 255]));
  const texture = new THREE.DataTexture(data, levels.length, 1, THREE.RGBAFormat);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
};
// Cartoon: solo dos tonos (luz y sombra) y un trazo más grueso que el de la app.
const BANDS = toonSteps([165, 255]);
const INK = (() => {
  const material = new THREE.MeshBasicMaterial({ color: 0x120d0a, side: THREE.BackSide });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      "#include <project_vertex>",
      `vec4 mvPosition = modelViewMatrix * vec4( transformed, 1.0 );
      mvPosition.xyz += normalize( normalMatrix * normal ) * ( 0.008 + 0.0018 * -mvPosition.z );
      gl_Position = projectionMatrix * mvPosition;`,
    );
  };
  material.customProgramCacheKey = () => "personaje-ink";
  return material;
})();
const FLAT = toonSteps([255]);

// Convierte los materiales a bandas (uno por nombre, compartido: cambiar M_Skin cambia todo lo que la lleva) y
// añade el trazo. Devuelve los materiales por nombre y lo encontrado, para comprobar el .glb.
function dress(root) {
  const byName = new Map();
  const found = { bones: new Set(), meshes: new Set(), materials: new Set(), morphs: new Set() };
  const meshes = [];
  root.traverse((object) => {
    if (object.isBone) found.bones.add(object.name);
    if (object.name) found.meshes.add(object.name.replace(/_\d+$/, ""));
    if (object.isMesh) meshes.push(object);
  });
  meshes.forEach((mesh) => {
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const converted = list.map((material) => {
      const name = material.name || "sin nombre";
      found.materials.add(name);
      if (SHINY.has(name) || material.metalness >= 0.5) return material;
      if (!byName.has(name)) {
        byName.set(name, new THREE.MeshToonMaterial({
          name,
          color: material.color,
          map: material.map,
          transparent: material.transparent,
          side: material.side,
          gradientMap: name === "M_Face" ? FLAT : BANDS,
        }));
      }
      return byName.get(name);
    });
    mesh.material = Array.isArray(mesh.material) ? converted : converted[0];
    Object.keys(mesh.morphTargetDictionary ?? {}).forEach((name) => found.morphs.add(name));
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    // Trazo: no en la cara, el dorsal ni los cristales.
    const names = list.map((material) => material.name);
    if (names.some((name) => ["M_Face", "M_NumberBack", "M_NumberFront", "M_GlassesLens"].includes(name))) return;
    if (mesh.isSkinnedMesh) {
      const hull = new THREE.SkinnedMesh(mesh.geometry, INK);
      hull.morphTargetInfluences = mesh.morphTargetInfluences;
      hull.morphTargetDictionary = mesh.morphTargetDictionary;
      hull.position.copy(mesh.position);
      hull.quaternion.copy(mesh.quaternion);
      hull.scale.copy(mesh.scale);
      hull.frustumCulled = false;
      mesh.parent.add(hull);
      hull.bind(mesh.skeleton, mesh.bindMatrix);
    } else {
      const hull = new THREE.Mesh(mesh.geometry, INK);
      mesh.add(hull);
    }
  });
  return { byName, found };
}

// ---------- Cara dibujada (M_Face) ----------
// Ojos grandes con brillo, cejas gruesas y boca, en el estilo de dibujo. `look` mueve las pupilas.
function drawFace(context, w, h, { mood, blink, look }) {
  context.clearRect(0, 0, w, h);
  const ink = "#16110e";
  const eyeY = h * 0.5;
  [-1, 1].forEach((side) => {
    const x = w / 2 + side * w * 0.17;
    if (blink || mood === "contento") {
      context.strokeStyle = ink;
      context.lineWidth = 9;
      context.lineCap = "round";
      context.beginPath();
      if (mood === "contento") context.arc(x, eyeY + 10, 26, Math.PI * 1.1, Math.PI * 1.9);
      else context.arc(x, eyeY - 10, 26, Math.PI * 0.15, Math.PI * 0.85);
      context.stroke();
    } else {
      const ry = mood === "sorprendido" ? 52 : mood === "concentrado" ? 36 : 46;
      context.fillStyle = "#ffffff";
      context.strokeStyle = ink;
      context.lineWidth = 7;
      context.beginPath();
      context.ellipse(x, eyeY, 34, ry, 0, 0, Math.PI * 2);
      context.fill();
      context.stroke();
      const px = x + look.x * 10;
      const py = eyeY + look.y * 10;
      context.fillStyle = ink;
      context.beginPath();
      context.ellipse(px, py, 18, mood === "concentrado" ? 20 : 25, 0, 0, Math.PI * 2);
      context.fill();
      context.fillStyle = "#ffffff";
      context.beginPath();
      context.arc(px - 7, py - 10, 7, 0, Math.PI * 2);
      context.arc(px + 6, py + 8, 3, 0, Math.PI * 2);
      context.fill();
    }
    // Cejas.
    const tilt = { concentrado: 0.32, grito: 0.38, sorprendido: -0.12, contento: -0.08 }[mood] ?? 0;
    const lift = { sorprendido: -16, contento: -10, concentrado: 6, grito: 4 }[mood] ?? 0;
    context.save();
    context.translate(x, eyeY - 72 + lift);
    context.rotate(side * tilt);
    context.fillStyle = ink;
    context.beginPath();
    context.ellipse(0, 0, 40, 11, 0, 0, Math.PI * 2);
    context.fill();
    context.restore();
  });
  // Boca.
  context.strokeStyle = ink;
  context.fillStyle = "#5b1a1a";
  context.lineWidth = 7;
  context.lineCap = "round";
  const my = h * 0.8;
  context.beginPath();
  if (mood === "contento") {
    context.arc(w / 2, my - 18, 34, Math.PI * 0.1, Math.PI * 0.9);
    context.closePath();
    context.fill();
    context.stroke();
  } else if (mood === "grito" || mood === "sorprendido") {
    context.ellipse(w / 2, my, mood === "grito" ? 26 : 16, mood === "grito" ? 22 : 18, 0, 0, Math.PI * 2);
    context.fill();
    context.stroke();
  } else if (mood === "concentrado") {
    context.moveTo(w / 2 - 22, my);
    context.lineTo(w / 2 + 22, my - 2);
    context.stroke();
  } else {
    context.arc(w / 2, my - 22, 26, Math.PI * 0.25, Math.PI * 0.75);
    context.stroke();
  }
}

function numberCanvas(number, color) {
  return canvasTexture(256, 256, (context, w, h) => {
    context.clearRect(0, 0, w, h);
    context.fillStyle = color;
    context.strokeStyle = "rgba(0,0,0,0.35)";
    context.lineWidth = 8;
    context.font = "900 190px 'Bricolage Grotesque', Arial, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.strokeText(String(number), w / 2, h / 2 + 8);
    context.fillText(String(number), w / 2, h / 2 + 8);
  });
}

// ---------- Escena ----------
const stage = document.getElementById("stage");
const status = document.getElementById("status");
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
stage.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x14161b);
studioLighting(renderer, scene, 0.35);
scene.add(new THREE.HemisphereLight(0xfff6ea, 0x3a3550, 1.1));
const sun = new THREE.DirectionalLight(0xfff8f0, 1.9);
sun.position.set(2, 6, 4);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6 });
scene.add(sun);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), new THREE.MeshStandardMaterial({ color: 0xc9793f, roughness: 0.7 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 100);
camera.position.set(1.2, 1.2, 2.8);
const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.85, 0);
controls.enableDamping = true;
// Un balón que se mueve para que miren a algo.
const ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 24, 16), new THREE.MeshToonMaterial({ color: 0xfacc15, gradientMap: BANDS }));
scene.add(ball);

const resize = () => {
  renderer.setSize(stage.clientWidth, stage.clientHeight);
  camera.aspect = stage.clientWidth / Math.max(1, stage.clientHeight);
  camera.updateProjectionMatrix();
};
new ResizeObserver(resize).observe(stage);
resize();

// ---------- Cargar ----------
async function loadSource() {
  try {
    const head = await fetch("./modelos/maestro.glb", { method: "HEAD" });
    if (head.ok && !(head.headers.get("content-type") ?? "").includes("text/html")) {
      const gltf = await new GLTFLoader().loadAsync("./modelos/maestro.glb");
      return { make: () => cloneSkinned(gltf.scene), label: "maestro.glb" };
    }
  } catch {
    // Sin archivo: maqueta.
  }
  return { make: () => buildMockup(), label: "maqueta (sin maestro.glb)" };
}

const players = [];
function addPlayer(source, at, primary = false) {
  const model = source.make();
  const group = new THREE.Group();
  group.add(model);
  group.position.copy(at);
  scene.add(group);
  const dressed = dress(model);
  const poser = createPoser(group, model, { useSavedPoses: false });
  const player = { group, model, poser, ...dressed, faceCanvas: null, faceTexture: null, primary, offset: Math.random() * 3000 };
  const faceMaterial = dressed.byName.get("M_Face");
  if (faceMaterial) {
    player.faceCanvas = document.createElement("canvas");
    player.faceCanvas.width = 512;
    player.faceCanvas.height = 256;
    player.faceTexture = new THREE.CanvasTexture(player.faceCanvas);
    player.faceTexture.colorSpace = THREE.SRGBColorSpace;
    faceMaterial.map = player.faceTexture;
    faceMaterial.color.set(0xffffff);
    faceMaterial.needsUpdate = true;
  }
  players.push(player);
  return player;
}

// ---------- Estado elegido ----------
const state = { action: null, mood: "auto", hair: "corto", extras: new Set(["KneePad"]), number: 7, started: performance.now() };
const ACTIONS = [[null, "Espera"], ["remate", "Remate"], ["saque", "Saque"], ["recepcion", "Recepción"], ["colocacion", "Colocación"], ["bloqueo", "Bloqueo"], ["brazos", "Celebrar"]];
const MOODS = ["auto", "normal", "concentrado", "contento", "sorprendido", "grito"];
const FOCUS = new Set(["remate", "saque", "recepcion", "colocacion", "bloqueo"]);

function applyLook(player) {
  player.model.traverse((object) => {
    if (object.name.startsWith("Hair_")) object.visible = object.name === `Hair_${state.hair}`;
    if (object.name.startsWith("KneePad")) object.visible = state.extras.has("KneePad");
    if (object.name === "Headband") object.visible = state.extras.has("Headband");
    if (object.name.startsWith("Glasses_")) object.visible = state.extras.has("Glasses");
    if (object.name.startsWith("Crown_")) object.visible = state.extras.has("Crown");
  });
  const back = player.byName.get("M_NumberBack");
  const front = player.byName.get("M_NumberFront");
  const trim = colors.M_Trim;
  if (back) {
    back.map?.dispose();
    back.map = numberCanvas(state.number, trim);
    back.color.set(0xffffff);
    back.needsUpdate = true;
  }
  if (front) {
    front.map?.dispose();
    front.map = numberCanvas(state.number, trim);
    front.color.set(0xffffff);
    front.needsUpdate = true;
  }
  Object.entries(colors).forEach(([name, hex]) => player.byName.get(name)?.color.set(hex));
}

// ---------- Panel ----------
const colors = { M_Skin: SKINS[0].hex, M_Hair: HAIR_COLORS[1].hex, M_Shirt: "#1f6feb", M_Trim: "#ffffff", M_Shorts: "#111827", M_Socks: "#f4f4f5", M_Shoes: "#ffffff", M_Sole: "#ff6a2b", M_KneePad: "#18181b", M_Headband: "#ff3800" };
const labels = { M_Skin: "Piel", M_Hair: "Pelo", M_Shirt: "Camiseta (club)", M_Trim: "Ribete y dorsal", M_Shorts: "Pantalón", M_Socks: "Medias", M_Shoes: "Zapatillas", M_Sole: "Suela", M_KneePad: "Rodilleras", M_Headband: "Cinta" };
const buttons = (container, items, isOn, onPick) => {
  const el = document.getElementById(container);
  el.innerHTML = "";
  items.forEach(([value, label]) => {
    const button = document.createElement("button");
    button.textContent = label;
    button.className = isOn(value) ? "on" : "";
    button.onclick = () => {
      onPick(value);
      refreshPanel();
    };
    el.appendChild(button);
  });
};
function refreshPanel() {
  buttons("actions", ACTIONS, (v) => state.action === v, (v) => {
    state.action = v;
    state.started = performance.now();
  });
  buttons("moods", MOODS.map((m) => [m, m === "auto" ? "Automática" : m]), (v) => state.mood === v, (v) => {
    state.mood = v;
  });
  buttons("hairs", HAIR_STYLES.map(({ id, label }) => [id, label]), (v) => state.hair === v, (v) => {
    state.hair = v;
    players.forEach(applyLook);
  });
  buttons("extras", [["KneePad", "Rodilleras"], ["Headband", "Cinta"], ["Glasses", "Gafas"], ["Crown", "Corona"]], (v) => state.extras.has(v), (v) => {
    if (state.extras.has(v)) state.extras.delete(v);
    else state.extras.add(v);
    players.forEach(applyLook);
  });
  const morphs = [...(players[0]?.found.morphs ?? [])];
  buttons("morphs", morphs.map((m) => [m, m]), (v) => state.morph === v, (v) => {
    state.morph = state.morph === v ? null : v;
  });
}
const colorBox = document.getElementById("colors");
Object.entries(labels).forEach(([name, label]) => {
  const row = document.createElement("label");
  row.className = "color";
  row.textContent = label;
  const input = document.createElement("input");
  input.type = "color";
  input.value = colors[name];
  input.oninput = () => {
    colors[name] = input.value;
    players.forEach(applyLook);
  };
  row.appendChild(input);
  colorBox.appendChild(row);
});
document.getElementById("number").oninput = (event) => {
  state.number = event.target.value;
  players.forEach(applyLook);
};

function report(found, label) {
  const check = (list, set) => list.map((name) => `${set.has(name) ? "✔" : "✘"} ${name}`).join("\n");
  const missing = (list, set) => list.filter((name) => !set.has(name));
  const hairs = HAIR_STYLES.filter(({ id }) => id !== "calvo").map(({ id }) => `Hair_${id}`);
  document.getElementById("checks").textContent = [
    `Modelo: ${label}`,
    `Huesos obligatorios: ${REQUIRED_BONES.length - missing(REQUIRED_BONES, found.bones).length}/${REQUIRED_BONES.length}`,
    missing(REQUIRED_BONES, found.bones).length ? `  faltan: ${missing(REQUIRED_BONES, found.bones).join(", ")}` : "",
    "Mallas:", check(REQUIRED_MESHES, found.meshes), check(OPTIONAL_MESHES, found.meshes),
    `Peinados: ${hairs.filter((n) => found.meshes.has(n)).length}/${hairs.length}`,
    "Materiales:", check(REQUIRED_MATERIALS, found.materials), check(OPTIONAL_MATERIALS, found.materials),
    `Expresiones (shape keys): ${MORPHS.filter((m) => found.morphs.has(m)).join(", ") || "ninguna (se usa la cara dibujada)"}`,
  ].filter(Boolean).join("\n");
}

// ---------- Bucle ----------
const source = await loadSource();
const main = addPlayer(source, new THREE.Vector3(0, 0, 0), true);
applyLook(main);
report(main.found, source.label);
refreshPanel();

document.getElementById("many").onclick = () => {
  if (players.length > 1) return;
  for (let index = 1; index < 12; index += 1) {
    const row = Math.floor((index - 1) / 6);
    const player = addPlayer(source, new THREE.Vector3(((index - 1) % 6) * 1.1 - 2.75, 0, -1.6 - row * 1.6));
    applyLook(player);
  }
  camera.position.set(0, 3.2, 6.5);
  controls.target.set(0, 0.9, -1.5);
};

let frames = 0;
let since = performance.now();
let fps = 0;
function tick(now) {
  const t = now / 1000;
  ball.position.set(Math.sin(t * 0.9) * 1.4, 1.8 + Math.sin(t * 1.7) * 0.6, 1.2 + Math.cos(t * 0.9) * 0.5);
  players.forEach((player) => {
    const actionName = state.action;
    let action = null;
    if (actionName) {
      const duration = gestureDuration(actionName, 1000);
      const progress = ((now - state.started + (player.primary ? 0 : player.offset)) % (duration + 600)) / duration;
      action = progress <= 1 ? { action: actionName, progress } : null;
    }
    player.poser.pose({ stride: 0, run: 0, amount: 0, action, time: now, lookAt: ball.position.clone() });
    // Cara: expresión, parpadeo y ojos al balón.
    if (player.faceCanvas) {
      const mood = state.mood !== "auto" ? state.mood : action && FOCUS.has(actionName) ? "concentrado" : actionName === "brazos" && action ? "contento" : "normal";
      const blink = (now + player.offset) % 4200 < 130;
      const head = player.poser.bones.Head.getWorldPosition(new THREE.Vector3());
      const toBall = ball.position.clone().sub(head);
      const look = { x: THREE.MathUtils.clamp(toBall.x * 0.8, -1, 1), y: THREE.MathUtils.clamp(-toBall.y * 0.8, -1, 1) };
      drawFace(player.faceCanvas.getContext("2d"), 512, 256, { mood, blink, look });
      player.faceTexture.needsUpdate = true;
    }
    player.model.traverse((object) => {
      if (!object.morphTargetDictionary) return;
      Object.entries(object.morphTargetDictionary).forEach(([name, index]) => {
        object.morphTargetInfluences[index] = state.morph === name ? 1 : 0;
      });
    });
  });
  controls.update();
  renderer.render(scene, camera);
  frames += 1;
  if (now - since > 1000) {
    fps = (frames * 1000) / (now - since);
    frames = 0;
    since = now;
    status.textContent = `${source.label} · ${players.length} jugador(es) · ${fps.toFixed(0)} FPS · ${renderer.info.render.calls} dibujos · ${(renderer.info.render.triangles / 1000).toFixed(0)}k triángulos`;
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
if (import.meta.env.DEV) window.__personaje = { players, state, scene, camera, renderer, controls, exportMockup };
