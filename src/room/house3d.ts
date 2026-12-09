import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/**
 * 3D の家（大きな木に寄りそう木造 2 階建てのシェアハウス）。
 * 「3Dドット絵の部屋.html」の試作を、段階 4（完成形）・フロア全体・ドット感なしで固定して移したもの。
 * 2 階は個室が 2 つ（左：1 人目の部屋、右：2 人目の部屋。札は「〇〇の部屋」。どちらもベッドと机）、1 階はリビング・ダイニング・キッチン・玄関（お風呂の扉）。
 * 座標：家の床は x 0..22, z 0..14。1 階の床の上面が y = 0、2 階の床の上面が y = FLOOR2。
 */

export type HousePhase = 'day' | 'evening' | 'night';
export type Vec3 = [number, number, number];

export const FLOOR2 = 3.4;

/** 机の椅子の座面（席の順番）。勉強中・作業中はここに座る */
export const DESK_SEATS_3D: Vec3[] = [
  [5.0, FLOOR2 + 1.02, 2.2],
  [18.6, FLOOR2 + 1.02, 2.2],
];
/** 自分の部屋のベッドの枕（敷布団の高さ） */
export const PILLOWS_3D: Vec3[] = [
  [0.75, FLOOR2 + 0.7, 1.9],
  [20.55, FLOOR2 + 0.7, 2.6],
];
/** 1 階のソファ（2 人なら並ぶ） */
export function sofaSeats3D(count: number): Vec3[] {
  return count >= 2
    ? [
        [1.2, 0.93, 8.7],
        [1.2, 0.93, 10.3],
      ]
    : [[1.2, 0.93, 9.5]];
}
/** 1 階の食卓の奥の椅子（2 人なら並ぶ） */
export function diningSeats3D(count: number): Vec3[] {
  return count >= 2
    ? [
        [11.55, 0.91, 9.0],
        [13.05, 0.91, 9.0],
      ]
    : [[11.55, 0.91, 9.0]];
}
/** お風呂の扉（1 階、玄関の仕切りの手前の面）。お風呂中は扉の前に湯気と吹き出しだけを出す */
export const BATH_DOOR_3D: Vec3 = [15.1, 0, 13.2];

/** 机の見た目。色が null なら試作の色のまま（その席に誰もいないとき） */
export interface DeskState {
  top: string | null;
  chair: string | null;
  /** 勉強中：机の明かりが灯る */
  lamp: boolean;
  /** 作業中：モニターが点く */
  screen: boolean;
}

/** 家の中のキャラ（絵を描いた canvas を板にして立てる） */
export interface Figure {
  key: string;
  canvas: HTMLCanvasElement;
  /** 板の基準点（座面の中心、寝ているときは枕）の位置 */
  at: Vec3;
  /** canvas の中の基準点の位置（0..1、左下が 0） */
  center: [number, number];
  /** 板の大きさ（家の単位） */
  size: [number, number];
}

type Color = number;

const unitGeo = new THREE.BoxGeometry(1, 1, 1);

function hash(x: number, z: number) {
  const n = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

/** 色ごとに InstancedMesh にまとめて箱を積む */
class Builder {
  map = new Map<Color, number[][]>();
  constructor(private lam: (c: Color) => THREE.Material) {}
  add(color: Color, cx: number, cy: number, cz: number, sx = 1, sy = 1, sz = 1) {
    if (!this.map.has(color)) this.map.set(color, []);
    this.map.get(color)!.push([cx, cy, cz, sx, sy, sz]);
  }
  v(color: Color, gx: number, gy: number, gz: number) {
    this.add(color, gx + 0.5, gy + 0.5, gz + 0.5, 1, 1, 1);
  }
  /** own：色ごとに自分だけの材質を作る（あとで色を変えられるように） */
  build(own = false): { group: THREE.Group; mats: Map<Color, THREE.MeshLambertMaterial> } {
    const group = new THREE.Group();
    const mats = new Map<Color, THREE.MeshLambertMaterial>();
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    this.map.forEach((list, color) => {
      const mat = own ? new THREE.MeshLambertMaterial({ color }) : (this.lam(color) as THREE.MeshLambertMaterial);
      mats.set(color, mat);
      const inst = new THREE.InstancedMesh(unitGeo, mat, list.length);
      list.forEach((b, i) => {
        pos.set(b[0], b[1], b[2]);
        scl.set(b[3], b[4], b[5]);
        m4.compose(pos, q, scl);
        inst.setMatrixAt(i, m4);
      });
      inst.castShadow = true;
      inst.receiveShadow = true;
      group.add(inst);
    });
    return { group, mats };
  }
}

interface RoomLabel {
  text: string;
  floor: 1 | 2;
  pos: THREE.Vector3;
  dim?: boolean;
  /** この場所に人がいるときは札を出さない（名前の札と重ならないように） */
  spot?: string;
  /** 2 階の個室の番号（札は「〇〇の部屋」。席の順番で決まる） */
  room?: number;
}

interface DeskParts {
  top: THREE.MeshLambertMaterial;
  chair: THREE.MeshLambertMaterial;
  chairLeg: THREE.MeshLambertMaterial;
  defaults: { top: Color; chair: Color; chairLeg: Color };
  screen: THREE.Mesh;
  lamp: THREE.PointLight;
  glow: THREE.PointLight;
  state: DeskState;
}

interface FigureSprite {
  sprite: THREE.Sprite;
  texture: THREE.CanvasTexture;
  at: THREE.Vector3;
}

/** 試作の空：網点の入った空の色（夕方は新しく足した夕焼け） */
function halftoneSky(base: string, dot: string) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = base;
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = dot;
  for (let hy = 0; hy < 16; hy++) {
    for (let hx = 0; hx < 16; hx++) {
      g.beginPath();
      g.arc(hx * 16 + (hy % 2 ? 8 : 0), hy * 16, 3.1, 0, Math.PI * 2);
      g.fill();
    }
  }
  return new THREE.CanvasTexture(c);
}

/** 暖簾（のれん）に「ゆ」 */
function norenTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#2f4f93';
  g.fillRect(0, 0, 64, 32);
  g.fillStyle = '#24407c';
  g.fillRect(31, 6, 2, 26);
  g.fillStyle = '#ffffff';
  g.font = 'bold 20px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('ゆ', 32, 18);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  return t;
}

export class HouseScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 300);
  readonly controls: OrbitControls;
  readonly labels: RoomLabel[];
  /** お風呂の扉の上（吹き出しと湯気の位置） */
  readonly bathAnchor = new THREE.Vector3(BATH_DOOR_3D[0] + 0.3, 2.35, BATH_DOOR_3D[2]);

  private target = new THREE.Vector3(11, 2.2, 7);
  private camDir: THREE.Vector3;
  /** 人が回したりズームしたりしたら、画面の大きさが変わっても勝手に引き直さない */
  private framed = false;
  private fitBox: THREE.Box3;
  private phase: HousePhase | null = null;
  private desks: DeskParts[] = [];
  private blankets: THREE.Object3D[] = [];
  private figures = new Map<string, FigureSprite>();
  private figureTint = new THREE.Color(0xffffff);
  private matCache = new Map<Color, THREE.MeshLambertMaterial>();
  private owned: { dispose(): void }[] = [];
  private house = new THREE.Group();

  private hemi = new THREE.HemisphereLight(0xfff4e0, 0x8a6a4a, 0.95);
  private sun = new THREE.DirectionalLight(0xfff1d6, 0.95);
  private lampLight = new THREE.PointLight(0xffb45e, 0, 11, 2);
  private garlandLight = new THREE.PointLight(0xffbf69, 0, 9, 2);
  private skies: Record<HousePhase, THREE.Texture | THREE.Color>;
  private skyMat = new THREE.MeshLambertMaterial({ color: 0x3a74d6 });
  private hillMat = new THREE.MeshLambertMaterial({ color: 0x77a860 });
  private cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  private sunDiscMat = new THREE.MeshBasicMaterial({ color: 0xffd94d });
  private garlandMat = new THREE.MeshBasicMaterial({ color: 0xcaa050 });
  private shadeMat = new THREE.MeshLambertMaterial({ color: 0xf3ddae, emissive: 0xff9d3c, emissiveIntensity: 0.12 });
  private scrMat: THREE.MeshBasicMaterial;
  private scrOffMat = new THREE.MeshLambertMaterial({ color: 0x1b1f26 });
  private dayOut = new THREE.Group();
  private nightOut = new THREE.Group();
  private catBody: THREE.Mesh;

  constructor(canvas: HTMLCanvasElement) {
    // WebGL が使えないときはここで例外になる（呼ぶ側で 2D の家に切り替える）
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const { scene, camera } = this;
    this.skies = {
      day: halftoneSky('#3568cf', '#2b56b4'),
      evening: halftoneSky('#e08a64', '#cf7552'),
      night: new THREE.Color(0x11151f),
    };
    this.owned.push(this.skies.day as THREE.Texture, this.skies.evening as THREE.Texture);
    scene.background = this.skies.day;

    camera.position.set(11 + 17, 11.9, 7 + 27.8);
    const controls = new OrbitControls(camera, canvas);
    controls.target.copy(this.target);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 10;
    controls.maxDistance = 90;
    controls.minPolarAngle = 0.35;
    controls.maxPolarAngle = 1.42;
    controls.minAzimuthAngle = -0.2;
    controls.maxAzimuthAngle = 1.75;
    controls.addEventListener('start', () => (this.framed = true));
    controls.update();
    this.controls = controls;
    this.camDir = camera.position.clone().sub(controls.target).normalize();

    // ---------- lights ----------
    scene.add(this.hemi);
    const sun = this.sun;
    sun.position.set(20, 26, 16);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -24;
    sun.shadow.camera.right = 24;
    sun.shadow.camera.top = 24;
    sun.shadow.camera.bottom = -24;
    sun.shadow.camera.far = 90;
    sun.shadow.bias = -0.0006;
    scene.add(sun);
    this.lampLight.position.set(1.2, 2.5, 12.6); // 1 階リビングのフロアランプ
    scene.add(this.lampLight);
    this.garlandLight.position.set(18.5, FLOOR2 + 1.5, 12.6); // バルコニーのガーランド
    scene.add(this.garlandLight);

    // 画面（モニターとテレビ）のコードの絵
    const scr = document.createElement('canvas');
    scr.width = 128;
    scr.height = 80;
    const sg = scr.getContext('2d')!;
    sg.fillStyle = '#1d2733';
    sg.fillRect(0, 0, 128, 80);
    sg.fillStyle = '#2c3a4a';
    sg.fillRect(0, 0, 128, 10);
    sg.fillStyle = '#e06c5a';
    sg.fillRect(4, 3, 4, 4);
    sg.fillStyle = '#e8b34b';
    sg.fillRect(11, 3, 4, 4);
    sg.fillStyle = '#7fb069';
    sg.fillRect(18, 3, 4, 4);
    const lineCols = ['#7fb069', '#e8b34b', '#6cb4d8', '#c9d4e0', '#b48ede', '#c9d4e0', '#6cb4d8', '#e06c5a'];
    for (let li = 0; li < 8; li++) {
      sg.fillStyle = lineCols[li];
      sg.fillRect(8 + (li % 3) * 8, 16 + li * 8, 22 + ((li * 37) % 60), 3);
    }
    const scrTex = new THREE.CanvasTexture(scr);
    scrTex.magFilter = THREE.NearestFilter;
    this.owned.push(scrTex);
    this.scrMat = new THREE.MeshBasicMaterial({ map: scrTex });

    this.catBody = this.buildHouse();
    this.labels = [
      { text: 'リビング', floor: 1, spot: 'sofa', pos: new THREE.Vector3(4.2, 0.4, 9.6) },
      { text: 'ダイニング', floor: 1, spot: 'dining', pos: new THREE.Vector3(12.3, 0.4, 10.6) },
      { text: 'キッチン', floor: 1, dim: true, pos: new THREE.Vector3(18.5, 1.1, 1.6) },
      { text: 'あき部屋', floor: 2, room: 0, pos: new THREE.Vector3(3.0, FLOOR2 + 0.1, 6.6) },
      { text: 'あき部屋', floor: 2, room: 1, pos: new THREE.Vector3(18.6, FLOOR2 + 0.1, 6.6) },
      { text: 'バルコニー', floor: 2, pos: new THREE.Vector3(18.6, FLOOR2 + 1.6, 11.6) },
    ];
    this.fitBox = this.measure(this.house);
    this.setPhase('day');
  }

  private lam = (color: Color) => {
    let m = this.matCache.get(color);
    if (!m) {
      m = new THREE.MeshLambertMaterial({ color });
      this.matCache.set(color, m);
    }
    return m;
  };

  private mesh(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, mat: THREE.Material) {
    const m = new THREE.Mesh(unitGeo, mat);
    m.position.set(cx, cy, cz);
    m.scale.set(sx, sy, sz);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  /** 家と外の景色を組み立てる。息をする猫の体を返す */
  private buildHouse(): THREE.Mesh {
    const { scene } = this;
    const B = () => new Builder(this.lam);
    const mesh = this.mesh.bind(this);
    const house = this.house;
    scene.add(house);
    const floor1 = new THREE.Group();
    house.add(floor1);
    const floor2 = new THREE.Group();
    floor2.position.y = FLOOR2;
    house.add(floor2);

    const wood = 0x7c4f2c;
    const woodDark = 0x684325;
    const bedSet = (b: Builder, x0: number, z0: number, len: number, wid: number, blanketC: Color, pillowC: Color) => {
      b.add(woodDark, x0 + len / 2, 0.22, z0 + wid / 2, len, 0.44, wid);
      b.add(0xf2ead8, x0 + len / 2, 0.55, z0 + wid / 2, len - 0.15, 0.24, wid - 0.15);
      b.add(blanketC, x0 + len / 2 + 0.25, 0.62, z0 + wid / 2, len - 0.75, 0.16, wid - 0.2);
      b.add(pillowC, x0 + 0.45, 0.66, z0 + wid / 2, 0.6, 0.16, wid - 0.5);
      b.add(wood, x0 + 0.06, 0.75, z0 + wid / 2, 0.12, 1.1, wid);
    };
    const plantSet = (b: Builder, px: number, pz: number, s: number) => {
      b.add(0xb45a38, px, 0.3 * s, pz, 0.66 * s, 0.6 * s, 0.66 * s);
      b.add(0x8a4527, px, 0.63 * s, pz, 0.74 * s, 0.09 * s, 0.74 * s);
      b.add(0x6b4a2e, px, 1.0 * s, pz, 0.12 * s, 0.8 * s, 0.12 * s);
      b.add(0x5d8f4e, px, 1.62 * s, pz, 0.56 * s, 0.56 * s, 0.56 * s);
      b.add(0x6fa85c, px - 0.32 * s, 1.42 * s, pz - 0.18 * s, 0.4 * s, 0.4 * s, 0.4 * s);
      b.add(0x6fa85c, px + 0.34 * s, 1.45 * s, pz + 0.16 * s, 0.42 * s, 0.42 * s, 0.42 * s);
      b.add(0x5d8f4e, px, 1.95 * s, pz, 0.36 * s, 0.36 * s, 0.36 * s);
    };
    const mugSet = (b: Builder, mx: number, mz: number, topY: number, c: Color) => {
      b.add(c, mx, topY + 0.15, mz, 0.24, 0.3, 0.24);
      b.add(c, mx + 0.17, topY + 0.15, mz, 0.08, 0.16, 0.06);
      b.add(0x6b4226, mx, topY + 0.29, mz, 0.2, 0.03, 0.2);
    };

    const plankA = 0xb57e4f;
    const plankB = 0xa9743f;
    const plankC = 0xbf8a58;
    const tileA = 0x9fb4ba;
    const tileB = 0x8ea6ad;
    const wallA = 0x9c6b3d;
    const wallB = 0x8f6136;
    const frameC = 0xf7f2e6;
    const glassMat = new THREE.MeshLambertMaterial({ color: 0xcfeaf7, transparent: true, opacity: 0.22, depthWrite: false });
    const glassPane = (parent: THREE.Object3D, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) => {
      const g = new THREE.Mesh(unitGeo, glassMat);
      g.position.set(cx, cy, cz);
      g.scale.set(sx, sy, sz);
      g.renderOrder = 2;
      parent.add(g);
    };
    // 外壁（奥 z=-1・左 x=-1、高さ 3）
    const exteriorWalls = (leftWinZ: number) => {
      const b = B();
      for (let bx = 0; bx < 22; bx++) {
        for (let by = 0; by < 3; by++) {
          const winBack = by === 2 && ((bx >= 2 && bx <= 3) || (bx >= 17 && bx <= 18));
          if (winBack) continue;
          b.v((bx + by) % 2 ? wallA : wallB, bx, by, -1);
        }
      }
      for (let lz = 0; lz < 14; lz++) {
        for (let ly = 0; ly < 3; ly++) {
          const winLeft = ly === 2 && lz >= leftWinZ && lz <= leftWinZ + 1;
          if (winLeft) continue;
          b.v((lz + ly) % 2 ? wallB : wallA, -1, ly, lz);
        }
      }
      for (let cy = 0; cy < 3; cy++) b.v(wallA, -1, cy, -1);
      for (let sx = 0; sx < 22; sx++) {
        b.add(0x8a5a36, sx + 0.5, 0.14, -0.44, 1, 0.28, 0.1);
        b.add(0x6e4a2f, sx + 0.5, 2.93, -0.5, 1, 0.16, 1.02);
      }
      for (let sz = 0; sz < 14; sz++) {
        b.add(0x8a5a36, -0.44, 0.14, sz + 0.5, 0.1, 0.28, 1);
        b.add(0x6e4a2f, -0.5, 2.93, sz + 0.5, 1.02, 0.16, 1);
      }
      return b;
    };
    const windowFrames = (parent: THREE.Object3D, leftWinCz: number) => {
      const wf = B();
      const backFrame = (cx: number) => {
        wf.add(frameC, cx, 1.93, -0.5, 2.36, 0.16, 1.24);
        wf.add(frameC, cx, 3.02, -0.5, 2.36, 0.16, 1.24);
        wf.add(frameC, cx - 1.07, 2.48, -0.5, 0.16, 1.24, 1.24);
        wf.add(frameC, cx + 1.07, 2.48, -0.5, 0.16, 1.24, 1.24);
        wf.add(frameC, cx, 2.48, -0.5, 0.07, 1.0, 0.07);
        wf.add(frameC, cx, 2.48, -0.5, 2.0, 0.07, 0.07);
      };
      backFrame(3);
      backFrame(18);
      wf.add(frameC, -0.5, 1.93, leftWinCz, 1.24, 0.16, 2.36);
      wf.add(frameC, -0.5, 3.02, leftWinCz, 1.24, 0.16, 2.36);
      wf.add(frameC, -0.5, 2.48, leftWinCz - 1.07, 1.24, 1.24, 0.16);
      wf.add(frameC, -0.5, 2.48, leftWinCz + 1.07, 1.24, 1.24, 0.16);
      parent.add(wf.build().group);
      glassPane(parent, 3, 2.48, -0.5, 2, 1, 0.05);
      glassPane(parent, 18, 2.48, -0.5, 2, 1, 0.05);
      glassPane(parent, -0.5, 2.48, leftWinCz, 0.05, 1, 2);
    };

    // ================= 1 階：床・壁・階段・玄関 =================
    const sh1 = exteriorWalls(8);
    for (let fx = 0; fx < 22; fx++) {
      for (let fz = 0; fz < 14; fz++) {
        const inEntrance = fx >= 17 && fz >= 11;
        let fc: Color;
        if (inEntrance) {
          fc = (fx + fz) % 2 ? tileA : tileB;
        } else {
          fc = fz % 3 === 0 ? plankA : fz % 3 === 1 ? plankB : plankC;
          if (hash(fx, fz) > 0.88) fc = 0x9c683a;
        }
        sh1.v(fc, fx, -1, fz);
      }
    }
    for (let ex = 0; ex < 22; ex++) sh1.add(0x7c4f2c, ex + 0.5, -1.28, 14.02, 1, 0.44, 0.06);
    for (let ez = 0; ez < 14; ez++) sh1.add(0x7c4f2c, 22.02, -1.28, ez + 0.5, 0.06, 0.44, 1);
    // 階段：z 5.5..7.5 を、x 14.5（下）から 2 階の廊下へ西向きに上がる
    const stairC = 0xa9743f;
    const railWood = 0x6e4a2f;
    for (let si = 0; si < 10; si++) {
      const topY = 0.34 * (si + 1);
      const scx = 14.5 - (si + 0.5) * 0.65;
      sh1.add(stairC, scx, topY / 2, 6.5, 0.65, topY, 2.0);
      sh1.add(railWood, scx, topY + 0.45, 7.58, 0.09, 0.9, 0.09);
      sh1.add(railWood, scx, topY + 0.92, 7.58, 0.7, 0.08, 0.12);
    }
    // 奥の物置の箱
    sh1.add(0x8fa8bf, 9.6, 0.35, 1.3, 1.3, 0.7, 1.1);
    sh1.add(0xc9a86a, 11.3, 0.28, 1.1, 1.1, 0.56, 0.9);
    sh1.add(0x7490ab, 9.6, 0.85, 1.3, 1.0, 0.3, 0.8);
    // 玄関：仕切り・靴箱・マット・傘立て
    const entC = 0xbd9060;
    sh1.add(entC, 15, 1.5, 9.8, 0.14, 3.0, 1.6);
    sh1.add(entC, 15, 1.5, 13.2, 0.14, 3.0, 1.6);
    sh1.add(woodDark, 21.3, 0.65, 12.5, 1.1, 1.3, 2.0);
    sh1.add(0x8a5a36, 21.3, 1.34, 12.5, 1.14, 0.08, 2.04);
    sh1.add(0x7a4a3a, 19.3, 0.04, 12.5, 2.4, 0.07, 1.4);
    sh1.add(0x3a3a40, 17.5, 0.3, 13.5, 0.34, 0.6, 0.34);
    sh1.add(0x5b7fb4, 17.5, 0.85, 13.5, 0.05, 0.55, 0.05);
    // お風呂の扉（玄関の仕切りの手前の面。玄関から入る）と暖簾
    const [dx, , dz] = BATH_DOOR_3D;
    sh1.add(frameC, dx, 1.05, dz - 0.58, 0.16, 2.1, 0.14);
    sh1.add(frameC, dx, 1.05, dz + 0.58, 0.16, 2.1, 0.14);
    sh1.add(frameC, dx, 2.16, dz, 0.16, 0.14, 1.3);
    sh1.add(0x9c6b4a, dx - 0.04, 1.02, dz, 0.08, 2.04, 1.02);
    sh1.add(0xd9c39a, dx + 0.02, 1.0, dz - 0.36, 0.06, 0.2, 0.08);
    floor1.add(sh1.build().group);
    const norenTex = norenTexture();
    this.owned.push(norenTex);
    const noren = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 0.56), new THREE.MeshLambertMaterial({ map: norenTex }));
    noren.position.set(dx + 0.1, 1.8, dz);
    noren.rotation.y = Math.PI / 2;
    floor1.add(noren);
    windowFrames(floor1, 9);

    // ================= 2 階：床（吹き抜けと階段の穴）・壁・バルコニー =================
    const sh2 = exteriorWalls(2);
    // 2 階の床は「全体」表示では半透明にして、下の 1 階を見せる
    const slabB = B();
    for (let tx = 0; tx < 22; tx++) {
      for (let tz = 0; tz < 8; tz++) {
        if (tx >= 8 && tx <= 14 && tz >= 5) continue; // 階段の穴
        let pc = tz % 3 === 0 ? plankA : tz % 3 === 1 ? plankB : plankC;
        if (hash(tx + 40, tz) > 0.88) pc = 0x9c683a;
        slabB.add(pc, tx + 0.5, -0.14, tz + 0.5, 1, 0.28, 1);
      }
    }
    for (let bx2 = 15; bx2 < 22; bx2++) {
      for (let bz2 = 8; bz2 < 14; bz2++) {
        slabB.add((bx2 + bz2) % 2 ? tileA : tileB, bx2 + 0.5, -0.14, bz2 + 0.5, 1, 0.28, 1);
      }
    }
    slabB.add(0x7c4f2c, 7.5, -0.14, 8.03, 15, 0.28, 0.06);
    slabB.add(0x7c4f2c, 18.5, -0.14, 14.03, 7, 0.28, 0.06);
    slabB.add(0x7c4f2c, 22.03, -0.14, 11, 0.06, 0.28, 6);
    slabB.add(0x7c4f2c, 22.03, -0.14, 4, 0.06, 0.28, 8);
    // 廊下の手すり（吹き抜けの縁）と階段の囲い
    const railH = (cx: number, cz: number, len: number) => {
      for (let px = cx - len / 2 + 0.3; px <= cx + len / 2 - 0.2; px += 1.43) sh2.add(frameC, px, 0.5, cz, 0.09, 1.0, 0.09);
      sh2.add(frameC, cx, 1.02, cz, len, 0.1, 0.12);
      sh2.add(frameC, cx, 0.55, cz, len, 0.06, 0.08);
    };
    const railV = (cx: number, cz: number, len: number) => {
      for (let pz = cz - len / 2 + 0.3; pz <= cz + len / 2 - 0.2; pz += 1.43) sh2.add(frameC, cx, 0.5, pz, 0.09, 1.0, 0.09);
      sh2.add(frameC, cx, 1.02, cz, 0.12, 0.1, len);
      sh2.add(frameC, cx, 0.55, cz, 0.08, 0.06, len);
    };
    railH(7.5, 7.93, 14.6);
    railH(11.5, 5.07, 6.6);
    railV(14.93, 6.5, 3.0);
    railH(18.5, 13.93, 7.0);
    railV(21.93, 11.5, 5.0);
    railV(15.07, 11.5, 5.0);
    // バルコニーの掃き出し窓の枠
    sh2.add(frameC, 18.5, 2.18, 8, 7.0, 0.12, 0.14);
    sh2.add(frameC, 18.5, 0.06, 8, 7.0, 0.12, 0.14);
    sh2.add(frameC, 18.9, 1.1, 8, 0.1, 2.1, 0.1);
    floor2.add(sh2.build().group);
    // 個室の仕切りは「全体」表示では外す（試作と同じ）
    const slab = slabB.build(true);
    slab.mats.forEach((m) => {
      m.transparent = true;
      m.opacity = 0.32;
    });
    slab.group.children.forEach((c) => (c.castShadow = false));
    floor2.add(slab.group);
    windowFrames(floor2, 2.5);
    glassPane(floor2, 16.7, 1.05, 8, 3.0, 2.1, 0.05);
    glassPane(floor2, 20.9, 1.05, 8, 2.2, 2.1, 0.05);

    // ================= 外の景色：空の板・丘・昼と夜の飾り =================
    const scenery = new THREE.Group();
    scene.add(scenery);
    const noShadow = (o: THREE.Object3D) => {
      o.traverse((c) => {
        c.castShadow = false;
        c.receiveShadow = false;
      });
      return o;
    };
    scenery.add(noShadow(mesh(11, 3.4, -2.6, 27, 7.2, 0.2, this.skyMat)));
    scenery.add(noShadow(mesh(-2.6, 3.4, 7, 0.2, 7.2, 17, this.skyMat)));
    for (const h of [
      [4, 1.5, 3.4, 1.9],
      [9, 1.3, 4.2, 1.5],
      [15, 1.45, 3.6, 1.8],
      [20, 1.25, 3.0, 1.4],
    ]) {
      const m = mesh(h[0], h[1] - 0.6, -2.3, h[2], h[3], 0.25, this.hillMat);
      m.castShadow = false;
      scenery.add(m);
    }
    this.dayOut.add(mesh(3.6, 6.3, -2.3, 0.55, 0.55, 0.18, this.sunDiscMat));
    for (const c of [
      [6.5, 6.5, 1.5, 0.26],
      [6.2, 6.28, 0.8, 0.2],
      [13, 6.7, 1.8, 0.28],
      [12.6, 6.46, 0.9, 0.2],
      [19.5, 6.1, 1.2, 0.24],
    ]) {
      this.dayOut.add(noShadow(mesh(c[0], c[1], -2.3, c[2], c[3], 0.2, this.cloudMat)));
    }
    scenery.add(this.dayOut);
    this.nightOut.add(mesh(18.6, 6.3, -2.3, 0.5, 0.5, 0.18, new THREE.MeshBasicMaterial({ color: 0xf2ead2 })));
    const starB = B();
    for (const p of [
      [2.5, 6.6],
      [5.5, 5.9],
      [8.5, 6.8],
      [11, 6.0],
      [14, 6.9],
      [16.5, 5.8],
      [20.5, 6.7],
      [21.5, 6.0],
      [7, 5.5],
      [12.5, 5.4],
    ]) {
      starB.add(0xffffff, p[0], p[1], -2.32, 0.1, 0.1, 0.05);
    }
    this.nightOut.add(noShadow(starB.build().group));
    this.nightOut.visible = false;
    scenery.add(this.nightOut);

    // ---------- 家の後ろの大きな木（葉の茂みとつる） ----------
    const treeB = B();
    const bark = 0x6b4226;
    const barkD = 0x5d3a20;
    treeB.add(bark, 11, 3.2, -2.0, 2.4, 8.6, 1.3);
    treeB.add(barkD, 11, 7.6, -2.0, 1.6, 1.4, 1.1);
    treeB.add(bark, 7.4, 7.9, -2.0, 5.6, 0.7, 0.9);
    treeB.add(bark, 14.8, 8.1, -2.0, 6.2, 0.7, 0.9);
    const leafCols = [0x4e7d3a, 0x5d8f42, 0x6fa34e, 0x7fb069, 0x3f6d33];
    for (let cgx = 3.4; cgx <= 18.6; cgx += 0.92) {
      for (let cgy = 8.2; cgy <= 11.4; cgy += 0.92) {
        for (let cgz = -3.8; cgz <= 0.2; cgz += 0.92) {
          const ex = (cgx - 11) / 7.8;
          const ey = (cgy - 9.8) / 1.95;
          const ez = (cgz + 1.8) / 2.15;
          if (ex * ex + ey * ey + ez * ez > 1) continue;
          if (hash(cgx * 3.7, cgy * 5.1 + cgz) < 0.22) continue;
          const lc = leafCols[Math.floor(hash(cgx * 9.1, cgz * 7.3 + cgy) * leafCols.length)];
          treeB.add(lc, cgx, cgy, cgz, 0.88, 0.88, 0.88);
        }
      }
    }
    for (const [vx, vlen] of [
      [5.2, 2.4],
      [7.8, 3.6],
      [13.8, 2.8],
      [16.8, 3.2],
    ]) {
      for (let vy = 0; vy < vlen; vy += 0.34) {
        const off = Math.round(vy / 0.34) % 2 ? 0.09 : -0.09;
        const vc = leafCols[Math.floor(hash(vx * 13.7, vy * 7.9) * leafCols.length)];
        treeB.add(vc, vx + off, 7.9 - vy, -1.15, 0.13, 0.3, 0.13);
        if (Math.round(vy / 0.34) % 3 === 0) treeB.add(vc, vx + off * 2.4, 7.9 - vy, -1.1, 0.24, 0.2, 0.24);
      }
    }
    scenery.add(noShadow(treeB.build().group));

    // ---------- ガーランドの電球（夜に灯る） ----------
    const garland = new THREE.Group();
    const garlandRun = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, sag: number, bulbs: number) => {
      for (let gi = 0; gi <= bulbs; gi++) {
        const gt = gi / bulbs;
        const bulb = new THREE.Mesh(unitGeo, this.garlandMat);
        bulb.scale.set(0.12, 0.15, 0.12);
        bulb.position.set(x0 + (x1 - x0) * gt, y0 + (y1 - y0) * gt - Math.sin(gt * Math.PI) * sag, z0 + (z1 - z0) * gt);
        garland.add(bulb);
      }
    };
    garlandRun(15.2, FLOOR2 + 1.08, 13.95, 21.8, FLOOR2 + 1.08, 13.95, 0.38, 14);
    garlandRun(0.3, FLOOR2 - 0.12, 8.12, 14.7, FLOOR2 - 0.12, 8.12, 0.42, 16);
    garlandRun(5.0, 8.3, -1.5, 0.1, 6.35, -0.5, 0.5, 9);
    scene.add(garland);

    // ================= 2 階の個室：ベッドと机（机と椅子の色は席の人の設定） =================
    const b0 = B();
    bedSet(b0, 0.25, 0.9, 3.1, 2.0, 0x5b7fb4, 0xdcebf7); // 左の部屋（青）
    b0.add(0x41618f, 1.8, 0.72, 1.9, 1.4, 0.1, 1.6);
    b0.add(woodDark, 20.9, 0.22, 3.4, 0.5, 0.44, 2.6); // 右の部屋（暖色）のベッド
    b0.add(0xf2ead8, 20.55, 0.55, 3.4, 1.15, 0.24, 2.45);
    b0.add(0xe08b4e, 20.55, 0.62, 3.95, 1.2, 0.16, 1.3);
    b0.add(0xf7e3c3, 20.55, 0.66, 2.55, 0.9, 0.16, 0.6);
    b0.add(wood, 20.55, 0.75, 2.12, 1.3, 1.1, 0.12);
    floor2.add(b0.build().group);
    this.desks = [this.buildDesk(floor2, 5.0, 0x4e7d78), this.buildDesk(floor2, 18.6, 0xc9743c)];
    floor2.add(noShadow(mesh(3.95, 0.82, 1.52, 0.09, 0.09, 0.03, new THREE.MeshBasicMaterial({ color: 0x7fe08a }))));
    floor2.add(noShadow(mesh(17.55, 0.82, 1.52, 0.09, 0.09, 0.03, new THREE.MeshBasicMaterial({ color: 0xffb45e }))));
    // 寝ているときの掛け布団のふくらみ
    const blanket = (cx: number, cz: number, sx: number, sz: number, c: Color) => {
      const m = mesh(cx, 0.8, cz, sx, 0.22, sz, this.lam(c));
      m.visible = false;
      floor2.add(m);
      return m;
    };
    this.blankets = [blanket(2.15, 1.9, 2.1, 1.75, 0x6a8cc4), blanket(20.55, 3.75, 1.15, 1.75, 0xe8955a)];

    // ================= 1 階リビング：ラグ・ソファ・テレビ・ローテーブル =================
    const b1 = B();
    for (let rx = 1; rx <= 7; rx++) {
      for (let rz = 7; rz <= 11; rz++) {
        const border = rx === 1 || rx === 7 || rz === 7 || rz === 11;
        let rc = border ? 0x2f7f78 : 0xeec25e;
        if (!border && rz === 9 && rx >= 3 && rx <= 5) rc = 0xc6503f;
        if (!border && rz === 8 && rx === 4) rc = 0x2f7f78;
        if (!border && rz === 10 && rx === 4) rc = 0xe07b39;
        b1.add(rc, rx + 0.5, 0.035, rz + 0.5, 1, 0.07, 1);
      }
    }
    const sofaC = 0x2e5cb8;
    const sofaD = 0x24488f;
    b1.add(sofaD, 0.95, 0.32, 9.5, 1.5, 0.64, 4.4);
    b1.add(sofaC, 1.05, 0.78, 9.5, 1.35, 0.3, 4.2);
    b1.add(sofaC, 0.42, 1.05, 9.5, 0.55, 1.85, 4.4);
    b1.add(sofaC, 1.0, 0.95, 7.45, 1.5, 0.55, 0.5);
    b1.add(sofaC, 1.0, 0.95, 11.55, 1.5, 0.55, 0.5);
    b1.add(0xe07b39, 0.85, 1.05, 8.6, 0.35, 0.55, 0.9);
    b1.add(0xf2ead8, 0.85, 1.05, 10.4, 0.35, 0.55, 0.9);
    plantSet(b1, 1.0, 5.8, 0.9);
    b1.add(woodDark, 7.6, 0.45, 9.5, 0.7, 0.9, 3.4);
    b1.add(0x232328, 7.6, 1.85, 9.5, 0.12, 1.9, 3.1);
    b1.add(wood, 3.9, 0.62, 9.5, 2.0, 0.14, 1.2);
    b1.add(woodDark, 3.05, 0.3, 9.05, 0.14, 0.5, 0.14);
    b1.add(woodDark, 4.75, 0.3, 9.05, 0.14, 0.5, 0.14);
    b1.add(woodDark, 3.05, 0.3, 9.95, 0.14, 0.5, 0.14);
    b1.add(woodDark, 4.75, 0.3, 9.95, 0.14, 0.5, 0.14);
    floor1.add(b1.build().group);
    const tv = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 1.7), this.scrMat);
    tv.position.set(7.53, 1.85, 9.5);
    tv.rotation.y = -Math.PI / 2;
    floor1.add(tv);

    // ================= 2 階：本棚・コルクボード・収納 =================
    const b2 = B();
    const shelfW = 0x6e4a2f;
    b2.add(shelfW, 15.5, 1.7, 0.35, 0.9, 3.4, 0.12);
    b2.add(shelfW, 15.5, 1.7, 3.85, 0.9, 3.4, 0.12);
    b2.add(shelfW, 15.5, 3.34, 2.1, 0.9, 0.14, 3.6);
    b2.add(shelfW, 15.5, 0.07, 2.1, 0.9, 0.14, 3.6);
    b2.add(shelfW, 15.5, 1.16, 2.1, 0.84, 0.1, 3.5);
    b2.add(shelfW, 15.5, 2.26, 2.1, 0.84, 0.1, 3.5);
    const bookCols = [0xc65b4e, 0xe0a458, 0x4e7d78, 0x5b7fb4, 0x8a6fb8, 0xd9cfc0, 0x7fb069, 0xd87b9a];
    [0.14, 1.21, 2.31].forEach((base, ri) => {
      let z = 0.6;
      const seed = ri * 7 + 3;
      while (z < 3.5) {
        const bw = 0.13 + hash(z * 3.1, seed) * 0.1;
        const bh = 0.52 + hash(z * 5.7, seed + 1) * 0.3;
        const col = bookCols[Math.floor(hash(z * 9.3, seed + 2) * bookCols.length)];
        if (hash(z * 13.7, seed + 3) > 0.82) {
          z += 0.3;
          continue;
        }
        b2.add(col, 15.5, base + bh / 2, z + bw / 2, 0.55, bh, bw);
        z += bw + 0.015;
      }
    });
    b2.add(0x8a5a36, 18.6, 2.38, 0.05, 3.5, 1.16, 0.07);
    b2.add(0xc9a06b, 18.6, 2.38, 0.09, 3.3, 0.98, 0.05);
    b2.add(0xf2f2f2, 17.5, 2.6, 0.14, 0.42, 0.34, 0.03);
    b2.add(0xf7c873, 18.15, 2.52, 0.14, 0.36, 0.44, 0.03);
    b2.add(0xa8d8b9, 18.75, 2.62, 0.14, 0.4, 0.3, 0.03);
    b2.add(0xf2a7bb, 19.35, 2.5, 0.14, 0.34, 0.4, 0.03);
    b2.add(0xa8c8e8, 19.8, 2.66, 0.14, 0.3, 0.26, 0.03);
    b2.add(0xc65b4e, 17.5, 2.79, 0.16, 0.09, 0.09, 0.04);
    b2.add(0x4e7d78, 18.75, 2.81, 0.16, 0.09, 0.09, 0.04);
    b2.add(0x8fa8bf, 6.35, 0.8, 4.35, 1.1, 1.6, 1.1);
    b2.add(0x7490ab, 6.35, 1.62, 4.35, 1.14, 0.08, 1.14);
    b2.add(0xdcebf7, 5.83, 0.85, 4.35, 0.05, 0.5, 0.08);
    floor2.add(b2.build().group);

    // ================= 1 階：ダイニングとキッチン =================
    const b3 = B();
    b3.add(0xd9d2c2, 18.5, 0.55, 0.65, 6.4, 1.1, 1.3);
    b3.add(0xf3ead6, 18.5, 1.16, 0.65, 6.6, 0.12, 1.45);
    b3.add(0xf4f6f8, 14.35, 1.1, 0.68, 1.05, 2.2, 1.25);
    b3.add(0xc9ced4, 14.35, 1.62, 0.68, 1.07, 0.05, 1.27);
    b3.add(0x8a8f96, 13.92, 1.3, 1.33, 0.06, 0.5, 0.06);
    b3.add(0x3a3a40, 16.7, 1.23, 0.65, 1.1, 0.03, 0.9);
    b3.add(0x8a8f96, 20.1, 1.23, 0.65, 1.2, 0.03, 0.85);
    b3.add(0xb9bec6, 20.1, 1.45, 0.3, 0.1, 0.4, 0.1);
    b3.add(0xc65b4e, 21.4, 1.42, 0.7, 0.34, 0.4, 0.3);
    b3.add(0xd9cfc0, 15.6, 1.3, 0.6, 0.7, 0.16, 0.5);
    b3.add(0xe06c5a, 15.5, 1.44, 0.55, 0.18, 0.12, 0.18);
    b3.add(0x7fb069, 15.75, 1.44, 0.7, 0.16, 0.12, 0.16);
    b3.add(wood, 12.3, 1.42, 10.6, 3.0, 0.16, 1.9); // 吹き抜けの下の食卓
    b3.add(woodDark, 11.0, 0.7, 9.85, 0.16, 1.3, 0.16);
    b3.add(woodDark, 13.6, 0.7, 9.85, 0.16, 1.3, 0.16);
    b3.add(woodDark, 11.0, 0.7, 11.35, 0.16, 1.3, 0.16);
    b3.add(woodDark, 13.6, 0.7, 11.35, 0.16, 1.3, 0.16);
    const diningChair = (cx: number, cz: number, backDz: number, c: Color) => {
      b3.add(c, cx, 0.85, cz, 0.95, 0.12, 0.85);
      b3.add(c, cx, 1.5, cz + backDz, 0.95, 1.2, 0.11);
      b3.add(woodDark, cx - 0.38, 0.4, cz - 0.32, 0.1, 0.8, 0.1);
      b3.add(woodDark, cx + 0.38, 0.4, cz - 0.32, 0.1, 0.8, 0.1);
      b3.add(woodDark, cx - 0.38, 0.4, cz + 0.32, 0.1, 0.8, 0.1);
      b3.add(woodDark, cx + 0.38, 0.4, cz + 0.32, 0.1, 0.8, 0.1);
    };
    // 椅子は 2 脚とも奥に並べる（座った人がこちらを向くように）
    const [d1, d2] = diningSeats3D(2);
    diningChair(d1[0], d1[2], -0.42, 0x4e7d78);
    diningChair(d2[0], d2[2], -0.42, 0xc9743c);
    floor1.add(b3.build().group);

    // ================= 2 階バルコニー：植物・椅子・望遠鏡 =================
    const b4b = B();
    plantSet(b4b, 16.2, 12.9, 1.0);
    plantSet(b4b, 21.0, 9.9, 0.8);
    b4b.add(0xb45a38, 19.6, 0.25, 13.2, 0.55, 0.5, 0.55);
    b4b.add(0x5d8f4e, 19.6, 0.72, 13.2, 0.5, 0.45, 0.5);
    b4b.add(0x4e7d78, 20.3, 0.8, 11.6, 0.95, 0.12, 0.85);
    b4b.add(0x4e7d78, 20.3, 1.45, 12.05, 0.95, 1.2, 0.11);
    b4b.add(0x3f6661, 19.9, 0.38, 11.3, 0.1, 0.75, 0.1);
    b4b.add(0x3f6661, 20.7, 0.38, 11.3, 0.1, 0.75, 0.1);
    b4b.add(0x3f6661, 19.9, 0.38, 11.95, 0.1, 0.75, 0.1);
    b4b.add(0x3f6661, 20.7, 0.38, 11.95, 0.1, 0.75, 0.1);
    b4b.add(wood, 18.9, 0.55, 12.3, 0.7, 0.1, 0.7);
    b4b.add(woodDark, 18.9, 0.27, 12.3, 0.12, 0.45, 0.12);
    b4b.add(0x5d8f4e, 15.18, 0.3, 13.86, 0.2, 0.34, 0.2);
    b4b.add(0x6fa85c, 15.14, 0.72, 13.9, 0.24, 0.3, 0.24);
    b4b.add(0x5d8f4e, 15.2, 1.12, 13.84, 0.2, 0.32, 0.2);
    b4b.add(0x7fb069, 15.3, 1.3, 13.95, 0.3, 0.18, 0.3);
    floor2.add(b4b.build().group);
    const tele = new THREE.Group();
    const white = this.lam(0xf2f2f2);
    const black = this.lam(0x2b2b30);
    const tube = mesh(16.55, 1.28, 12.55, 1.25, 0.3, 0.3, white);
    tube.rotation.z = 0.55;
    tele.add(tube);
    const tubeEnd = mesh(17.12, 1.58, 12.55, 0.34, 0.36, 0.36, black);
    tubeEnd.rotation.z = 0.55;
    tele.add(tubeEnd);
    const eye = mesh(15.95, 1.0, 12.55, 0.3, 0.16, 0.16, black);
    eye.rotation.z = 0.55;
    tele.add(eye);
    for (const lp of [
      [0.38, 0],
      [-0.38, 0],
      [0, 0.38],
      [0, -0.38],
    ]) {
      const leg = mesh(16.55 + lp[0] * 0.55, 0.5, 12.55 + lp[1] * 0.55, 0.07, 1.05, 0.07, this.lam(0x3a3a40));
      leg.rotation.z = lp[0] ? -lp[0] * 0.62 : 0;
      leg.rotation.x = lp[1] ? lp[1] * 0.62 : 0;
      tele.add(leg);
    }
    floor2.add(tele);

    // ================= 1 階：マグカップ・クッション・フロアランプ・ポスター・猫 =================
    const b4a = B();
    mugSet(b4a, 3.5, 9.2, 0.69, 0xc65b4e);
    mugSet(b4a, 4.3, 9.85, 0.69, 0x5b7fb4);
    mugSet(b4a, 11.7, 10.2, 1.5, 0xc65b4e);
    mugSet(b4a, 13.0, 10.35, 1.5, 0x5b7fb4);
    b4a.add(0xe0a458, 8.6, 0.16, 12.7, 0.95, 0.3, 0.95);
    b4a.add(0xc78f3e, 8.6, 0.33, 12.7, 0.7, 0.06, 0.7);
    b4a.add(0x3a3a40, 1.1, 0.05, 12.7, 0.62, 0.1, 0.62);
    b4a.add(0x3a3a40, 1.1, 1.3, 12.7, 0.1, 2.5, 0.1);
    floor1.add(b4a.build().group);
    floor1.add(mesh(1.1, 2.78, 12.7, 0.92, 0.62, 0.92, this.shadeMat));
    floor1.add(mesh(1.1, 3.14, 12.7, 0.66, 0.12, 0.66, this.shadeMat));

    const pc = document.createElement('canvas');
    pc.width = 24;
    pc.height = 30;
    const pg = pc.getContext('2d')!;
    pg.fillStyle = '#f7c873';
    pg.fillRect(0, 0, 24, 30);
    pg.fillStyle = '#f29d5c';
    pg.fillRect(0, 10, 24, 20);
    pg.fillStyle = '#e06c5a';
    pg.fillRect(0, 19, 24, 11);
    pg.fillStyle = '#ffe9a8';
    pg.fillRect(9, 6, 6, 6);
    pg.fillStyle = '#7a4a63';
    pg.beginPath();
    pg.moveTo(0, 30);
    pg.lineTo(7, 16);
    pg.lineTo(13, 30);
    pg.fill();
    pg.fillStyle = '#5d3a52';
    pg.beginPath();
    pg.moveTo(9, 30);
    pg.lineTo(17, 14);
    pg.lineTo(24, 30);
    pg.fill();
    pg.fillStyle = '#fff3d6';
    pg.fillRect(15, 13, 4, 2);
    const pTex = new THREE.CanvasTexture(pc);
    pTex.magFilter = THREE.NearestFilter;
    this.owned.push(pTex);
    floor1.add(mesh(0.05, 1.95, 4.6, 0.07, 1.64, 1.34, this.lam(0xf7f2e6)));
    const pArt = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 1.48), new THREE.MeshLambertMaterial({ map: pTex }));
    pArt.position.set(0.1, 1.95, 4.6);
    pArt.rotation.y = Math.PI / 2;
    floor1.add(pArt);

    const cat = new THREE.Group();
    const catBodyMat = new THREE.MeshLambertMaterial({ color: 0xe6cd9d });
    const catPatchMat = new THREE.MeshLambertMaterial({ color: 0xb08954 });
    const catBox = (mat: THREE.Material, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) => {
      const m = mesh(cx, cy, cz, sx, sy, sz, mat);
      cat.add(m);
      return m;
    };
    const catBody = catBox(catBodyMat, 5.3, 0.37, 10.6, 1.15, 0.44, 0.72);
    catBox(catPatchMat, 5.05, 0.6, 10.45, 0.4, 0.06, 0.4);
    catBox(catBodyMat, 5.98, 0.37, 10.75, 0.52, 0.48, 0.52);
    catBox(catBodyMat, 5.8, 0.67, 10.57, 0.13, 0.16, 0.13);
    catBox(catBodyMat, 6.15, 0.67, 10.57, 0.13, 0.16, 0.13);
    catBox(catPatchMat, 4.62, 0.23, 10.95, 0.34, 0.14, 0.14);
    catBox(catPatchMat, 4.52, 0.23, 10.67, 0.14, 0.14, 0.44);
    catBox(catBodyMat, 5.7, 0.2, 11.07, 0.42, 0.14, 0.16);
    floor1.add(cat);
    return catBody;
  }

  /** 個室の机・モニター・椅子。天板と椅子は色を変えられるよう自分だけの材質にする */
  private buildDesk(parent: THREE.Object3D, cx: number, chairC: Color): DeskParts {
    const wood = 0x7c4f2c;
    const woodDark = 0x684325;
    const cd = chairC === 0x4e7d78 ? 0x3f6661 : 0xa85a30;
    const own = new Builder(this.lam);
    own.add(wood, cx, 1.55, 0.95, 3.2, 0.18, 1.5);
    own.add(chairC, cx, 0.95, 2.2, 1.15, 0.14, 1.0);
    own.add(chairC, cx, 1.78, 2.67, 1.15, 1.5, 0.13);
    own.add(cd, cx - 0.48, 0.44, 1.82, 0.11, 0.9, 0.11);
    own.add(cd, cx + 0.48, 0.44, 1.82, 0.11, 0.9, 0.11);
    own.add(cd, cx - 0.48, 0.44, 2.6, 0.11, 0.9, 0.11);
    own.add(cd, cx + 0.48, 0.44, 2.6, 0.11, 0.9, 0.11);
    const built = own.build(true);
    parent.add(built.group);
    const b = new Builder(this.lam);
    b.add(woodDark, cx - 1.45, 0.73, 0.38, 0.16, 1.46, 0.16);
    b.add(woodDark, cx + 1.45, 0.73, 0.38, 0.16, 1.46, 0.16);
    b.add(woodDark, cx - 1.45, 0.73, 1.52, 0.16, 1.46, 0.16);
    b.add(woodDark, cx + 1.45, 0.73, 1.52, 0.16, 1.46, 0.16);
    b.add(0x2b2b30, cx, 1.7, 0.68, 0.5, 0.1, 0.3);
    b.add(0x2b2b30, cx, 1.86, 0.68, 0.1, 0.36, 0.1);
    b.add(0x232328, cx, 2.42, 0.68, 1.78, 1.06, 0.1);
    b.add(0x3a3a40, cx, 1.68, 1.28, 1.35, 0.06, 0.46);
    b.add(0x33333a, cx - 1.05, 0.52, 0.95, 0.55, 1.04, 1.1);
    parent.add(b.build().group);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.9), this.scrOffMat);
    screen.position.set(cx, 2.42, 0.74);
    parent.add(screen);
    // 机の明かり（勉強中）とモニターの光（作業中）
    const lamp = new THREE.PointLight(0xffc98a, 0, 7, 2);
    lamp.position.set(cx - 0.6, FLOOR2 + 2.4, 1.6);
    this.scene.add(lamp);
    const glow = new THREE.PointLight(0x9fc4ff, 0, 5, 2);
    glow.position.set(cx, FLOOR2 + 2.3, 1.8);
    this.scene.add(glow);
    return {
      top: built.mats.get(wood)!,
      chair: built.mats.get(chairC)!,
      chairLeg: built.mats.get(cd)!,
      defaults: { top: wood, chair: chairC, chairLeg: cd },
      screen,
      lamp,
      glow,
      state: { top: null, chair: null, lamp: false, screen: false },
    };
  }

  /** カメラを引く距離を決めるための、家の箱（実際の形から測る。後ろの木と空の板は帯からはみ出してよい） */
  private measure(root: THREE.Object3D) {
    this.scene.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const corner = new THREE.Vector3();
    const mInst = new THREE.Matrix4();
    const mWorld = new THREE.Matrix4();
    root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh || !m.geometry) return;
      const geo = m.geometry;
      if (!geo.boundingBox) geo.computeBoundingBox();
      const gb = geo.boundingBox!;
      const inst = obj as THREE.InstancedMesh;
      const n = inst.isInstancedMesh ? inst.count : 1;
      for (let i = 0; i < n; i++) {
        if (inst.isInstancedMesh) {
          inst.getMatrixAt(i, mInst);
          mWorld.multiplyMatrices(obj.matrixWorld, mInst);
        } else mWorld.copy(obj.matrixWorld);
        for (let c = 0; c < 8; c++) {
          corner.set(c & 1 ? gb.max.x : gb.min.x, c & 2 ? gb.max.y : gb.min.y, c & 4 ? gb.max.z : gb.min.z).applyMatrix4(mWorld);
          box.expandByPoint(corner);
        }
      }
    });
    return box;
  }

  private fitDistance(az: number, polar: number, margin: number) {
    const tgt = this.controls.target;
    const dir = new THREE.Vector3(Math.sin(polar) * Math.sin(az), Math.cos(polar), Math.sin(polar) * Math.cos(az));
    const right = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
    const upv = new THREE.Vector3().crossVectors(dir, right);
    const tanV = Math.tan((this.camera.fov * Math.PI) / 360);
    const tanH = tanV * this.camera.aspect;
    const v = new THREE.Vector3();
    let need = 0;
    const test = (px: number, py: number, pz: number) => {
      v.set(px - tgt.x, py - tgt.y, pz - tgt.z);
      const along = v.dot(dir);
      need = Math.max(need, along + Math.abs(v.dot(right)) / tanH, along + Math.abs(v.dot(upv)) / tanV);
    };
    const { min: mn, max: mx } = this.fitBox;
    for (let c = 0; c < 8; c++) test(c & 1 ? mx.x : mn.x, c & 2 ? mx.y : mn.y, c & 4 ? mx.z : mn.z);
    return need * margin;
  }

  /**
   * 画面の大きさ。家は上下の UI の板の間（帯）の真ん中に収まるように引く。
   * 描くのは画面全体（帯の外も空と家が続いて見える）
   */
  resize(w: number, h: number, insetTop: number, insetBottom: number) {
    const { camera, renderer } = this;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    const top = Math.min(insetTop, h * 0.4);
    const band = Math.max(120, h - top - Math.min(insetBottom, h * 0.4));
    camera.aspect = w / band;
    camera.fov = camera.aspect >= 1.2 ? 38 : camera.aspect >= 0.9 ? 47 : 57;
    camera.setViewOffset(w, band, 0, -top, w, h);
    if (!this.framed) {
      const az = Math.atan2(this.camDir.x, this.camDir.z);
      const polar = Math.acos(Math.max(-1, Math.min(1, this.camDir.y)));
      // 縦長の画面では家の左右が少し切れてもよいので寄せる（小さくなりすぎないように）
      const margin = camera.aspect < 0.9 ? 0.9 : 1.04;
      camera.position.copy(this.controls.target).addScaledVector(this.camDir, this.fitDistance(az, polar, margin));
    }
    camera.updateProjectionMatrix();
  }

  /** 時間帯で空・光・明かりを変える（昼と夜は試作のまま、夕方は新しく足したもの） */
  setPhase(phase: HousePhase) {
    if (this.phase === phase) return;
    this.phase = phase;
    const night = phase === 'night';
    const evening = phase === 'evening';
    this.scene.background = this.skies[phase];
    if (night) {
      this.hemi.color.set(0x8fa3cc);
      this.hemi.groundColor.set(0x2c2620);
      this.hemi.intensity = 0.32;
      this.sun.color.set(0x8fa8d8);
      this.sun.intensity = 0.14;
      this.skyMat.color.set(0x182238);
      this.hillMat.color.set(0x27331f);
      this.lampLight.intensity = 1.5;
      this.shadeMat.emissiveIntensity = 0.95;
      this.garlandMat.color.set(0xffd27a);
      this.garlandLight.intensity = 0.85;
      this.figureTint.set(0xa9b0cc);
    } else if (evening) {
      this.hemi.color.set(0xffd2b4);
      this.hemi.groundColor.set(0x6a4a3a);
      this.hemi.intensity = 0.72;
      this.sun.color.set(0xffa66e);
      this.sun.intensity = 0.8;
      this.skyMat.color.set(0xf4a070);
      this.hillMat.color.set(0x5f7a45);
      this.cloudMat.color.set(0xffd0b8);
      this.sunDiscMat.color.set(0xff8a4a);
      this.lampLight.intensity = 0.7;
      this.shadeMat.emissiveIntensity = 0.5;
      this.garlandMat.color.set(0xf2c066);
      this.garlandLight.intensity = 0.35;
      this.figureTint.set(0xf6e0d4);
    } else {
      this.hemi.color.set(0xfff4e0);
      this.hemi.groundColor.set(0x8a6a4a);
      this.hemi.intensity = 0.95;
      this.sun.color.set(0xfff1d6);
      this.sun.intensity = 0.95;
      this.skyMat.color.set(0x3a74d6);
      this.hillMat.color.set(0x77a860);
      this.cloudMat.color.set(0xffffff);
      this.sunDiscMat.color.set(0xffd94d);
      this.lampLight.intensity = 0;
      this.shadeMat.emissiveIntensity = 0.12;
      this.garlandMat.color.set(0xcaa050);
      this.garlandLight.intensity = 0;
      this.figureTint.set(0xffffff);
    }
    this.dayOut.visible = !night;
    this.nightOut.visible = night;
    this.figures.forEach((f) => f.sprite.material.color.copy(this.figureTint));
    this.desks.forEach((d) => this.applyDesk(d));
  }

  /** 机の色（席の人の設定）と、明かり・モニター */
  setDesks(states: DeskState[]) {
    states.forEach((s, i) => {
      const d = this.desks[i];
      if (!d) return;
      const o = d.state;
      if (o.top === s.top && o.chair === s.chair && o.lamp === s.lamp && o.screen === s.screen) return;
      d.state = { ...s };
      this.applyDesk(d);
    });
  }

  private applyDesk(d: DeskParts) {
    const s = d.state;
    d.top.color.set(s.top ?? d.defaults.top);
    if (s.chair) {
      d.chair.color.set(s.chair);
      d.chairLeg.color.set(s.chair).multiplyScalar(0.78);
    } else {
      d.chair.color.set(d.defaults.chair);
      d.chairLeg.color.set(d.defaults.chairLeg);
    }
    d.screen.material = s.screen ? this.scrMat : this.scrOffMat;
    const night = this.phase === 'night';
    const evening = this.phase === 'evening';
    d.lamp.intensity = s.lamp ? (night ? 1.2 : evening ? 0.6 : 0.25) : 0;
    d.glow.intensity = s.screen ? (night ? 0.55 : 0.18) : 0;
  }

  /** 寝ている人の部屋のベッドの掛け布団をふくらませる */
  setSleepers(sleeping: boolean[]) {
    this.blankets.forEach((b, i) => (b.visible = !!sleeping[i]));
  }

  /** キャラの板を、今いる人に合わせて足したり消したりする。絵を描き直したら texture を更新する */
  syncFigures(list: Figure[], redrawn: boolean) {
    const alive = new Set(list.map((f) => f.key));
    for (const [key, f] of this.figures) {
      if (alive.has(key)) continue;
      this.scene.remove(f.sprite);
      f.sprite.material.dispose();
      f.texture.dispose();
      this.figures.delete(key);
    }
    for (const fig of list) {
      let f = this.figures.get(fig.key);
      if (!f) {
        const texture = new THREE.CanvasTexture(fig.canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.SpriteMaterial({ map: texture, alphaTest: 0.4, color: this.figureTint });
        const sprite = new THREE.Sprite(mat);
        this.scene.add(sprite);
        f = { sprite, texture, at: new THREE.Vector3() };
        this.figures.set(fig.key, f);
      } else if (redrawn) {
        f.texture.needsUpdate = true;
      }
      f.at.set(...fig.at);
      f.sprite.center.set(...fig.center);
      f.sprite.scale.set(fig.size[0], fig.size[1], 1);
    }
  }

  /** 1 コマ進める。カメラが動いている（描き直しが要る）なら true */
  tick(t: number): boolean {
    const moved = this.controls.update();
    const br = 1 + Math.sin(t * 1.5) * 0.045;
    this.catBody.scale.y = 0.44 * br;
    this.catBody.position.y = 0.15 + 0.22 * br;
    if (this.phase === 'night') {
      for (const d of this.desks) if (d.state.screen) d.glow.intensity = 0.5 + Math.sin(t * 2.3) * 0.07;
    }
    // 板は座面よりすこしカメラ寄りに立てる（ソファの座面や机に足が埋もれないように）
    const cam = this.camera.position;
    const dir = new THREE.Vector3();
    for (const f of this.figures.values()) {
      dir.copy(cam).sub(f.at).normalize();
      f.sprite.position.copy(f.at).addScaledVector(dir, 1.1);
    }
    return moved;
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  /** 家の中の点が、画面（CSS ピクセル）のどこに見えるか。カメラの後ろなら null */
  project(p: THREE.Vector3 | Vec3, w: number, h: number): [number, number] | null {
    const v = Array.isArray(p) ? new THREE.Vector3(...p) : p.clone();
    v.project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    return [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h];
  }

  dispose() {
    this.controls.dispose();
    this.scene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.geometry && m.geometry !== unitGeo) m.geometry.dispose();
      const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      mats.forEach((mat) => mat.dispose());
    });
    this.figures.forEach((f) => f.texture.dispose());
    this.owned.forEach((o) => o.dispose());
    this.scrOffMat.dispose();
    this.scrMat.dispose();
    this.renderer.dispose();
  }
}
