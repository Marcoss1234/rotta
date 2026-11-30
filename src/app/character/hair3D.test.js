import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { EXTRA_HAIR, EXTRA_HAIR_IDS, attachExtraHair, hairHeadgearFit } from "@/app/character/hair3D.js";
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

  it("el pelo con volumen no atraviesa gorros ni cuernos", () => {
    // Sin nada en la cabeza o con un peinado del modelo: no cambia nada.
    expect(hairHeadgearFit("afro", "none")).toEqual({ lift: 0, hide: false });
    expect(hairHeadgearFit("corto", "gorra")).toEqual({ lift: 0, hide: false });
    // El afro sube lo que lleva encima; los moños y la cola se esconden bajo un gorro.
    expect(hairHeadgearFit("afro", "gorra").lift).toBeGreaterThan(0.05);
    expect(hairHeadgearFit("afro", "orejas-gato").lift).toBeGreaterThan(hairHeadgearFit("afro", "gorra").lift);
    expect(hairHeadgearFit("monos-dobles", "gorro-lana")).toEqual({ lift: 0, hide: true });
    expect(hairHeadgearFit("monos-dobles", "orejas-gato")).toEqual({ lift: 0, hide: false });
    // Escondido: no se dibuja ninguna pieza.
    const material = new THREE.MeshStandardMaterial();
    const model = new THREE.Group();
    const head = new THREE.Object3D();
    head.name = "Head";
    model.add(head);
    expect(attachExtraHair(model, "cola-alta", { main: material, tie: material }, { hide: true })).toEqual([]);
  });
});
