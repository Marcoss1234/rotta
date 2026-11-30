import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { EXTRA_HAIR, EXTRA_HAIR_IDS, attachExtraHair } from "@/app/character/hair3D.js";
import { HAIR_STYLES } from "@/app/character/looks.js";

// Peinados que ya trae el modelo de Blender (no hace falta dibujarlos aquí).
const IN_MODEL = ["corto", "rapado", "tupe", "rizos", "raya", "coleta", "moño", "melena", "trenza", "media", "calvo"];

describe("peinados extra", () => {
  it("cada peinado de la lista tiene su dibujo o viene en el modelo", () => {
    const listed = HAIR_STYLES.map((style) => style.id).filter((id) => !IN_MODEL.includes(id));
    expect(listed.sort()).toEqual([...EXTRA_HAIR_IDS].sort());
    EXTRA_HAIR_IDS.forEach((id) => expect(IN_MODEL, id).toContain(EXTRA_HAIR[id].base));
  });

  it("se pueden crear todos, con piezas y sin números raros", () => {
    const material = new THREE.MeshStandardMaterial();
    EXTRA_HAIR_IDS.forEach((id) => {
      const model = new THREE.Group();
      const head = new THREE.Object3D();
      head.name = "Head";
      model.add(head);
      const meshes = attachExtraHair(model, id, { main: material, tie: material });
      expect(meshes.length, id).toBeGreaterThan(0);
      meshes.forEach((mesh) => {
        mesh.geometry.computeBoundingSphere();
        expect(Number.isFinite(mesh.geometry.boundingSphere.radius), id).toBe(true);
      });
    });
    expect(attachExtraHair(new THREE.Group(), "corto", { main: material, tie: material })).toEqual([]);
  });
});
