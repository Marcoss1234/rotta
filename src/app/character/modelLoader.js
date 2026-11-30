import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { characterModel } from "@/app/character/character3D.js";
import { createPoser } from "../../../tools/editor-gestos/realPlayer.js";
import modelUrl from "../../../tools/personaje-nuevo/modelos/maestro.glb?url";

// El vértice central de la barbilla del modelo (justo bajo la boca, en x = 0, y ≈ 1,155, z ≈ 0,19) tiene la normal
// mirando hacia arriba, y sus vecinos hacia abajo. El trazo negro se estira por las normales y formaba una marca
// triangular negra bajo la boca (se veía al subir la boca). Se pone la normal como la de sus vecinos. Medido en el
// modelo; si se vuelve a exportar desde Blender, conviene arreglarlo allí (modelar_maestro.py).
export function fixChinNormal(scene) {
  scene.traverse((object) => {
    if (!object.isMesh || !object.name.startsWith("HeadMesh")) return;
    const { position, normal } = object.geometry.attributes;
    if (!position || !normal) return;
    for (let index = 0; index < position.count; index += 1) {
      const near = Math.abs(position.getX(index)) < 0.004 && Math.hypot(position.getY(index) - 1.155, position.getZ(index) - 0.19) < 0.004;
      if (near) normal.setXYZ(index, 0, -0.38, 0.925);
    }
    normal.needsUpdate = true;
  });
}

// Carga una vez el personaje modelado (docs/personaje-glb.md). Al llegar, `createPlayer` lo usa para todos;
// `characterModel.version` cambia para que quien ya tenía jugadores los rehaga. Si falla, se queda el muñeco.
// Personaje modelado en Blender (el muñeco de piezas queda de reserva si no carga).
const USE_MODEL = true;

export const characterModelReady = import.meta.env.MODE === "test" || !USE_MODEL
  ? Promise.resolve(false)
  : new GLTFLoader().loadAsync(modelUrl).then(
    (gltf) => {
      fixChinNormal(gltf.scene);
      characterModel.template = gltf.scene;
      characterModel.createPoser = createPoser;
      characterModel.version += 1;
      return true;
    },
    () => false,
  );
