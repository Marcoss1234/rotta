import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { ACCESSORY_SLOTS } from "@/app/character/accessories.js";
import { ACCESSORY_BUILDERS, attachAccessories } from "@/app/character/accessories3D.js";
import { lookFromSeed, normalizeLook } from "@/app/character/looks.js";

describe("accesorios de la tienda", () => {
  it("cada accesorio de la lista tiene su dibujo en 3D, y al revés", () => {
    ACCESSORY_SLOTS.forEach((slot) => {
      const ids = slot.options.filter((option) => option.id !== "none").map((option) => option.id);
      expect(ids.sort()).toEqual([...ACCESSORY_BUILDERS[slot.kind]].sort());
      // Todos de la tienda: el objeto es "tipo:id".
      slot.options.filter((option) => option.id !== "none").forEach((option) => expect(option.shop).toBe(`${slot.kind}:${option.id}`));
    });
  });

  it("se pueden crear todos, con piezas y sin números raros", () => {
    const model = new THREE.Group();
    ["Head", "spine_03", "pelvis"].forEach((name) => {
      const bone = new THREE.Object3D();
      bone.name = name;
      model.add(bone);
    });
    ACCESSORY_SLOTS.forEach((slot) =>
      slot.options.filter((option) => option.id !== "none").forEach((option) => {
        const holder = new THREE.Group();
        const meshes = attachAccessories(holder.add(model.clone(true)) && holder, { [slot.field]: option.id });
        expect(meshes.length, option.id).toBeGreaterThan(0);
        meshes.forEach((mesh) => {
          mesh.geometry.computeBoundingSphere();
          expect(Number.isFinite(mesh.geometry.boundingSphere.radius), option.id).toBe(true);
        });
      }),
    );
  });

  it("un personaje sin accesorios no lleva ninguno, y los antiguos se completan", () => {
    const look = normalizeLook({ ...lookFromSeed("x", false), acc_head: undefined });
    ACCESSORY_SLOTS.forEach((slot) => expect(look[slot.field]).toBe("none"));
    expect(attachAccessories(new THREE.Group(), look)).toEqual([]);
  });
});
