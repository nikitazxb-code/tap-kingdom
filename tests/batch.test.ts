import { describe, expect, it } from 'vitest';
import { InstancedMesh, Matrix4, MeshBasicMaterial, Vector3 } from 'three';
import { BuildingBatch, LAYER_BUILDINGS, LAYER_SHADOW_PROXY } from '../src/render/batch';

const posOf = (batch: BuildingBatch, id: number) => {
  const meshes: InstancedMesh[] = [];
  batch.pickables(meshes);
  for (const mesh of meshes)
    for (let i = 0; i < mesh.count; i++)
      if (batch.idAt(mesh, i) === id) {
        const m = new Matrix4();
        mesh.getMatrixAt(i, m);
        return new Vector3().setFromMatrixPosition(m);
      }
  return null;
};

describe('BuildingBatch', () => {
  it('keeps id ↔ instance mapping through grow, remove and tier change', () => {
    const batch = new BuildingBatch(new MeshBasicMaterial());
    for (let i = 0; i < 20; i++) batch.add(i, 'house', 0, i, 0); // > стартовой ёмкости 8
    batch.remove(3);
    batch.remove(19);
    batch.setTier(5, 'house', 1);
    for (let i = 0; i < 20; i++) {
      const p = posOf(batch, i);
      if (i === 3 || i === 19) expect(p).toBeNull();
      else expect(p?.x).toBeCloseTo(i);
    }
    const meshes: InstancedMesh[] = [];
    batch.pickables(meshes);
    expect(meshes.map((m) => m.count).sort()).toEqual([1, 17]);
  });

  it('one draw call per kind regardless of building count — on screen and in the shadow pass', () => {
    const batch = new BuildingBatch(new MeshBasicMaterial());
    for (let i = 0; i < 300; i++) batch.add(i, i % 2 ? 'farm' : 'house', 0, i, 0);
    const kids = batch.group.children as InstancedMesh[];
    const screen = kids.filter((m) => m.layers.isEnabled(LAYER_BUILDINGS));
    const shadow = kids.filter((m) => m.layers.isEnabled(LAYER_SHADOW_PROXY));
    expect(screen.length).toBe(2);
    expect(shadow.length).toBe(2);
    // Прокси — грубый и с теми же матрицами/числом инстансов, что и модель.
    for (const p of shadow) {
      const twin = screen.find((m) => m.instanceMatrix === p.instanceMatrix)!;
      expect(twin).toBeDefined();
      expect(p.count).toBe(twin.count);
      expect(p.castShadow && !twin.castShadow).toBe(true);
      expect(p.geometry.attributes.position.count / 3).toBeLessThanOrEqual(12);
    }
  });
});
