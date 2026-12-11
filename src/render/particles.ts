import { InstancedMesh, Material, Matrix4, Quaternion, Euler, Vector3, BufferGeometry } from 'three';

export interface ParticleStyle {
  gravity: number; // отрицательная — частица всплывает (дым)
  drag: number; // затухание горизонтальной скорости, 1/с
  up: [number, number];
  spread: [number, number];
  life: [number, number];
  spin: number;
  /** Масштаб от доли прожитой жизни 0..1. */
  size(t: number): number;
}

export const COIN_STYLE: ParticleStyle = {
  gravity: 12,
  drag: 0,
  up: [3, 5],
  spread: [0.8, 2],
  life: [0.9, 1.2],
  spin: 12,
  size: (t) => Math.min(1, (1 - t) * 4),
};

export const PUFF_STYLE: ParticleStyle = {
  gravity: -0.6,
  drag: 3,
  up: [0.4, 1.1],
  spread: [1.2, 2.4],
  life: [0.6, 0.95],
  spin: 2,
  size: (t) => (t < 0.25 ? 0.5 + t * 3.2 : 1.3 * (1 - (t - 0.25) / 0.75)),
};

/** Пул частиц на одном InstancedMesh: без аллокаций в кадре, жёсткий лимит. */
export class ParticlePool {
  readonly mesh: InstancedMesh;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly spin: Float32Array;
  private next = 0;
  private alive = 0;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly e = new Euler();
  private readonly p = new Vector3();
  private readonly s = new Vector3();
  private readonly zero = new Matrix4().makeScale(0, 0, 0);

  constructor(
    geo: BufferGeometry,
    mat: Material,
    private readonly cap: number,
    private readonly style: ParticleStyle,
    private readonly rand: () => number,
  ) {
    this.mesh = new InstancedMesh(geo, mat, cap);
    this.mesh.frustumCulled = false;
    this.pos = new Float32Array(cap * 3);
    this.vel = new Float32Array(cap * 3);
    this.life = new Float32Array(cap);
    this.maxLife = new Float32Array(cap);
    this.spin = new Float32Array(cap);
    for (let i = 0; i < cap; i++) this.mesh.setMatrixAt(i, this.zero);
  }

  private range([a, b]: [number, number]): number {
    return a + this.rand() * (b - a);
  }

  burst(x: number, y: number, z: number, n: number, power = 1): void {
    const st = this.style;
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.cap;
      const a = this.rand() * Math.PI * 2;
      const sp = this.range(st.spread) * power;
      this.pos[i * 3] = x;
      this.pos[i * 3 + 1] = y;
      this.pos[i * 3 + 2] = z;
      this.vel[i * 3] = Math.cos(a) * sp;
      this.vel[i * 3 + 1] = this.range(st.up) * power;
      this.vel[i * 3 + 2] = Math.sin(a) * sp;
      this.life[i] = this.maxLife[i] = this.range(st.life);
      this.spin[i] = this.rand() * 10;
    }
    this.alive = this.cap;
  }

  update(dt: number): void {
    if (this.alive === 0) return;
    const st = this.style;
    const damp = Math.max(0, 1 - st.drag * dt);
    let alive = 0;
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.mesh.setMatrixAt(i, this.zero);
        continue;
      }
      alive++;
      const j = i * 3;
      this.vel[j] *= damp;
      this.vel[j + 2] *= damp;
      this.vel[j + 1] -= st.gravity * dt;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] = Math.max(0.05, this.pos[j + 1] + this.vel[j + 1] * dt);
      this.pos[j + 2] += this.vel[j + 2] * dt;
      this.spin[i] += dt * st.spin;
      const sc = st.size(1 - this.life[i] / this.maxLife[i]);
      this.m.compose(
        this.p.set(this.pos[j], this.pos[j + 1], this.pos[j + 2]),
        this.q.setFromEuler(this.e.set(0, this.spin[i], 0)),
        this.s.set(sc, sc, sc),
      );
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.alive = alive;
  }
}
