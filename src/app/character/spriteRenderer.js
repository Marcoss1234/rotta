// Dibuja un personaje de cuerpo entero visto un poco desde arriba (como desde la grada) y lo devuelve como imagen con
// fondo transparente: quieto y de frente, o en una postura de su zancada. Solo lo carga playerSprites.js cuando falta
// alguna imagen.
import * as THREE from "three";
import { characterModel, createPlayer, disposeObject, posePlayer, studioLighting } from "@/app/character/character3D.js";
import { characterModelReady } from "@/app/character/modelLoader.js";

// Tamaño de la imagen: de sobra para una figura de unos 100 px de alto (en el ordenador, hasta 150) en una pantalla de alta densidad.
const WIDTH = 160;
const HEIGHT = 240;
// Desde delante y algo por encima, como mira quien tiene la pista inclinada delante.
const VIEW = new THREE.Vector3(0, 0.42, 1).normalize();
const FOV = 26;
// Andando: un trote suave, y el cuerpo girado de tres cuartos hacia la izquierda de la pantalla (radianes).
const WALK_RUN = 0.35;
const WALK_TURN = 0.95;
// Si el modelo tarda en llegar, se dibuja con el muñeco de piezas (mejor eso que dejar la pista sin nadie).
const MODEL_WAIT_MS = 8000;

let stage = null;

function buildStage() {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(WIDTH, HEIGHT, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  studioLighting(renderer, scene, 0.5);
  renderer.toneMappingExposure = 0.95;
  scene.add(new THREE.HemisphereLight(0xfff3e8, 0x3a2a22, 0.7));
  const key = new THREE.DirectionalLight(0xfff1e4, 2.2);
  key.position.set(1.5, 4, 3);
  const fill = new THREE.DirectionalLight(0xffd9c2, 0.8);
  fill.position.set(-2.5, 1.6, 3);
  scene.add(key, fill);
  const camera = new THREE.PerspectiveCamera(FOV, WIDTH / HEIGHT, 0.1, 50);
  return { renderer, scene, camera, canvas };
}

// La postura se suaviza con el tiempo (fundidos): unas cuantas llamadas seguidas la dejan asentada. El reloj siempre
// avanza (si volviera atrás, el suavizado no se movería).
let clock = 0;
function settle(rig, base, lookAt) {
  for (let step = 0; step < 6; step += 1) {
    clock += 400;
    const options = { ...base, time: clock, lookAt };
    if (rig.real) rig.pose(options);
    else posePlayer(rig, options);
  }
  rig.group.updateMatrixWorld(true);
}

// La cámara se coloca con la medida del personaje quieto y de frente (con sus coronas, gorros o alas), con margen
// para los pies y las manos al dar el paso. Así todas sus imágenes salen del mismo tamaño y a la misma altura.
function frame(camera, box) {
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const tan = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  const distance = Math.max(size.y / 2 / tan, size.x / 2 / (tan * camera.aspect)) * 1.02 + size.z / 2;
  camera.position.copy(center).addScaledVector(VIEW, distance);
  camera.lookAt(center);
  camera.updateProjectionMatrix();
}

// walk: { phase } (radianes de la zancada) para una postura andando; sin walk, quieto y de frente.
export async function renderSprite(player, female, walk = null) {
  if (!characterModel.template) {
    await Promise.race([characterModelReady, new Promise((resolve) => setTimeout(resolve, MODEL_WAIT_MS))]);
  }
  try {
    stage ??= buildStage();
  } catch {
    return null; // Sin WebGL: la pista se queda con las chapas.
  }
  const { renderer, scene, camera, canvas } = stage;
  const element = { id: player.id, side: "home", name: player.name, label: "" };
  const data = { id: player.id, number: player.number, character: player.character ?? null, height_cm: player.height_cm ?? null, crown: player.crown ?? null };
  const rig = createPlayer(scene, element, data, player.position, female, { showLabel: false });
  if (!rig.group.parent) scene.add(rig.group);
  try {
    rig.group.scale.setScalar(rig.scale ?? 1);
    // Primero quieto y de frente, para medirlo.
    rig.group.rotation.y = Math.PI;
    settle(rig, { stride: 0, run: 0, amount: 0, action: null }, new THREE.Vector3(0, 1.6, 6));
    const box = new THREE.Box3().setFromObject(rig.group).expandByVector(new THREE.Vector3(0.1, 0.02, 0.1));
    if (walk) {
      rig.group.rotation.y = Math.PI - WALK_TURN;
      settle(rig, { stride: Math.sin(walk.phase), phase: walk.phase, run: WALK_RUN, amount: 1, action: null }, new THREE.Vector3(-6, 1.6, 4));
    }
    frame(camera, box);
    renderer.render(scene, camera);
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.9));
  } finally {
    scene.remove(rig.group);
    // El modelo de verdad comparte mallas y texturas con los demás: solo se libera el muñeco.
    if (!rig.real) disposeObject(rig.group);
  }
}
