import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { characterModel } from "@/app/character/character3D.js";
import { createPoser } from "../../../tools/editor-gestos/realPlayer.js";
import modelUrl from "../../../tools/personaje-nuevo/modelos/maestro.glb?url";

// Carga una vez el personaje modelado (docs/personaje-glb.md). Al llegar, `createPlayer` lo usa para todos;
// `characterModel.version` cambia para que quien ya tenía jugadores los rehaga. Si falla, se queda el muñeco.
// Desactivado (30-11-2026): Marcos prefiere el muñeco de piezas. Para probar el modelo: USE_MODEL = true.
const USE_MODEL = false;

export const characterModelReady = import.meta.env.MODE === "test" || !USE_MODEL
  ? Promise.resolve(false)
  : new GLTFLoader().loadAsync(modelUrl).then(
    (gltf) => {
      characterModel.template = gltf.scene;
      characterModel.createPoser = createPoser;
      characterModel.version += 1;
      return true;
    },
    () => false,
  );
