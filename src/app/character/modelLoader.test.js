import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { fixChinNormal } from "@/app/character/modelLoader.js";

describe("fixChinNormal", () => {
  it("corrige la normal rara de la barbilla (bajo la boca) y no toca el resto", () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 1.155, 0.19, 0.016, 1.155, 0.19, 0, 1.4, 0.2], 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute([0, 0.51, 0.86, 0.09, -0.38, 0.92, 0, 0, 1], 3));
    const head = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    head.name = "HeadMesh";
    const other = new THREE.Mesh(geometry.clone(), new THREE.MeshBasicMaterial());
    other.name = "Body";
    const scene = new THREE.Group();
    scene.add(head, other);

    fixChinNormal(scene);

    const normal = head.geometry.attributes.normal;
    // El vértice central ya mira hacia abajo como sus vecinos.
    expect(normal.getY(0)).toBeLessThan(0);
    expect(normal.getZ(0)).toBeGreaterThan(0.9);
    // Sus vecinos y el resto de la cabeza, igual.
    expect(normal.getY(1)).toBeCloseTo(-0.38);
    expect(normal.getZ(2)).toBeCloseTo(1);
    // Otras mallas no se tocan.
    expect(other.geometry.attributes.normal.getY(0)).toBeCloseTo(0.51);
  });
});
