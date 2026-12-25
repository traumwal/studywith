import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { norenTexture, Scene3D, type DeskState, type Layout, type ScenePhase, type Vec3 } from './scene3d';
import { ShootingStars } from './meteors';
import { MOCHI_PERIOD, mochiPose } from './mochitsuki';
import { wanderMoon } from './wander';

/**
 * 月の部屋：月のかけらの上の丸い部屋（奥の半分だけ壁があり、手前から中が見える）。奥に地球と星。
 * 形は Blender で組んで書き出した public/rooms/moon_room.glb（作り方は tools/blender/moon_room.py）。
 * 中：机 2 つ（右奥が 1 人目、左奥が 2 人目）・三日月のソファ・ちゃぶ台と月見団子・スツール 2 つ・三日月のゆりかご（ベッド）・
 * つるした三日月の明かり・望遠鏡・本棚・お風呂の扉（丸い扉に「ゆ」の暖簾）。外にもちつきのうさぎ。
 * 座標：three.js（y が上）。Blender の形を MOON_SCALE 倍して、シェアハウスと同じ大きさのキャラが座れるようにしている。
 * 下の座る場所は、tools/blender/moon_room.py が書き出す moon_anchors.json の値（Blender の形を変えたら書き直す）
 */

export const MOON_SCALE = 1.7;

const ANCHORS = {
  /** もちつきの軸（tools/blender/moon_room.py の ANCH['mochi']） */
  mochi: {
    kinePivot: [6.685, 1.105, 4.681] as Vec3,
    rabbitABase: [6.766, 0.0, 4.656] as Vec3,
    rabbitAAxis: [0.2924, 0.0, 0.9563] as Vec3,
    rabbitBBase: [7.609, 0.0, 2.89] as Vec3,
    rabbitBAxis: [-0.9563, 0.0, 0.2924] as Vec3,
    mochiBase: [8.03, 0.748, 4.27] as Vec3,
  },
  crescent: [1.188, 5.61, 1.416] as Vec3,
  desks: [
    [-0.241, 1.173, -4.706],
    [-4.367, 1.173, -1.77],
  ] as Vec3[],
  lamps: [
    [-1.527, 2.38, -5.754],
    [-5.86, 2.38, -1.047],
  ] as Vec3[],
  bathDoor: [-4.606, 2.04, 4.769] as Vec3,
  bathNormal: [1.181, 0.0, -1.223] as Vec3,
  sofa1: [[-1.317, 1.003, -1.854]] as Vec3[],
  sofa2: [
    [-0.519, 1.003, -2.333],
    [-1.981, 1.003, -1.062],
  ] as Vec3[],
  dining1: [[-0.923, 0.952, 0.977]] as Vec3[],
  dining2: [
    [-0.923, 0.952, 0.977],
    [1.402, 0.952, -0.974],
  ] as Vec3[],
  pillows: [
    [3.518, 1.811, 2.471],
    [5.152, 1.811, 1.099],
  ] as Vec3[],
};

/** 月の部屋の座る場所 */
export const MOON_LAYOUT: Layout = {
  desks: ANCHORS.desks,
  // 三日月のゆりかごに、2 人なら頭を両はしにして寝る（右はしの人は左右反転）
  pillows: ANCHORS.pillows,
  sleepFlip: [false, true],
  sofa: (n) => (n >= 2 ? ANCHORS.sofa2 : ANCHORS.sofa1).map((at) => ({ at, flip: false })),
  // ちゃぶ台の左右のスツール：ちゃぶ台のほうを向く
  dining: (n) => (n >= 2 ? ANCHORS.dining2 : ANCHORS.dining1).map((at, i) => ({ at, flip: i === 0 })),
  bathDoor: ANCHORS.bathDoor,
  wander: (uid, now, seat) => wanderMoon(uid, now, seat),
};

const SKY = 0x0b1233;

interface MoonDesk {
  top: THREE.MeshLambertMaterial | null;
  chair: THREE.MeshLambertMaterial[];
  lamp: THREE.MeshLambertMaterial | null;
  screen: THREE.MeshLambertMaterial | null;
  defaults: { top: THREE.Color; chair: THREE.Color; screen: THREE.Color };
  light: THREE.PointLight;
  glow: THREE.PointLight;
}

/** 光る色（明かり・星・画面）の強さ。Blender の強さのままだと白く飛ぶので抑える */
function glowOf(name: string, strength: number) {
  if (name.startsWith('earth') || name.startsWith('land')) return 0.25;
  if (name.startsWith('crescent')) return 0.8;
  if (name.startsWith('bed_crescent')) return 0.18;
  return Math.min(strength, 1.0);
}

export class MoonScene extends Scene3D {
  readonly bathAnchor: THREE.Vector3;

  private phase: ScenePhase | null = null;
  private gone = false;
  private desks: MoonDesk[] = [];
  private deskStates: DeskState[] = [];
  private blankets: THREE.Object3D[][] = [[], []];
  private sleeping: boolean[] = [];
  private earth: THREE.Object3D | null = null;
  private meteors: ShootingStars;
  /** もちつきで動く物（きねと腕・つくうさぎ・返すうさぎ・もち） */
  private rig: Partial<Record<RigPart, THREE.Group>> = {};
  private hemi = new THREE.HemisphereLight(0xc8d2ff, 0x3a3f70, 1.7);
  private sun = new THREE.DirectionalLight(0xdfe7ff, 1.6);
  private crescentLight = new THREE.PointLight(0xffe2a0, 4, 16, 2);

  constructor(canvas: HTMLCanvasElement) {
    const target = new THREE.Vector3(0.6, 1.6, 0.4);
    // Blender で絵にしたときと同じ向き（手前右の斜め上から）
    const dir = new THREE.Vector3(0.55, 0.52, 0.66).normalize();
    super(canvas, {
      transparent: false,
      target,
      cameraAt: target.clone().addScaledVector(dir, 30),
      azimuth: [-0.45, 1.85],
      polar: [0.35, 1.42],
      distance: [8, 70],
    });
    const { scene } = this;
    scene.background = new THREE.Color(SKY);
    // 部屋と、まわりの月の地面の少し（地面のはしと下の岩は帯からはみ出してよい）
    this.fitBox = new THREE.Box3(new THREE.Vector3(-7.6, -0.6, -7.6), new THREE.Vector3(7.6, 6.0, 7.6));

    const n = new THREE.Vector3(...ANCHORS.bathNormal).normalize();
    this.bathAnchor = new THREE.Vector3(...ANCHORS.bathDoor).addScaledVector(n, 0.6).add(new THREE.Vector3(0, 0.2, 0));

    // ---------- 光 ----------
    scene.add(this.hemi);
    const sun = this.sun;
    sun.position.set(-14, 24, 17);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 70 });
    sun.shadow.bias = -0.0006;
    // 丸い面（ソファ・ゆりかご）が自分の影でしま模様にならないように
    sun.shadow.normalBias = 0.05;
    scene.add(sun);
    this.crescentLight.position.set(ANCHORS.crescent[0], ANCHORS.crescent[1] - 1.2, ANCHORS.crescent[2]);
    scene.add(this.crescentLight);

    // ---------- 星（点）----------
    const pts: number[] = [];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
    for (let i = 0; i < 900; i++) {
      const u = rnd() * 2 - 1;
      const a = rnd() * Math.PI * 2;
      const r = 120 + rnd() * 60;
      const s = Math.sqrt(1 - u * u);
      pts.push(r * s * Math.cos(a), r * Math.abs(u) * 0.9 - 20, r * s * Math.sin(a));
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xfff6d8, size: 2, sizeAttenuation: false })));
    this.meteors = new ShootingStars(scene, this.owned);

    // ---------- お風呂の暖簾（丸い扉の上半分）----------
    const norenTex = norenTexture();
    this.owned.push(norenTex);
    const noren = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.82), new THREE.MeshLambertMaterial({ map: norenTex }));
    noren.position.set(...ANCHORS.bathDoor).addScaledVector(n, 0.22).add(new THREE.Vector3(0, 0.62, 0));
    noren.rotation.y = Math.atan2(n.x, n.z);
    scene.add(noren);

    // 机の明かり（勉強中）と画面の光（作業中）
    for (let i = 0; i < 2; i++) {
      const light = new THREE.PointLight(0xffd59a, 0, 7, 2);
      light.position.set(...ANCHORS.lamps[i]);
      scene.add(light);
      const glow = new THREE.PointLight(0x9fc4ff, 0, 5, 2);
      glow.position.set(...ANCHORS.desks[i]).add(new THREE.Vector3(0, 0.9, 0));
      scene.add(glow);
      this.desks.push({
        top: null,
        chair: [],
        lamp: null,
        screen: null,
        defaults: { top: new THREE.Color(), chair: new THREE.Color(), screen: new THREE.Color() },
        light,
        glow,
      });
    }

    new GLTFLoader().load(`${import.meta.env.BASE_URL}rooms/moon_room.glb`, (g) => {
      if (this.gone) return;
      this.build(g.scene);
    });
    this.setPhase('night');
  }

  /** 読み込んだ形を置く。動かない物は材質ごとに 1 つにまとめる（描く回数を減らして軽くする） */
  private build(root: THREE.Object3D) {
    root.scale.setScalar(MOON_SCALE);
    root.updateMatrixWorld(true);
    const lamberts = new Map<string, THREE.MeshLambertMaterial>();
    const toLambert = (m: THREE.MeshStandardMaterial, name: string, own: boolean) => {
      const key = `${m.uuid}|${glowOf(name, m.emissiveIntensity)}`;
      if (!own && lamberts.has(key)) return lamberts.get(key)!;
      const phys = m as THREE.MeshPhysicalMaterial;
      const glass = (phys.transmission ?? 0) > 0;
      const lm = new THREE.MeshLambertMaterial({
        color: m.color,
        emissive: m.emissive,
        emissiveIntensity: m.emissive.getHex() ? glowOf(name, m.emissiveIntensity) : 0,
        transparent: glass,
        opacity: glass ? 0.32 : 1,
        depthWrite: !glass,
      });
      if (!own) lamberts.set(key, lm);
      return lm;
    };
    const groups = new Map<THREE.MeshLambertMaterial, { geos: THREE.BufferGeometry[]; shadow: boolean }>();
    const earthGeos: { geo: THREE.BufferGeometry; mat: THREE.MeshLambertMaterial }[] = [];
    const rigGeos: Partial<Record<RigPart, { geo: THREE.BufferGeometry; mat: THREE.MeshLambertMaterial }[]>> = {};
    const meshes: THREE.Mesh[] = [];
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    const plain = (geo: THREE.BufferGeometry, m: THREE.Matrix4) => {
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
      g.applyMatrix4(m);
      return g;
    };
    const desk = (name: string) => (name.startsWith('deskA_') ? this.desks[0] : name.startsWith('deskB_') ? this.desks[1] : null);
    for (const mesh of meshes) {
      const name = mesh.name;
      const std = mesh.material as THREE.MeshStandardMaterial;
      const d = desk(name);
      const blanket = /^blanket_(\d)/.exec(name);
      // 色や光が変わる物（机・椅子・ランプ・画面・掛け布団）は、自分だけの材質のまま残す
      const dynamic =
        blanket ||
        (d && (name.endsWith('_top') || name.includes('_chair_seat') || name.includes('_chair_back') || name.endsWith('_lamp') || name.endsWith('_pc_scr')));
      if (dynamic) {
        const lm = toLambert(std, name, true);
        const m = new THREE.Mesh(plain(mesh.geometry, mesh.matrixWorld), lm);
        m.castShadow = !blanket;
        m.receiveShadow = true;
        this.scene.add(m);
        if (blanket) {
          this.blankets[Number(blanket[1])].push(m);
          m.visible = false;
        } else if (d) {
          if (name.endsWith('_top')) {
            d.top = lm;
            d.defaults.top.copy(lm.color);
          } else if (name.endsWith('_lamp')) d.lamp = lm;
          else if (name.endsWith('_pc_scr')) {
            d.screen = lm;
            d.defaults.screen.copy(lm.color);
          } else {
            d.chair.push(lm);
            d.defaults.chair.copy(lm.color);
          }
        }
        continue;
      }
      const lm = toLambert(std, name, false);
      const part = rigPartOf(name);
      if (part) {
        (rigGeos[part] ??= []).push({ geo: plain(mesh.geometry, mesh.matrixWorld), mat: lm });
        continue;
      }
      if (name.startsWith('earth') || name.startsWith('land')) {
        earthGeos.push({ geo: plain(mesh.geometry, mesh.matrixWorld), mat: lm });
        continue;
      }
      let gr = groups.get(lm);
      if (!gr) groups.set(lm, (gr = { geos: [], shadow: !lm.transparent }));
      gr.geos.push(plain(mesh.geometry, mesh.matrixWorld));
    }
    for (const [mat, gr] of groups) {
      const merged = mergeGeometries(gr.geos);
      gr.geos.forEach((g) => g.dispose());
      if (!merged) continue;
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = gr.shadow;
      m.receiveShadow = true;
      this.scene.add(m);
    }
    // 地球：自分の中心でゆっくり回す
    const earth = new THREE.Group();
    const center = new THREE.Vector3();
    const big = earthGeos.find((e) => e.geo.attributes.position.count > 0);
    if (big) {
      big.geo.computeBoundingSphere();
      center.copy(earthGeos[0].geo.boundingSphere!.center);
    }
    earth.position.copy(center);
    for (const e of earthGeos) {
      e.geo.translate(-center.x, -center.y, -center.z);
      earth.add(new THREE.Mesh(e.geo, e.mat));
    }
    this.scene.add(earth);
    this.earth = earth;
    // もちつき：動く物ごとに、回す軸（肩・足もと・もちの底）を原点にした入れ物に入れる（材質ごとに 1 つにまとめる）
    const M = ANCHORS.mochi;
    const pivots: Record<RigPart, Vec3> = { kine: M.kinePivot, rabbitA: M.rabbitABase, rabbitB: M.rabbitBBase, mochi: M.mochiBase };
    for (const part of Object.keys(rigGeos) as RigPart[]) {
      const g = new THREE.Group();
      g.position.set(...pivots[part]);
      const byMat = new Map<THREE.MeshLambertMaterial, THREE.BufferGeometry[]>();
      for (const e of rigGeos[part]!) {
        e.geo.translate(-pivots[part][0], -pivots[part][1], -pivots[part][2]);
        byMat.set(e.mat, [...(byMat.get(e.mat) ?? []), e.geo]);
      }
      for (const [mat, geos] of byMat) {
        const merged = mergeGeometries(geos);
        geos.forEach((x) => x.dispose());
        if (!merged) continue;
        const m = new THREE.Mesh(merged, mat);
        m.castShadow = true;
        m.receiveShadow = true;
        g.add(m);
      }
      this.scene.add(g);
      this.rig[part] = g;
    }
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
    this.desks.forEach((_, i) => this.applyDesk(i));
    this.setSleepers(this.sleeping);
    this.dirty = true;
  }

  /** 宇宙なので空はいつも夜。時間帯は部屋の明るさと明かりだけ少し変える */
  setPhase(phase: ScenePhase) {
    if (this.phase === phase) return;
    this.phase = phase;
    if (phase === 'night') {
      this.hemi.intensity = 1.25;
      this.sun.intensity = 1.1;
      this.crescentLight.intensity = 5;
      this.setFigureTint(0xd2d6ea);
    } else if (phase === 'evening') {
      this.hemi.intensity = 1.5;
      this.hemi.color.set(0xe0d0ff);
      this.sun.intensity = 1.35;
      this.crescentLight.intensity = 4.5;
      this.setFigureTint(0xf4ece8);
    } else {
      this.hemi.intensity = 1.7;
      this.hemi.color.set(0xc8d2ff);
      this.sun.intensity = 1.6;
      this.crescentLight.intensity = 4;
      this.setFigureTint(0xffffff);
    }
    if (phase === 'night') this.hemi.color.set(0xb8c4ff);
    this.desks.forEach((_, i) => this.applyDesk(i));
    this.dirty = true;
  }

  setDesks(states: DeskState[]) {
    states.forEach((s, i) => {
      const o = this.deskStates[i];
      if (o && o.top === s.top && o.chair === s.chair && o.lamp === s.lamp && o.screen === s.screen) return;
      this.deskStates[i] = { ...s };
      this.applyDesk(i);
    });
  }

  private applyDesk(i: number) {
    const d = this.desks[i];
    const s = this.deskStates[i];
    if (!d || !s) return;
    if (d.top) d.top.color.set(s.top ?? d.defaults.top);
    d.chair.forEach((m) => m.color.set(s.chair ?? d.defaults.chair));
    if (d.lamp) d.lamp.emissiveIntensity = s.lamp ? 1.0 : 0.12;
    if (d.screen) {
      d.screen.color.set(s.screen ? d.defaults.screen : 0x1b1f26);
      d.screen.emissiveIntensity = s.screen ? 1.0 : 0;
    }
    const night = this.phase === 'night';
    d.light.intensity = s.lamp ? (night ? 1.6 : 1.1) : 0;
    d.glow.intensity = s.screen ? (night ? 0.6 : 0.3) : 0;
    this.dirty = true;
  }

  /** テレビは無い（ゲーム中はソファでゲームをしているだけ） */
  setTv() {}

  setSleepers(sleeping: boolean[]) {
    if (sleeping.join() !== this.sleeping.join()) this.dirty = true;
    this.sleeping = sleeping;
    this.blankets.forEach((list, i) => list.forEach((b) => (b.visible = !!sleeping[i])));
  }

  /** 地球がゆっくり回り、うさぎがもちをつく。流れ星が流れている間は毎フレーム描く */
  protected animate(t: number) {
    if (this.earth) this.earth.rotation.y = t * 0.04;
    const { kine, rabbitA, rabbitB, mochi } = this.rig;
    if (kine) {
      const p = mochiPose(t / MOCHI_PERIOD);
      kine.quaternion.setFromAxisAngle(AXIS_A, p.kine + p.leanA);
      rabbitA?.quaternion.setFromAxisAngle(AXIS_A, p.leanA);
      rabbitB?.quaternion.setFromAxisAngle(AXIS_B, p.leanB);
      mochi?.scale.set(1 + p.squash * 0.5, 1 - p.squash, 1 + p.squash * 0.5);
    }
    if (this.meteors.update(t, this.camera)) this.dirty = true;
  }

  dispose() {
    this.gone = true;
    super.dispose();
  }
}

type RigPart = 'kine' | 'rabbitA' | 'rabbitB' | 'mochi';
const AXIS_A = new THREE.Vector3(...ANCHORS.mochi.rabbitAAxis).normalize();
const AXIS_B = new THREE.Vector3(...ANCHORS.mochi.rabbitBAxis).normalize();

/** もちつきで動く物の名前（足は地面につけたまま） */
function rigPartOf(name: string): RigPart | null {
  if (name === 'mochi') return 'mochi';
  if (name.startsWith('kine_') || name === 'rabbitA_arm') return 'kine';
  if (name.includes('_foot')) return null;
  if (name.startsWith('rabbitA_')) return 'rabbitA';
  if (name.startsWith('rabbitB_')) return 'rabbitB';
  return null;
}

/** House3DCanvas が部屋のテーマごとに読み込む窓口 */
export function createScene(canvas: HTMLCanvasElement): Scene3D {
  return new MoonScene(canvas);
}
export const LAYOUT = MOON_LAYOUT;
