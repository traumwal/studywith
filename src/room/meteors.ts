import * as THREE from 'three';

/**
 * 流れ星（月の部屋の空）。ときどき 1 本、画面の上のほうの空を斜めに流れる。
 * たまに続けてもう 1 本。動きを減らす設定（prefers-reduced-motion）のときは出さない。
 * 流れている間だけ毎フレーム描いてなめらかに見せる（update が true を返す）。
 */

/** 1 本が流れきるまでの秒数 */
const LIFE = 1.1;
/** カメラからの距離（部屋より奥・星より手前） */
const DIST = 80;
/** 尾の太さ */
const WIDTH = 0.55;

/** 次の流れ星までの秒数。最初は開いてすぐ、あとは 5〜13 秒ごと。2 割はすぐ続けてもう 1 本 */
export function meteorGap(first: boolean, r1: number, r2: number): number {
  if (first) return 2 + r1 * 2;
  return r2 < 0.2 ? 0.35 + r1 * 0.5 : 5 + r1 * 8;
}

/** 流れ始めてからの割合 p（0〜1）での、頭と尾の位置（流れる道の上の割合）と明るさ */
export function meteorShape(p: number): { head: number; tail: number; alpha: number } {
  const head = 1 - (1 - p) * (1 - p); // 速く出て、ゆっくり消える
  const tail = Math.max(0, head - 0.38);
  const alpha = p < 0.12 ? p / 0.12 : p > 0.6 ? Math.max(0, (1 - p) / 0.4) : 1;
  return { head, tail, alpha };
}

function streakTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 32;
  const g = c.getContext('2d')!;
  // 尾（左）は透明、頭（右）ほど白く
  const along = g.createLinearGradient(0, 0, 256, 0);
  along.addColorStop(0, 'rgba(255,230,170,0)');
  along.addColorStop(0.7, 'rgba(255,240,205,0.55)');
  along.addColorStop(1, 'rgba(255,252,240,1)');
  g.fillStyle = along;
  g.fillRect(0, 0, 256, 32);
  // 上下はぼかす
  const across = g.createLinearGradient(0, 0, 0, 32);
  across.addColorStop(0, 'rgba(0,0,0,0)');
  across.addColorStop(0.5, 'rgba(0,0,0,1)');
  across.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = across;
  g.fillRect(0, 0, 256, 32);
  // 頭の光
  g.globalCompositeOperation = 'lighter';
  const glow = g.createRadialGradient(244, 16, 0, 244, 16, 14);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = glow;
  g.fillRect(224, 0, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class ShootingStars {
  private readonly mesh: THREE.Mesh;
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private start = -1;
  private next = -1;
  private seed = (Date.now() % 100000) + 1;
  private readonly still =
    typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  constructor(scene: THREE.Scene, owned: { dispose(): void }[]) {
    const tex = streakTexture();
    this.mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const geo = new THREE.PlaneGeometry(1, 1);
    owned.push(tex, this.mat, geo);
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = -1;
    scene.add(this.mesh);
  }

  private rnd(): number {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }

  /** 画面の上の (x, y)（-1〜1）にあたる、カメラから DIST 先の点 */
  private onSky(out: THREE.Vector3, x: number, y: number, camera: THREE.PerspectiveCamera) {
    out.set(x, y, 0.5).unproject(camera).sub(camera.position).normalize();
    out.multiplyScalar(DIST).add(camera.position);
  }

  /** 1 コマ進める。流れ星が見えている（またはいま消えた）なら true */
  update(t: number, camera: THREE.PerspectiveCamera): boolean {
    if (this.still) return false;
    if (this.next < 0) this.next = t + meteorGap(true, this.rnd(), this.rnd());
    if (this.start < 0) {
      if (t < this.next) return false;
      // 画面の上のほう（部屋の上の空）から、左下か右下へ
      const x = (this.rnd() * 2 - 1) * 0.6;
      const y = 0.5 + this.rnd() * 0.35;
      const side = x > 0 ? -1 : 1;
      const dx = side * (0.35 + this.rnd() * 0.25);
      const dy = -(0.18 + this.rnd() * 0.17);
      this.onSky(this.from, x, y, camera);
      this.onSky(this.to, x + dx, y + dy, camera);
      this.start = t;
    }
    const p = (t - this.start) / LIFE;
    if (p >= 1) {
      this.mesh.visible = false;
      this.start = -1;
      this.next = t + meteorGap(false, this.rnd(), this.rnd());
      return true;
    }
    const s = meteorShape(p);
    const head = this.from.clone().lerp(this.to, s.head);
    const tail = this.from.clone().lerp(this.to, s.tail);
    const along = head.clone().sub(tail);
    const len = Math.max(along.length(), 0.01);
    const mid = head.add(tail).multiplyScalar(0.5);
    // 板の横を流れる向きに、面をカメラに向ける
    const xAxis = along.divideScalar(len);
    const toCam = camera.position.clone().sub(mid).normalize();
    const yAxis = new THREE.Vector3().crossVectors(toCam, xAxis).normalize();
    const zAxis = new THREE.Vector3().crossVectors(xAxis, yAxis);
    this.mesh.matrix.makeBasis(xAxis.multiplyScalar(len), yAxis.multiplyScalar(WIDTH), zAxis).setPosition(mid);
    this.mesh.matrixWorldNeedsUpdate = true;
    this.mat.opacity = s.alpha;
    this.mesh.visible = true;
    return true;
  }
}
