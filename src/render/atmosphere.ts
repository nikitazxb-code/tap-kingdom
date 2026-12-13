import {
  BoxGeometry,
  Color,
  DirectionalLight,
  type Fog,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  type Material,
  Matrix4,
  MeshBasicMaterial,
  Quaternion,
  Euler,
  Vector3,
  Vector4,
  type Scene,
} from 'three';
import { skyAt } from '../core/daynight';
import { SEASON_SEC, seasonIndex, seasonLeft } from '../core/seasons';
import { decorRand } from './world';
import { LOOKS, gradeOf, type Look } from './looks';

/** Общие uniform-ы атмосферы для всех пропатченных материалов. */
export const ATMO = {
  uSnow: { value: 0 },
  uAutumn: { value: 0 },
  uNight: { value: 0 },
  uTime: { value: 0 },
  // Море для шейдера воды: (ux, uz, d, есть ли море). Формула кромки — как coastWobble.
  uSea: { value: new Vector4() },
  // Устье реки: точка на кромке и направление течения в море (xz). Далеко — устья нет.
  uMouth: { value: new Vector4(1e4, 1e4, 1, 0) },
  // Световой фильтр локации (см. Look.grade): множитель цвета, подъём теней, (насыщенность, контраст).
  uGradeT: { value: new Vector3(1, 1, 1) },
  uGradeL: { value: new Vector3() },
  uGradeS: { value: new Vector3(1, 1, 0) },
};

/** Тот же фильтр, что в шейдере, — для неба (фон рисуется без материала). */
function gradeColor(c: Color): Color {
  const t = ATMO.uGradeT.value;
  const l = ATMO.uGradeL.value;
  const [sat, con] = [ATMO.uGradeS.value.x, ATMO.uGradeS.value.y];
  c.convertLinearToSRGB();
  const y = c.r * 0.299 + c.g * 0.587 + c.b * 0.114;
  const f = (v: number, tt: number, ll: number) => {
    const s = y + (v - y) * sat;
    const k = (s - 0.5) * con + 0.5;
    return Math.min(1, Math.max(0, k * tt + ll * (1 - k)));
  };
  c.setRGB(f(c.r, t.x, l.x), f(c.g, t.y, l.y), f(c.b, t.z, l.z));
  return c.convertSRGBToLinear();
}

/**
 * Снег на гранях, смотрящих вверх, рыжая листва вместо зелени и свет в окнах ночью —
 * правкой стандартного Lambert-шейдера, без лишних материалов и проходов.
 */
/** Процедурная фактура вместо текстур: зерно и пятна травы, камешки грунтовки, брусчатка. */
export type Detail = 'ground' | 'road' | 'water';

const NOISE = `
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
}`;

const DETAIL: Record<Detail, string> = {
  ground: `{
    vec2 q = vWPos.xz;
    float n = vnoise(q * 1.3) * 0.5 + vnoise(q * 4.1) * 0.3 + vnoise(q * 11.0) * 0.2;
    vec3 g = diffuseColor.rgb * (0.8 + 0.36 * n);
    // Выгоревшие проплешины, тёмные куртины и мелкое «зерно» травинок.
    g = mix(g, g * vec3(1.14, 1.08, 0.74), smoothstep(0.5, 0.78, vnoise(q * 0.35 + 7.0)) * 0.6);
    g = mix(g, g * vec3(0.78, 0.86, 0.72), smoothstep(0.62, 0.82, vnoise(q * 2.3 + 3.0)) * 0.7);
    g *= 0.9 + 0.16 * h21(floor(q * 24.0));
    diffuseColor.rgb = g;
  }`,
  road: `{
    vec2 q = vWPos.xz;
    vec3 c = diffuseColor.rgb;
    float sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
    // Грунтовка: неровный тон и редкие тёмные камешки.
    float n = vnoise(q * 3.0) * 0.6 + vnoise(q * 9.0) * 0.4;
    vec3 dirt = c * (0.88 + 0.22 * n);
    dirt = mix(dirt, dirt * 0.72, step(0.965, h21(floor(q * 16.0))) * 0.8);
    // Брусчатка (серые тона): ряды камней со сдвигом и тёмные швы.
    vec2 b = q * vec2(4.0, 6.0);
    b.x += floor(b.y) * 0.5;
    vec2 f = fract(b);
    float edge = min(min(f.x, 1.0 - f.x) * 1.5, min(f.y, 1.0 - f.y));
    float stone = 0.88 + 0.22 * h21(floor(b));
    vec3 cob = c * mix(0.7, stone, smoothstep(0.03, 0.1, edge));
    vec3 road = mix(cob, dirt, smoothstep(0.12, 0.2, sat));
    // Зимой дорога — укатанный серо-бурый снег с тёмными колеями и белыми обочинами:
    // видна на белой земле, но не выглядит летней. vGlow — 0 на оси, 1 у края.
    float rut = 1.0 - smoothstep(0.05, 0.13, abs(vGlow - 0.5));
    vec3 packed = mix(vec3(0.76, 0.75, 0.77), c, 0.42 + 0.25 * vnoise(q * 1.7));
    packed = mix(packed, c * 0.66, rut * 0.85 * (0.6 + 0.4 * vnoise(q * 5.0)));
    packed = mix(packed, vec3(0.92, 0.95, 1.0), smoothstep(0.82, 1.0, vGlow) * 0.8);
    diffuseColor.rgb = mix(road, packed, uSnow);
  }`,
  // У воды атрибут glow значит другое: 0..1 — близость к берегу реки/пруда, 3 — море.
  water: `{
    vec2 q = vWPos.xz;
    float t = uTime;
    vec3 c = diffuseColor.rgb;
    float n = vnoise(q * 1.6 + vec2(t * 0.35, t * 0.22)) * 0.6 + vnoise(q * 4.3 - vec2(t * 0.5, -t * 0.3)) * 0.4;
    c *= 0.88 + 0.24 * n;
    // Солнечные блики бегут по ряби.
    float g = vnoise(q * 7.0 + vec2(t * 0.8, t * 0.6));
    c = mix(c, vec3(0.92, 0.97, 1.0), smoothstep(0.88, 0.97, g) * 0.35 * (1.0 - uNight));
    float foam = 0.0;
    float along = -q.x * uSea.y + q.y * uSea.x;
    float s = q.x * uSea.x + q.y * uSea.y - uSea.z - (0.9 * sin(along * 0.33 + 1.1) + 0.45 * sin(along * 0.8 + 0.3));
    // Устье: река и море сливаются — без пены поперёк русла и в один цвет мелководья.
    vec2 mq = q - uMouth.xy;
    float ma = dot(mq, uMouth.zw);
    float mouth = (1.0 - smoothstep(0.9, 1.7, abs(dot(mq, vec2(-uMouth.w, uMouth.z))))) * smoothstep(-6.0, -1.5, ma);
    vec3 shallow = c * vec3(1.12, 1.18, 1.08) + 0.05;
    if (vGlow < 1.5) {
      foam = smoothstep(0.8, 0.98, vGlow + 0.07 * sin(t * 1.7 + q.x * 2.0 + q.y * 1.3) + 0.12 * (n - 0.5));
      foam *= 1.0 - mouth;
      c = mix(c, shallow, (1.0 - smoothstep(0.0, 3.0, s)) * 0.6 * mouth);
    } else if (uSea.w > 0.5) {
      // Прибой: кромка воды набегает на песок и откатывается.
      float sw = 0.5 * (0.5 + 0.5 * sin(t * 0.8 + along * 0.12));
      if (s < -sw) discard;
      foam = (1.0 - smoothstep(0.0, 0.25, s + sw)) * (1.0 - mouth);
      float crest = smoothstep(0.86, 1.0, sin((s + t * 0.55) * 2.2 + n * 1.5));
      foam = max(foam, crest * (1.0 - smoothstep(0.6, 3.5, s)) * 0.6);
      c = mix(c, shallow, (1.0 - smoothstep(0.0, 3.0, s)) * 0.6);
    }
    c = mix(c, vec3(0.95, 0.98, 1.0), foam * 0.85);
    diffuseColor.rgb = mix(c, vec3(0.82, 0.9, 0.97), 0.3 * uSnow);
  }`,
};

export function patchAtmosphere(mat: Material, detail?: Detail): void {
  // Модели без атрибута glow (земля, дороги) читают 0, а не мусор из чужого буфера.
  const m = mat as Material & { defaultAttributeValues?: Record<string, number[]> };
  m.defaultAttributeValues = { ...m.defaultAttributeValues, glow: [0] };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, ATMO);
    sh.vertexShader = sh.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float glow;\nvarying float vGlow;\nvarying float vFlick;\nvarying vec3 vWPos;',
      )
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvGlow = glow;\nvFlick = mvPosition.x * 3.1 + mvPosition.y * 1.7;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uSnow, uAutumn, uNight, uTime;\nuniform vec4 uSea, uMouth;\nuniform vec3 uGradeT, uGradeL, uGradeS;\nvarying float vGlow;\nvarying float vFlick;\nvarying vec3 vWPos;' +
          (detail ? NOISE : ''),
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        ${detail ? DETAIL[detail] : ''}
        ${detail === 'water' ? '' : atmoBlock(detail === 'road' ? 0 : 0.86)}`,
      )
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>\n${GRADE}`)
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        ${detail === 'water' || detail === 'road' ? '' : GLOW_LINE}`,
      );
  };
  mat.customProgramCacheKey = () => `atmo-${detail ?? ''}`;
  mat.needsUpdate = true;
}

/** snow — сколько снега ложится сверху; дороги рисуют свой, укатанный. */
const atmoBlock = (snow: number) => `{
          vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          float upness = dot(normal, upV);
          vec3 c = diffuseColor.rgb;
          float green = clamp((c.g - max(c.r, c.b)) * 8.0, 0.0, 1.0);
          // Хвоя (синеватая зелень) не желтеет; трава на земле — лишь слегка.
          green *= 1.0 - smoothstep(0.6, 0.85, c.b / max(c.r, 1e-3));
          green *= 1.0 - 0.55 * smoothstep(0.9, 0.99, upness);
          vec3 fall = vec3(c.g * 1.5, c.g * 0.62, c.b * 0.35);
          diffuseColor.rgb = mix(c, fall, green * uAutumn);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.94, 1.0), ${snow.toFixed(2)} * uSnow * smoothstep(0.4, 0.8, upness));
        }`;

/** Цветокоррекция в конце кадра (после тумана, в sRGB): атмосфера локации. */
const GRADE = `{
          vec3 g = gl_FragColor.rgb;
          float y = dot(g, vec3(0.299, 0.587, 0.114));
          g = mix(vec3(y), g, uGradeS.x);
          g = (g - 0.5) * uGradeS.y + 0.5;
          gl_FragColor.rgb = clamp(g * uGradeT + uGradeL * (1.0 - g), 0.0, 1.0);
        }`;

const GLOW_LINE =
  'totalEmissiveRadiance += vec3(1.0, 0.6, 0.22) * vGlow * uNight * (0.82 + 0.18 * sin(uTime * 9.0 + vFlick));';

/** Цвета неба днём по сезонам (весна, лето, осень, зима). */
const DAY_SKY = [0x9fd4f0, 0x8ccff7, 0xa9c9df, 0xc3d3e0].map((c) => new Color(c));
const NIGHT_SKY = new Color(0x24305a);
const DUSK_SKY = new Color(0xf2a774);
const SUN_DAY = new Color(0xfff1d6);
const SUN_DUSK = new Color(0xff9b5a);
const MOON = new Color(0x8fa6ff);
const HEMI_DAY = new Color(0xe4f3ff);
const HEMI_NIGHT = new Color(0x5868a8);
/** Сила солнца по сезонам: зимой бледнее, летом ярче. */
const SUN_POWER = [2.2, 2.5, 2.0, 1.8];

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Насколько «включён» эффект сезона `idx` с плавными краями (доли сезона). */
function seasonBlend(clock: number, idx: number, fadeIn: number, fadeOut: number): number {
  const cur = seasonIndex(clock);
  const into = 1 - seasonLeft(clock) / SEASON_SEC; // 0..1 внутри текущего сезона
  if (cur === idx) return smooth(0, fadeIn, into);
  if (cur === (idx + 1) % 4) return 1 - smooth(0, fadeOut, into);
  return 0;
}

type WeatherKind = 0 | 1 | 2; // дождь, снег, листья
const WEATHER_CAP = 150;
const FLIES = 36;
const AREA = 13;
const TOP = 9;

/** Погода вокруг точки обзора: одна общая сетка частиц + светлячки. */
class Weather {
  readonly mesh: InstancedMesh;
  readonly flies: InstancedMesh;
  private readonly mat = new MeshBasicMaterial({ color: 0xffffff });
  private readonly pos = new Float32Array(WEATHER_CAP * 3);
  private readonly spin = new Float32Array(WEATHER_CAP);
  private readonly fly = new Float32Array(FLIES * 3);
  private readonly rand = decorRand(31);
  private kind: WeatherKind = 1;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly e = new Euler();
  private readonly v = new Vector3();
  private readonly s = new Vector3();
  private readonly c = new Color();

  constructor() {
    this.mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), this.mat, WEATHER_CAP);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    for (let i = 0; i < WEATHER_CAP; i++) {
      this.respawn(i, true);
      this.spin[i] = this.rand() * 6;
      this.mesh.setColorAt(i, this.c.setRGB(1, 1, 1));
    }
    this.flies = new InstancedMesh(
      new IcosahedronGeometry(0.05, 0),
      new MeshBasicMaterial({ color: 0xfff27a, transparent: true, opacity: 0.9, depthWrite: false }),
      FLIES,
    );
    this.flies.frustumCulled = false;
    this.flies.count = 0;
    for (let i = 0; i < FLIES; i++) {
      this.fly[i * 3] = (this.rand() - 0.5) * AREA * 1.6;
      this.fly[i * 3 + 1] = 0.3 + this.rand() * 0.9;
      this.fly[i * 3 + 2] = (this.rand() - 0.5) * AREA * 1.6;
    }
  }

  private respawn(i: number, anyHeight: boolean): void {
    this.pos[i * 3] = (this.rand() - 0.5) * AREA * 2;
    this.pos[i * 3 + 1] = anyHeight ? this.rand() * TOP : TOP;
    this.pos[i * 3 + 2] = (this.rand() - 0.5) * AREA * 2;
  }

  private setKind(k: WeatherKind): void {
    if (k === this.kind) return;
    this.kind = k;
    const leaf = [0xd9832b, 0xc4512a, 0xe0b23a];
    for (let i = 0; i < WEATHER_CAP; i++) {
      if (k === 0) this.c.setHex(0xa9c4dd);
      else if (k === 1) this.c.setHex(0xffffff);
      else this.c.setHex(leaf[i % 3]);
      this.mesh.setColorAt(i, this.c);
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }

  /** `count` — сколько частиц активно; `light` — яркость под освещение суток. */
  update(
    dt: number,
    t: number,
    kind: WeatherKind,
    count: number,
    light: number,
    flies: number,
    cx: number,
    cz: number,
  ): void {
    this.setKind(kind);
    this.mat.color.setScalar(0.45 + 0.55 * light);
    const n = Math.round(count);
    this.mesh.count = n;
    const fall = kind === 0 ? 7 : kind === 1 ? 0.9 : 0.7;
    for (let i = 0; i < n; i++) {
      const j = i * 3;
      const sway = kind === 0 ? 0 : Math.sin(t * 1.3 + this.spin[i]) * (kind === 2 ? 0.8 : 0.35);
      this.pos[j] += (sway + (kind === 0 ? 0.6 : 0.25)) * dt;
      this.pos[j + 1] -= fall * dt;
      if (this.pos[j + 1] < 0) this.respawn(i, false);
      // Частицы живут в окне вокруг камеры: уехал — перенесли на другой край.
      const wx = cx + ((((this.pos[j] - cx + AREA) % (AREA * 2)) + AREA * 2) % (AREA * 2)) - AREA;
      const wz = cz + ((((this.pos[j + 2] - cz + AREA) % (AREA * 2)) + AREA * 2) % (AREA * 2)) - AREA;
      this.v.set(wx, this.pos[j + 1], wz);
      if (kind === 0) {
        this.q.identity();
        this.s.set(0.02, 0.38, 0.02);
      } else if (kind === 1) {
        this.q.identity();
        this.s.setScalar(0.07);
      } else {
        const a = t * 3 + this.spin[i];
        this.q.setFromEuler(this.e.set(a, a * 0.7, 0));
        this.s.set(0.13, 0.02, 0.09);
      }
      this.m.compose(this.v, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    if (n) this.mesh.instanceMatrix.needsUpdate = true;

    const f = Math.round(FLIES * flies);
    this.flies.count = f;
    for (let i = 0; i < f; i++) {
      const j = i * 3;
      const ph = i * 1.7;
      this.v.set(
        cx + this.fly[j] + Math.sin(t * 0.7 + ph) * 0.6,
        this.fly[j + 1] + Math.sin(t * 1.9 + ph) * 0.15,
        cz + this.fly[j + 2] + Math.cos(t * 0.6 + ph) * 0.6,
      );
      const pulse = 0.4 + 0.6 * Math.max(0, Math.sin(t * 2.3 + ph * 3));
      this.m.compose(this.v, this.q.identity(), this.s.setScalar(pulse));
      this.flies.setMatrixAt(i, this.m);
    }
    if (f) this.flies.instanceMatrix.needsUpdate = true;
  }
}

/** Свет, небо и погода по часам мира. Состояние не меняет — только читает `clock`. */
export class Atmosphere {
  private readonly weather = new Weather();
  private readonly sky: Color;
  private readonly fog: Fog;
  private clock = 0;
  private look: Look = LOOKS[0];
  private readonly daySky = new Color();
  private readonly lookSky = new Color();
  private snow = -1;
  private autumn = 0;
  private rain = 0;
  private t = 0;

  constructor(
    scene: Scene,
    private readonly sun: DirectionalLight,
    private readonly hemi: HemisphereLight,
  ) {
    this.sky = scene.background as Color;
    scene.add(this.weather.mesh, this.weather.flies);
    this.fog = scene.fog as Fog;
  }

  setClock(clock: number): void {
    this.clock = clock;
  }

  /** Смена локации: оттенок неба, туман, вечный снег, огоньки. */
  setLook(look: Look): void {
    this.look = look;
    this.lookSky.setHex(look.sky);
    this.fog.near = look.fogNear;
    this.fog.far = look.fogFar;
    this.snow = -1; // без медленного «таяния» при переходе
    const g = gradeOf(look);
    ATMO.uGradeT.value.fromArray(g.tint);
    ATMO.uGradeL.value.fromArray(g.lift);
    ATMO.uGradeS.value.set(g.sat, g.con, 0);
  }

  /** Ночь ли сейчас (для жителей: спят). */
  get night(): boolean {
    return skyAt(this.clock).night;
  }

  update(dt: number, cx: number, cz: number): void {
    this.t += dt;
    ATMO.uTime.value = this.t;
    const c = this.clock;
    const sk = skyAt(c);
    const si = seasonIndex(c);
    // Свет дня: 0 ночью, 1 днём, плавно на рассвете и закате.
    const light = sk.night ? 0 : smooth(0, 0.12, sk.arc) * smooth(0, 0.12, 1 - sk.arc);
    const warm = sk.night ? 0 : 1 - smooth(0.04, 0.22, Math.min(sk.arc, 1 - sk.arc));

    this.sky
      .copy(NIGHT_SKY)
      .lerp(this.daySky.copy(DAY_SKY[si]).lerp(this.lookSky, this.look.skyMix), light)
      .lerp(DUSK_SKY, warm * 0.55 * Math.max(light, 0.35));
    // Туман уже проходит фильтр в шейдере, поэтому берёт цвет неба до него.
    this.fog.color.copy(this.sky);
    gradeColor(this.sky);

    const a = sk.arc * Math.PI;
    const y = 3 + Math.sin(a) * 13;
    this.sun.position.set(Math.cos(a) * 13, y, 6 - Math.sin(a) * 2);
    if (sk.night) {
      const moon = smooth(0, 0.15, sk.arc) * smooth(0, 0.15, 1 - sk.arc);
      this.sun.color.copy(MOON);
      this.sun.intensity = 0.85 * moon;
    } else {
      this.sun.color.copy(SUN_DAY).lerp(SUN_DUSK, warm);
      this.sun.intensity = SUN_POWER[si] * (0.15 + 0.85 * light);
    }
    this.hemi.intensity = 0.85 + 0.5 * light;
    this.hemi.color.copy(HEMI_NIGHT).lerp(HEMI_DAY, light);
    ATMO.uNight.value = Math.min(1, (1 - light) * 1.4);

    // Сезонные эффекты нарастают плавно; при первом кадре — сразу как есть.
    const snowGoal = Math.max(this.look.snow, seasonBlend(c, 3, 0.15, 0.2));
    const autumnGoal = seasonBlend(c, 2, 0.2, 0.25) + (si === 1 ? 0.12 : 0);
    if (this.snow < 0) {
      this.snow = snowGoal;
      this.autumn = autumnGoal;
    }
    const k = Math.min(1, dt * 0.8);
    this.snow += (snowGoal - this.snow) * k;
    this.autumn += (autumnGoal - this.autumn) * k;
    ATMO.uSnow.value = this.snow;
    ATMO.uAutumn.value = this.autumn;

    // Весной — короткие дожди, зимой — снегопад, осенью — листопад, летом ночью — светлячки.
    const showers = si === 0 ? smooth(0.35, 0.7, Math.sin(c / 37) * 0.5 + 0.5) : 0;
    this.rain += (showers - this.rain) * k;
    let kind: 0 | 1 | 2 = 0;
    let count = 0;
    if (si === 0) count = this.rain * WEATHER_CAP * 0.7;
    else if (si === 2) {
      kind = 2;
      count = 50;
    } else if (si === 3) {
      kind = 1;
      count = WEATHER_CAP * Math.max(0.3, this.snow);
    }
    const flies = si === 1 || this.look.lights ? 1 - light : 0;
    this.weather.update(dt, this.t, kind, count, light, flies, cx, cz);
  }
}
