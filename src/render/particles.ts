import { InstancedMesh, Material, Matrix4, Quaternion, Euler, Vector3, BufferGeometry } from 'three';

/** Пул частиц на одном InstancedMesh: без аллокаций в кадре, жёсткий лимит. */
export class ParticlePool {
  readonly mesh: InstancedMesh;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly spin: Float32Array;
  private next = 0;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly e = new Euler();
  private readonly p = new Vector3();
  private readonly s = new Vector3();
  private readonly zero = new Matrix4().makeScale(0, 0, 0);
  private alive = 0;

  constructor(
    geo: BufferGeometry,
    mat: Material,
    private readonly cap: number,
    private readonly rand: () => number,
  ) {
    this.mesh = new InstancedMesh(geo, mat, cap);
    this.mesh.frustumCulled = false;
    this.pos = new Float32Array(cap * 3);
    this.vel = new Float32Array(cap * 3);
    this.life = new Float32Array(cap);
    this.spin = new Float32Array(cap);
    for (let i = 0; i < cap; i++) this.mesh.setMatrixAt(i, this.zero);
  }

  burst(x: number, y: number, z: number, n: number, power = 1): void {
    for (let k = 0; k < n; k++) {
      const i = this.next;
      this.next = (this.next + 1) % this.cap;
      const a = this.rand() * Math.PI * 2;
      const sp = (0.8 + this.rand() * 1.2) * power;
      this.pos[i * 3] = x;
      this.pos[i * 3 + 1] = y;
      this.pos[i * 3 + 2] = z;
      this.vel[i * 3] = Math.cos(a) * sp;
      this.vel[i * 3 + 1] = (3 + this.rand() * 2) * power;
      this.vel[i * 3 + 2] = Math.sin(a) * sp;
      this.life[i] = 0.9 + this.rand() * 0.3;
      this.spin[i] = this.rand() * 10;
    }
    this.alive = this.cap;
  }

  update(dt: number): void {
    if (this.alive === 0) return;
    let alive = 0;
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.mesh.setMatrixAt(i, this.zero);
        continue;
      }
      alive++;
      this.vel[i * 3 + 1] -= 12 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] = Math.max(0.05, this.pos[i * 3 + 1] + this.vel[i * 3 + 1] * dt);
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.spin[i] += dt * 12;
      const sc = Math.min(1, this.life[i] * 4);
      this.m.compose(
        this.p.set(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]),
        this.q.setFromEuler(this.e.set(0, this.spin[i], 0)),
        this.s.set(sc, sc, sc),
      );
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.alive = alive;
  }
}
