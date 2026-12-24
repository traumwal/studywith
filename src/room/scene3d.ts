import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/**
 * 3D の部屋（シェアハウス・月の部屋）に共通の部分：描く道具・カメラ・キャラの板・画面の上の位置。
 * 部屋ごとの違い（形・明かり・座る場所）は、これを継いだクラスと Layout に書く。
 */

export type ScenePhase = 'day' | 'evening' | 'night';
export type Vec3 = [number, number, number];

/** 机の見た目。色が null なら部屋の元の色のまま（その席に誰もいないとき） */
export interface DeskState {
  top: string | null;
  chair: string | null;
  /** 勉強中：机の明かりが灯る */
  lamp: boolean;
  /** 作業中：画面が点く */
  screen: boolean;
}

/** 部屋の中のキャラ（絵を描いた canvas を板にして立てる） */
export interface Figure {
  key: string;
  canvas: HTMLCanvasElement;
  /** 板の基準点（座面の中心、寝ているときは枕）の位置 */
  at: Vec3;
  /** canvas の中の基準点の位置（0..1、左下が 0） */
  center: [number, number];
  /** 板の大きさ（部屋の単位） */
  size: [number, number];
}

/** 歩き回っている人の位置（部屋の座標）と向き（x, z）・歩くコマ */
export type Wander3DState = { mode: 'sit' } | { mode: 'walk' | 'stand'; at: Vec3; dir: [number, number]; frame: number | null };

/** 部屋の中の、だれがどこに座るか（席の順番で決まる場所と、人数で並び方が変わる場所） */
export interface Layout {
  /** 机の椅子の座面（席の順番） */
  desks: Vec3[];
  /** 寝るときの枕（席の順番） */
  pillows: Vec3[];
  /** 寝る姿を左右反転するか（席の順番。無ければしない） */
  sleepFlip?: boolean[];
  /** ソファ（人数で並び方が変わる）。flip は絵を左右反転するか */
  sofa(count: number): { at: Vec3; flip: boolean }[];
  /** 休憩・ごはんの席 */
  dining(count: number): { at: Vec3; flip: boolean }[];
  /** お風呂の扉（お風呂中は扉の前に湯気と吹き出しだけを出す） */
  bathDoor: Vec3;
  /** ごろごろ中の歩き回り（歩く絵のあるキャラだけ）。seat はその人のソファの席 */
  wander(uid: string, now: number, seat: Vec3): Wander3DState;
}

/** 暖簾（のれん）に「ゆ」 */
export function norenTexture() {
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

interface FigureSprite {
  sprite: THREE.Sprite;
  texture: THREE.CanvasTexture;
  at: THREE.Vector3;
}

export interface SceneOptions {
  /** 背景を透かす（後ろに 2D の空を敷くとき） */
  transparent: boolean;
  /** カメラが回る中心と、最初のカメラの位置 */
  target: THREE.Vector3;
  cameraAt: THREE.Vector3;
  /** 回せる範囲（ラジアン） */
  azimuth: [number, number];
  polar: [number, number];
  distance: [number, number];
}

export abstract class Scene3D {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 400);
  readonly controls: OrbitControls;
  /** お風呂の扉の上（吹き出しと湯気の位置） */
  abstract readonly bathAnchor: THREE.Vector3;

  protected camDir: THREE.Vector3;
  /** ユーザーがカメラを動かしたら、画面の大きさが変わっても引き直さない */
  protected framed = false;
  /** カメラを引く距離を決めるための箱 */
  protected fitBox = new THREE.Box3(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
  protected figures = new Map<string, FigureSprite>();
  protected figureTint = new THREE.Color(0xffffff);
  protected owned: { dispose(): void }[] = [];
  /** 描き直しが要る（読み込みが終わった、など） */
  protected dirty = true;
  /** 板を座面からカメラ寄りに出す量（家具に足が埋もれないように） */
  protected figureLift = 1.1;

  constructor(canvas: HTMLCanvasElement, o: SceneOptions) {
    // WebGL が使えないときはここで例外になる（呼ぶ側で 2D の家に切り替える）
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: o.transparent });
    if (o.transparent) this.renderer.setClearColor(0x000000, 0);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const { camera } = this;
    camera.position.copy(o.cameraAt);
    const controls = new OrbitControls(camera, canvas);
    controls.target.copy(o.target);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    [controls.minDistance, controls.maxDistance] = o.distance;
    [controls.minPolarAngle, controls.maxPolarAngle] = o.polar;
    [controls.minAzimuthAngle, controls.maxAzimuthAngle] = o.azimuth;
    controls.addEventListener('start', () => (this.framed = true));
    controls.update();
    this.controls = controls;
    this.camDir = camera.position.clone().sub(controls.target).normalize();
  }

  abstract setPhase(phase: ScenePhase): void;
  abstract setDesks(states: DeskState[]): void;
  /** ゲーム中（テレビのある部屋はテレビが点く） */
  abstract setTv(on: boolean): void;
  /** 寝ている人の掛け布団を見せる（席の順番） */
  abstract setSleepers(sleeping: boolean[]): void;
  /** 部屋ごとの動き（猫の息・画面のちらつき など） */
  protected animate(_t: number): void {}

  /** 実際の形から測った箱（InstancedMesh も 1 つずつ数える） */
  protected measure(root: THREE.Object3D) {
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
   * 画面の大きさ。部屋は上下の UI の板の間（帯）の真ん中に収まるように引く。
   * 描くのは画面全体（帯の外も部屋が続いて見える）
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
      // 縦長の画面では部屋の左右が少し切れてもよいので寄せる（小さくなりすぎないように）
      const margin = camera.aspect < 0.9 ? 0.9 : 1.04;
      camera.position.copy(this.controls.target).addScaledVector(this.camDir, this.fitDistance(az, polar, margin));
    }
    camera.updateProjectionMatrix();
    this.dirty = true;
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

  /** キャラの色味（夜は少し暗く） */
  protected setFigureTint(hex: number) {
    this.figureTint.set(hex);
    this.figures.forEach((f) => f.sprite.material.color.copy(this.figureTint));
  }

  /** 1 コマ進める。カメラが動いている・描き直しが要るなら true */
  tick(t: number): boolean {
    const moved = this.controls.update();
    this.animate(t);
    // 板は座面よりすこしカメラ寄りに立てる（ソファの座面や机に足が埋もれないように）
    const cam = this.camera.position;
    const dir = new THREE.Vector3();
    for (const f of this.figures.values()) {
      dir.copy(cam).sub(f.at).normalize();
      f.sprite.position.copy(f.at).addScaledVector(dir, this.figureLift);
    }
    const dirty = this.dirty;
    this.dirty = false;
    return moved || dirty;
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  /** 部屋の中の点が、画面（CSS ピクセル）のどこに見えるか。カメラの後ろなら null */
  project(p: THREE.Vector3 | Vec3, w: number, h: number): [number, number] | null {
    const v = Array.isArray(p) ? new THREE.Vector3(...p) : p.clone();
    v.project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    return [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h];
  }

  /** 部屋どうしで使い回すジオメトリ（箱など）。dispose で捨てない */
  protected keepGeometry: THREE.BufferGeometry | null = null;

  private disposeScene() {
    const keep = this.keepGeometry;
    this.scene.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (m.geometry && m.geometry !== keep) m.geometry.dispose();
      const mats = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
      mats.forEach((mat) => mat.dispose());
    });
  }

  dispose() {
    this.controls.dispose();
    this.disposeScene();
    this.figures.forEach((f) => f.texture.dispose());
    this.owned.forEach((o) => o.dispose());
    this.renderer.dispose();
  }
}
