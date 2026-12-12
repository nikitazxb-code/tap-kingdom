import { Group, InstancedMesh, Matrix4, Quaternion, Vector3, type Material, type Object3D } from 'three';
import type { BuildingId } from '../data/buildings';
import { buildingGeometry } from './models';

interface Slot {
  key: string;
  index: number;
  x: number;
  z: number;
  rot: number;
}

const START_CAPACITY = 8;

/**
 * Все здания одного типа и тира — один InstancedMesh: draw calls зависят от числа
 * видов, а не от числа зданий (полная сетка 18×18 укладывается в бюджет).
 */
export class BuildingBatch {
  readonly group = new Group();
  private readonly meshes = new Map<string, InstancedMesh>();
  private readonly ids = new Map<string, number[]>(); // key → id здания по индексу инстанса
  private readonly slots = new Map<number, Slot>();
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly p = new Vector3();
  private readonly s = new Vector3();
  private static readonly UP = new Vector3(0, 1, 0);

  constructor(private readonly mat: Material) {}

  private mesh(key: string, type: BuildingId, tier: number): InstancedMesh {
    const mesh = this.meshes.get(key);
    const used = this.ids.get(key)?.length ?? 0;
    if (mesh && used < mesh.instanceMatrix.count) return mesh;
    // Нет меша или он заполнен — пересоздаём с удвоенной ёмкостью.
    const cap = mesh ? mesh.instanceMatrix.count * 2 : START_CAPACITY;
    const next = new InstancedMesh(buildingGeometry(type, tier), this.mat, cap);
    next.castShadow = next.receiveShadow = true;
    next.frustumCulled = false;
    next.count = used;
    next.userData.key = key;
    if (mesh) {
      (next.instanceMatrix.array as Float32Array).set(mesh.instanceMatrix.array as Float32Array);
      this.group.remove(mesh);
      mesh.dispose();
    }
    this.group.add(next);
    this.meshes.set(key, next);
    if (!this.ids.has(key)) this.ids.set(key, []);
    return next;
  }

  has(id: number): boolean {
    return this.slots.has(id);
  }

  /** x/z — центр участка, rot — поворот фасада к дороге. */
  add(id: number, type: BuildingId, tier: number, x: number, z: number, rot = 0): void {
    const key = `${type}:${tier}`;
    const mesh = this.mesh(key, type, tier);
    const list = this.ids.get(key)!;
    const index = list.length;
    list.push(id);
    mesh.count = list.length;
    this.slots.set(id, { key, index, x, z, rot });
    this.setScale(id, 1, 1, 1);
  }

  remove(id: number): void {
    const s = this.slots.get(id);
    if (!s) return;
    const mesh = this.meshes.get(s.key)!;
    const list = this.ids.get(s.key)!;
    const last = list.length - 1;
    // Последний инстанс переезжает в освободившуюся ячейку.
    if (s.index !== last) {
      const movedId = list[last];
      mesh.getMatrixAt(last, this.m);
      mesh.setMatrixAt(s.index, this.m);
      list[s.index] = movedId;
      this.slots.get(movedId)!.index = s.index;
    }
    list.pop();
    mesh.count = list.length;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.boundingSphere = null;
    this.slots.delete(id);
  }

  setTier(id: number, type: BuildingId, tier: number): void {
    const s = this.slots.get(id);
    if (!s || s.key === `${type}:${tier}`) return;
    this.remove(id);
    this.add(id, type, tier, s.x, s.z, s.rot);
  }

  setScale(id: number, sx: number, sy: number, sz: number): void {
    const s = this.slots.get(id);
    if (!s) return;
    const mesh = this.meshes.get(s.key)!;
    this.q.setFromAxisAngle(BuildingBatch.UP, s.rot);
    this.m.compose(this.p.set(s.x, 0, s.z), this.q, this.s.set(sx, sy, sz));
    mesh.setMatrixAt(s.index, this.m);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.boundingSphere = null;
  }

  /** id здания по результату raycast. */
  idAt(obj: Object3D, instanceId: number | undefined): number | null {
    const key = obj.userData.key as string | undefined;
    if (key === undefined || instanceId === undefined) return null;
    return this.ids.get(key)?.[instanceId] ?? null;
  }

  pickables(out: Object3D[]): void {
    for (const mesh of this.meshes.values()) if (mesh.count > 0) out.push(mesh);
  }

  center(id: number): { x: number; z: number } | null {
    const s = this.slots.get(id);
    return s ? { x: s.x, z: s.z } : null;
  }
}
