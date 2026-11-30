import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { characterModel } from "@/app/character/character3D.js";
import { createPoser } from "../../../tools/editor-gestos/realPlayer.js";
import modelUrl from "../../../tools/personaje-nuevo/modelos/maestro.glb?url";

// Carga una vez el personaje modelado (docs/personaje-glb.md). Al llegar, `createPlayer` lo usa para todos;
// `characterModel.version` cambia para que quien ya tenía jugadores los rehaga. Si falla, se queda el muñeco.
// Personaje modelado en Blender (el muñeco de piezas queda de reserva si no carga).
const USE_MODEL = true;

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
