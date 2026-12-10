/**
 * シェアハウスのテーマ「森の樹上ハウス」（仕様 10 章）。docs/mockups/shared-house-smooth.html を移したもの。
 *
 * - 世界の座標 (x, y, z)：x は右下、y は左下、z は上。P(x, y, z) = [OX + (x − y), OY + (x + y) / 2 − z]
 * - 家・家具はすべて「斜めから見た箱」（box）の組み合わせ。画像素材は使わない
 * - 描き順は奥から手前へ手で並べている。アバターが家具で正しく隠れるよう、家は 3 つに分けて描く
 *     back  … 浮島・壁・キッチン・寝室・階段・勉強部屋の机と椅子の座面まで
 *     （ここに机とベッドのアバター）
 *     mid   … 椅子の背もたれ・ロフトの手すり・ダイニングの奥の椅子・リビングのラグ・ソファの座面まで
 *     （ここにソファと食卓のアバター）
 *     front … ソファのひじかけ・ローテーブル・ダイニング・バルコニー・木の葉
 *   呼び出し側は 3 つをそれぞれ 1 枚の画像にまとめておき、毎フレームは写すだけにする
 * - 動く部分（電球の点滅・鍋の湯気）は drawAnimated で毎フレーム上から描く
 */

export type HousePhase = 'day' | 'evening' | 'night';
export type HouseLayer = 'back' | 'mid' | 'front';

type Ctx = CanvasRenderingContext2D;
type Vec = [number, number, number];

/** 夜に光らせる位置（世界の座標を画面に写した位置。拡大前の単位） */
export interface Light {
  x: number;
  y: number;
  r: number;
  rgb: string;
  a: number;
}

interface Bulb {
  x: number;
  y: number;
  /** 点滅の位相 */
  n: number;
}

/** 机ごとの見た目（机と椅子の色はその席の人の設定、ライトと画面は勉強中だけ灯る） */
export interface DeskLook {
  top: string;
  legs: string;
  chair: string;
  arm: string;
  /** 勉強中（机のライトとパソコンの画面が灯る） */
  lit: boolean;
  /** 作業中（パソコンの画面だけ灯る） */
  screen?: boolean;
}

export interface HouseLook {
  phase: HousePhase;
  desks: [DeskLook, DeskLook];
  /** 誰かがお風呂に入っている（お風呂の扉の窓が灯る） */
  bath?: boolean;
  /** 誰かがゲーム中（ソファの前のテレビが点く） */
  tv?: boolean;
}

/** 何も設定が無い席の机（モックアップの色） */
export const DEFAULT_DESKS: [DeskLook, DeskLook] = [
  { top: '#e2cca2', legs: '#8a5a36', chair: '#c9503a', arm: '#2f5a3e', lit: false },
  { top: '#a8744a', legs: '#6a4428', chair: '#3e6a4a', arm: '#2f5a3e', lit: false },
];

// ───── 居場所（アバターを置く位置） ─────

/** 勉強部屋（ロフト）の机に座る位置。机は 2 つ */
export const DESK_SEATS: Vec[] = [
  [15.5, 23, 47],
  [40.5, 23, 47],
];

/** ソファに座る位置。1 人なら真ん中、2 人なら並ぶ */
export function sofaSeats(count: number): Vec[] {
  if (count <= 1) return [[31, 62, 8]];
  return [
    [25, 62, 8],
    [44, 62, 8],
  ];
}

/** 食卓（ダイニング）の奥の椅子に座る位置。食卓の方（手前）を向く。1 人なら左の椅子 */
export function diningSeats(count: number): Vec[] {
  if (count <= 1) return [[103, 43, 8]];
  return [
    [103, 43, 8],
    [127, 43, 8],
  ];
}

/** ベッド（寝室のロフト）で寝る位置。枕の真ん中・敷布団の高さ。枕は 2 つ */
export function bedSpots(count: number): Vec[] {
  if (count <= 1) return [[116, 5.5, 55]];
  return [
    [115, 5.5, 55],
    [127, 5.5, 55],
  ];
}

/** 吹き出しと名前の看板の位置（座る位置からのずれ） */
export const LABEL_OFFSET = {
  desk: { bubble: [0.5, -5, 33] as Vec, name: [10.5, 5, -7] as Vec },
  sofa: { bubble: [-4, 4, 42] as Vec, name: [8, 10, -8] as Vec },
  bed: { bubble: [0, 0, 14] as Vec, name: [4, 14, -4] as Vec },
  dining: { bubble: [-4, 4, 42] as Vec, name: [2, 20, 6] as Vec },
  bath: { bubble: [0, 0, 27] as Vec, name: [4, 0, -5] as Vec },
  /** 歩いている人（足もとから） */
  walk: { bubble: [0, 0, 37] as Vec, name: [5, 5, -3] as Vec },
};

/** 家が画面に収まるように置くための、家の外形（拡大前の単位・P の原点からのずれ） */
export const HOUSE_BOUNDS = { left: -126, right: 150, top: -112, bottom: 84 };

// ───── 色 ─────

const W = {
  wall: '#b98858',
  wallLine: '#a5764c',
  beam: '#6a4428',
  beamHi: '#8a5a36',
  floor: '#c8935e',
  floor2: '#bd8955',
  floor3: '#d29e69',
  deck: '#b17a48',
  rail: '#7a5434',
  stone: '#7d7066',
  stone2: '#6a5e56',
};

function toRgb(c: string): number[] {
  if (c.startsWith('rgb')) return c.match(/[\d.]+/g)!.map(Number);
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function shade(c: string, a: number) {
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v + a * 255)));
  const [r, g, b] = toRgb(c);
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}

/** 毎回同じ並びになる乱数（植物の葉・本の並びなど） */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface BoxOpt {
  top?: string;
  left?: string;
  right?: string;
  noLeft?: boolean;
  noRight?: boolean;
  noTop?: boolean;
}

/** 斜めから見た箱を描く道具。ctx には呼び出し側で拡大（setTransform）をかけておく */
export class Iso {
  lights: Light[] = [];
  bulbs: Bulb[] = [];

  constructor(
    public g: Ctx,
    public ox: number,
    public oy: number,
    public night: boolean,
  ) {}

  P(x: number, y: number, z: number): [number, number] {
    return [this.ox + (x - y), this.oy + (x + y) / 2 - z];
  }

  poly(pts: [number, number][], c: string) {
    const g = this.g;
    g.fillStyle = c;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fill();
  }

  box(x: number, y: number, z: number, w: number, d: number, h: number, c: string, opt: BoxOpt = {}) {
    const P = this.P.bind(this);
    const top = opt.top ?? c;
    const left = opt.left ?? shade(c, -0.1);
    const right = opt.right ?? shade(c, -0.2);
    const zt = z + h;
    if (!opt.noLeft) this.poly([P(x, y + d, z), P(x + w, y + d, z), P(x + w, y + d, zt), P(x, y + d, zt)], left);
    if (!opt.noRight) this.poly([P(x + w, y, z), P(x + w, y + d, z), P(x + w, y + d, zt), P(x + w, y, zt)], right);
    if (!opt.noTop) this.poly([P(x, y, zt), P(x + w, y, zt), P(x + w, y + d, zt), P(x, y + d, zt)], top);
  }

  flatXY(x: number, y: number, z: number, w: number, d: number, c: string) {
    const P = this.P.bind(this);
    this.poly([P(x, y, z), P(x + w, y, z), P(x + w, y + d, z), P(x, y + d, z)], c);
  }

  flatXZ(x: number, y: number, z: number, w: number, h: number, c: string) {
    const P = this.P.bind(this);
    this.poly([P(x, y, z), P(x + w, y, z), P(x + w, y, z + h), P(x, y, z + h)], c);
  }

  flatYZ(x: number, y: number, z: number, d: number, h: number, c: string) {
    const P = this.P.bind(this);
    this.poly([P(x, y, z), P(x, y + d, z), P(x, y + d, z + h), P(x, y, z + h)], c);
  }

  dot(x: number, y: number, z: number, c: string, s = 1) {
    const [sx, sy] = this.P(x, y, z);
    this.g.fillStyle = c;
    this.g.fillRect(Math.round(sx), Math.round(sy), s, s);
  }

  /** 床に落ちる影 */
  shadow(x: number, y: number, z: number, w: number, d: number) {
    this.flatXY(x + 1, y + 1, z + 0.05, w + 1.5, d + 1.5, 'rgba(60,30,10,0.22)');
  }

  /** 夜に光らせる位置を覚えておく */
  light(x: number, y: number, z: number, r: number, rgb: string, a: number) {
    if (!this.night) return;
    const [sx, sy] = this.P(x, y, z);
    this.lights.push({ x: sx, y: sy, r, rgb, a });
  }

  /** 2 点の間に垂れ下がる電球の飾り。電球はすべて点けて描き、点滅（消える方）は drawAnimated で上から描く */
  garland(a: Vec, b: Vec, n: number, sag: number, seed: number) {
    for (let i = 0; i <= n * 4; i++) {
      const t = i / (n * 4);
      const x = a[0] + (b[0] - a[0]) * t;
      const y = a[1] + (b[1] - a[1]) * t;
      const z = a[2] + (b[2] - a[2]) * t - Math.sin(t * Math.PI) * sag;
      this.dot(x, y, z, '#4a3424');
      if (i % 4 === 2) {
        this.dot(x, y, z - 1, i % 8 === 2 ? '#ffd86a' : '#ff9a5a');
        const [sx, sy] = this.P(x, y, z - 1);
        this.bulbs.push({ x: Math.round(sx), y: Math.round(sy), n: i + seed });
        this.light(x, y, z - 1, 7, '255,200,110', 0.35);
      }
    }
  }

  /** 植木鉢（大きさ・葉の形を変えられる） */
  plant(x: number, y: number, z: number, s: number, seed: number, pot = '#c2703e', kind: 'bush' | 'tall' = 'bush') {
    this.shadow(x - s * 0.6, y - s * 0.6, z, s * 1.2, s * 1.2);
    this.box(x - s * 0.5, y - s * 0.5, z, s, s, s * 0.9, pot, { top: shade(pot, -0.25) });
    const r = rng(seed);
    const greens = ['#2f6a34', '#3e8a3e', '#5aa84a', '#7cc45a'];
    const n = Math.round(s * 5);
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2;
      const rad = r() * s * (kind === 'tall' ? 0.5 : 0.9);
      const h = z + s * 0.9 + r() * s * (kind === 'tall' ? 2.4 : 1.2);
      this.box(x + Math.cos(a) * rad - 1, y + Math.sin(a) * rad - 1, h, 2.2, 2.2, 1.6, greens[Math.floor(r() * 4)], { top: greens[3] });
    }
  }

  /** つる（上から垂れ下がる） */
  vine(x: number, y: number, z: number, len: number, seed: number) {
    for (let k = 0; k < len; k++) {
      const sw = Math.sin(k * 0.4 + seed) * 1.2;
      this.dot(x + sw, y, z - k, k % 3 ? '#3e8a3e' : '#5aa84a');
      if (k % 5 === 3) this.dot(x + sw + 1, y, z - k, '#7cc45a');
    }
  }
}

// ───── 家 ─────

let canopy: Vec[] | null = null;

export function drawHouseLayer(iso: Iso, layer: HouseLayer, look: HouseLook) {
  if (layer === 'back') drawBack(iso, look);
  else if (layer === 'mid') drawMid(iso, look);
  else drawFront(iso, look);
}

function drawBack(iso: Iso, look: HouseLook) {
  const NIGHT = iso.night;
  const { box, flatXY, flatXZ, flatYZ, dot, shadow, light, garland, plant, vine } = bindAll(iso);

  // 浮島（石）と根・つる
  const r = rng(5);
  for (let i = 0; i < 7; i++) {
    const k = i * 7;
    box(6 + k, 6 + k, -12 - k * 1.05, 128 - k * 2, 114 - k * 2, 12, i % 2 ? W.stone : W.stone2, { top: '#6aa84f' });
    for (let j = 0; j < 10; j++) {
      const x = 6 + k + r() * (128 - k * 2 - 6);
      const zz = -11 - k * 1.05 + r() * 8;
      flatXZ(x, 120 - k, zz, 4 + r() * 4, 2, shade(W.stone, 0.06));
    }
  }
  (
    [
      [30, 118, -10, 40],
      [70, 112, -30, 34],
      [118, 70, -14, 46],
      [100, 116, -20, 30],
      [50, 100, -50, 26],
    ] as const
  ).forEach(([x, y, z, len], i) => vine(x, y, z, len, i));
  // 大きな木の幹（家の奥の角から生えている）
  box(-22, -22, -60, 18, 18, 160, '#6a4a32', { top: '#5a3e2a' });
  for (let z = -50; z < 100; z += 9) flatXZ(-20 + (Math.abs(z) % 3) * 4, -4, z, 3, 5, '#55392a');
  box(-6, -14, 86, 44, 6, 6, '#6a4a32');
  box(-14, -6, 92, 6, 40, 6, '#6a4a32');
  // 床・バルコニー
  box(0, 0, -6, 140, 104, 6, W.floor, { top: W.floor });
  for (let x = 0; x < 140; x += 7) flatXY(x, 0, 0.02, 7, 104, [W.floor, W.floor2, W.floor3][(x / 7) % 3]);
  for (let x = 0; x < 140; x += 7) flatXY(x, 0, 0.03, 0.5, 104, shade(W.floor, -0.12));
  box(10, 104, -6, 112, 22, 6, W.deck);
  for (let y = 104; y < 126; y += 5) flatXY(10, y, 0.02, 112, 0.6, shade(W.deck, -0.12));
  // 奥の壁（板張り）と柱
  box(0, -4, 0, 140, 4, 54, W.wall, { noRight: true });
  box(-4, -4, 0, 4, 108, 54, W.wall, { noLeft: true });
  for (let z = 4; z < 54; z += 5) {
    flatXZ(0, 0, z, 140, 0.5, W.wallLine);
    flatYZ(0, 0, z, 104, 0.5, W.wallLine);
  }
  flatXY(0, 0, 0.05, 140, 6, 'rgba(60,30,10,0.18)');
  flatXY(0, 0, 0.05, 6, 104, 'rgba(60,30,10,0.18)');
  box(-4, -4, 54, 144, 4, 3, W.beam, { noRight: true });
  box(-4, -4, 54, 4, 108, 3, W.beam, { noLeft: true });
  // 窓とカーテン
  const sky = NIGHT ? '#22305a' : '#9fd0f8';
  flatXZ(70, 0, 20, 24, 22, W.beam);
  flatXZ(71, 0, 21, 22, 20, sky);
  flatXZ(81.5, 0, 21, 1, 20, W.beam);
  flatXZ(71, 0, 31, 22, 1, W.beam);
  flatXZ(66, 0.2, 18, 5, 26, '#c9503a');
  flatXZ(93, 0.2, 18, 5, 26, '#c9503a');
  flatYZ(0, 56, 14, 30, 24, W.beam);
  flatYZ(0, 57, 15, 28, 22, sky);
  flatYZ(0, 70.5, 15, 1, 22, W.beam);
  flatYZ(0.2, 52, 12, 5, 28, '#3a7ab0');
  flatYZ(0.2, 85, 12, 5, 28, '#3a7ab0');
  light(82, 0, 31, 14, '120,140,220', 0.15);
  // 壁の絵
  flatYZ(0, 92, 24, 9, 7, '#6a4428');
  flatYZ(0.1, 93, 25, 7, 5, '#7cc4e8');
  flatYZ(0.2, 94, 25, 5, 2, '#5aa84a');

  // ── キッチン（奥の壁ぞい・寝室のロフトの下） ──
  shadow(100, 0, 0, 38, 12);
  box(100, 0, 0, 38, 12, 14, '#e8dcc4', { top: '#c9a978' });
  for (let x = 106; x < 138; x += 8) flatXZ(x, 12, 1, 0.5, 12, shade('#e8dcc4', -0.15));
  box(124, 2, 14, 10, 7, 1, '#3a3a44');
  box(126, 3, 15, 6, 5, 5, '#5a5a66', { top: '#3a3a44' });
  light(129, 5, 16, 12, '255,140,60', 0.25);
  box(104, 2, 14, 10, 6, 2, '#ffffff');
  dot(106, 4, 16.5, '#f0643a', 2);
  dot(109, 4, 16.5, '#e0a82a', 2);
  dot(111, 5, 16.5, '#4f8f48', 2);
  flatXZ(104, 0, 26, 30, 1, W.beam);
  [0, 5, 10, 15, 20, 25].forEach((o, i) =>
    box(105 + o, 0, 27, 3.5, 2, 4 + (i % 3), ['#f0643a', '#ffffff', '#2f6fd6', '#e0a82a', '#5aa84a', '#c9a978'][i]),
  );
  [108, 116, 124].forEach((x, i) => {
    dot(x, 0.5, 38, '#3a3a44');
    flatXZ(x - 2, 0.5, 33 - i, 4, 4, '#5a5a66');
  }); // 吊るした鍋
  box(136, 14, 0, 4, 12, 30, '#eef0f2'); // 冷蔵庫

  // ── 寝室のロフト（ベッド） ──
  box(96, 0, 46, 44, 34, 4, W.floor, { top: W.floor3 });
  box(96, 33, 30, 2, 2, 16, W.beam);
  box(138, 33, 30, 2, 2, 16, W.beam);
  flatXY(104, 6, 50.05, 30, 22, '#3a8a8a');
  flatXY(106, 8, 50.1, 26, 18, '#5ab0a8');
  shadow(110, 2, 50, 28, 18);
  box(110, 2, 50, 28, 18, 5, '#f4efe4', { top: '#ffffff' });
  for (let x = 112; x < 138; x += 6) flatXY(x, 8, 55.05, 3, 12, '#e8834a');
  flatXY(110, 8, 55.1, 28, 1, '#c9503a');
  box(112, 3, 55, 8, 5, 3, '#fff6dc');
  box(122, 3, 55, 8, 5, 3, '#f2a0b4');
  box(98, 4, 50, 5, 5, 8, '#8a5a36');
  box(99, 5, 58, 3, 3, 4, '#ffe7a0');
  light(100.5, 6.5, 60, 16, '255,210,130', 0.4);
  garland([96, 0, 72], [140, 0, 72], 10, 4, 1);
  // 手すりは寝ているアバターより手前なので drawMid で描く

  // ── 階段 ──
  for (let i = 0; i < 10; i++) box(60 + i * 4, 4, 0, 4, 14, 40 - i * 4, W.floor2, { top: W.floor3 });
  box(60, 18, 40, 40, 1, 1, W.rail);
  for (let i = 0; i <= 10; i += 2) box(60 + i * 4, 18, 40 - i * 4, 1, 1, 9, W.rail);

  // ── 勉強部屋のロフト ──
  box(0, 0, 0, 60, 44, 40, W.wall, { top: W.floor });
  for (let x = 0; x < 60; x += 7) flatXY(x, 0, 40.02, 7, 44, [W.floor, W.floor2, W.floor3][(x / 7) % 3]);
  for (let z = 4; z < 40; z += 5) {
    flatXZ(0, 44, z, 60, 0.5, W.wallLine);
    flatYZ(60, 0, z, 44, 0.5, W.wallLine);
  }
  box(58, 0, 0, 2, 2, 40, W.beam);
  box(58, 42, 0, 2, 2, 40, W.beam);
  box(0, 42, 0, 2, 2, 40, W.beam);
  drawBathDoor(iso, look.bath ?? false);
  // ロフトの下の本棚
  box(4, 44, 0, 34, 2, 30, W.beam);
  for (let k = 0; k < 3; k++) {
    const rr = rng(10 + k);
    let x = 6;
    while (x < 36) {
      const w = 1.5 + rr() * 1.5;
      flatXZ(x, 46.2, 3 + k * 9, w, 6 + rr() * 2, ['#c0392b', '#2d6a8f', '#e1b04a', '#3e8e5a', '#8a4fa0', '#d9734a'][Math.floor(rr() * 6)]);
      x += w + 0.4;
    }
    flatXZ(4, 46.2, 2 + k * 9, 34, 0.8, W.beamHi);
  }
  plant(46, 50, 0, 6, 11, '#c2703e', 'tall');
  // コルクボード
  flatXZ(10, 0, 58, 22, 12, '#b48a58');
  (
    [
      [12, 60, '#ffd86a'],
      [17, 64, '#f2a0b4'],
      [23, 61, '#9fd8ff'],
      [27, 65, '#ffffff'],
      [14, 66, '#a8e08a'],
    ] as const
  ).forEach(([x, z, c]) => flatXZ(x, 0.1, z, 4, 3, c));

  // 机 2 つ（色はその席の人の設定。勉強中ならライトと画面が灯る）
  const desk = (x: number, d: DeskLook) => {
    shadow(x, 4, 40, 20, 11);
    box(x, 4, 40, 1.5, 1.5, 11, d.legs);
    box(x + 18.5, 4, 40, 1.5, 1.5, 11, d.legs);
    box(x, 13.5, 40, 1.5, 1.5, 11, d.legs);
    box(x + 18.5, 13.5, 40, 1.5, 1.5, 11, d.legs);
    box(x, 4, 51, 20, 11, 1.5, d.top);
    const screen = d.lit || d.screen ? (NIGHT ? '#bfe8ff' : '#7fc4f0') : '#2a3a5a';
    box(x + 6, 5, 52.5, 8, 6, 0.6, '#c8ccd4');
    flatXZ(x + 6, 5, 53, 8, 6, '#3a3a44');
    flatXZ(x + 6.6, 5.1, 53.6, 6.8, 4.8, screen);
    box(x + 15, 6, 52.5, 3, 4, 1.4, '#f4efe4');
    box(x + 15, 6, 53.9, 3, 4, 1, '#c0392b');
    box(x + 1.5, 5, 52.5, 3, 3, 3, '#d8d3c8');
    for (let i = 0; i < 6; i++) box(x + 1.5 + (i % 3), 5 + Math.floor(i / 3) * 1.5, 55.5 + (i % 2) * 2, 1.4, 1.4, 1.4, i % 2 ? '#5aa84a' : '#3e8a3e');
    // 机のライト（アームと笠）
    box(x + 16, 6, 52.5, 2, 2, 8, d.arm);
    box(x + 12, 6, 60, 6, 4, 2, d.chair);
    if (d.screen && !d.lit) light(x + 10, 5, 56, 16, '160,210,255', 0.35);
    if (d.lit) {
      light(x + 10, 5, 56, 16, '160,210,255', 0.35);
      light(x + 13, 10, 56, 30, '255,205,125', 0.42);
    }
  };
  desk(6, look.desks[0]);
  desk(32, look.desks[1]);
  // 椅子の座面（背もたれはアバターの後に描く）
  box(11, 20, 40, 9, 8, 7, look.desks[0].chair);
  box(36, 20, 40, 9, 8, 7, look.desks[1].chair);
}

function drawMid(iso: Iso, look: HouseLook) {
  const { box, flatXY, shadow, garland, vine, plant } = bindAll(iso);
  // 椅子の背もたれは低く（上半身が見えるように）。机のアバターより手前
  box(11, 27, 40, 9, 2, 4, look.desks[0].chair);
  box(36, 27, 40, 9, 2, 4, look.desks[1].chair);
  box(48, 24, 40, 6, 5, 7, '#3a7ab0', { top: '#4a8ac0' }); // リュック
  box(0, 43, 44, 60, 1, 1, W.rail);
  for (let x = 0; x <= 60; x += 5) box(x, 43, 40, 1, 1, 9, W.rail);
  garland([0, 0, 74], [0, 44, 74], 8, 3, 2);
  garland([0, 44, 50], [60, 44, 50], 10, 3, 3);
  vine(14, 44, 39, 18, 5);
  vine(40, 44, 39, 12, 6);
  // ダイニングの奥の椅子（食卓に座るアバターより奥）と、その奥の植木
  shadow(98, 40, 0, 30, 26);
  plant(92, 30, 0, 5, 32, '#c2703e', 'tall');
  (
    [
      [100, 40],
      [124, 40],
    ] as const
  ).forEach(([x, y]) => {
    box(x, y, 0, 6, 6, 8, '#a8744a', { top: '#c08a58' });
    box(x, y, 8, 6, 1.5, 8, '#8a5a36');
  });
  // 寝室のロフトの手すり（ベッドで寝ているアバターより手前）
  box(96, 32, 50, 44, 1, 8, W.rail);
  for (let x = 96; x <= 140; x += 5) box(x, 32, 50, 1, 1, 8, W.rail);
  vine(108, 33, 49, 14, 3);
  vine(130, 33, 49, 10, 4);

  // ── リビング ──
  flatXY(8, 54, 0.1, 54, 44, '#c9503a');
  flatXY(10, 56, 0.15, 50, 40, '#e8b04a');
  for (let i = 0; i < 5; i++) flatXY(12, 60 + i * 7, 0.2, 46, 2, ['#2a9d8f', '#c9503a', '#f2e8d0', '#2a9d8f', '#c9503a'][i]);
  shadow(4, 48, 0, 54, 20);
  box(8, 48, 0, 46, 8, 16, '#3a6ab0');
  box(8, 56, 0, 46, 12, 8, '#4a7ac0');
  flatXY(28, 56, 8.05, 22, 12, '#e8b04a'); // ブランケット
  flatXY(28, 64, 8.1, 22, 1, '#c9503a');
}

function drawFront(iso: Iso, look: HouseLook) {
  const NIGHT = iso.night;
  const { g } = iso;
  const { P, box, flatXY, flatXZ, dot, shadow, light, garland, plant, vine } = bindAll(iso);

  // ソファのひじかけとクッション（クッションは座る人から離して、右のはしにまとめる）
  box(4, 48, 0, 4, 20, 12, '#3a6ab0');
  box(54, 48, 0, 4, 20, 12, '#3a6ab0');
  box(48, 49, 8, 6, 4, 5, '#f2e8d0');
  box(48, 53, 8, 6, 4, 6, '#f0643a');
  // ローテーブル
  shadow(22, 76, 0, 20, 12);
  box(22, 76, 0, 20, 12, 7, '#8a5a36', { top: '#a8744a' });
  box(25, 79, 7, 3, 3, 3, '#ffffff');
  box(31, 80, 7, 6, 4, 1.5, '#2d6a8f');
  box(31, 80, 8.5, 6, 4, 1, '#e1b04a');
  // ビーズクッション
  const bean = (x: number, y: number, c: string) => {
    flatXY(x - 7, y - 4, 0.1, 15, 10, 'rgba(60,30,10,0.2)');
    for (let k = 0; k < 6; k++)
      box(x - 6 + k * 0.6, y - 4 + k * 0.6, k * 1.4, 12 - k * 1.2, 9 - k * 1.2, 1.5, shade(c, k * 0.025), {
        left: shade(c, -0.08),
        right: shade(c, -0.18),
      });
  };
  // テレビ（ソファの方を向いているので、こちらからは背中が見える）。ゲーム中は画面の光が床とソファに映る
  shadow(18, 93, 0, 26, 5);
  box(18, 93, 0, 26, 5, 5, '#6a4428', { top: '#8a5a36' });
  flatXZ(21, 98.05, 1, 9, 3, shade('#6a4428', -0.1));
  flatXZ(32, 98.05, 1, 9, 3, shade('#6a4428', -0.1));
  box(36, 94, 5, 5, 3, 1.5, '#e8ecf2', { top: '#ffffff' }); // ゲーム機
  box(29, 95.5, 5, 4, 2, 1, '#2a2a34');
  box(20, 95, 6, 22, 2, 13, '#2a2a34', { top: '#3a3a44' });
  box(26, 97, 9, 10, 1, 7, '#3a3a44');
  if (look.tv) {
    flatXY(16, 80, 0.12, 30, 13, 'rgba(150,200,255,0.18)');
    flatXZ(19.5, 95, 18.6, 23, 0.6, '#bfe8ff');
    light(31, 90, 12, 30, '150,200,255', 0.4);
  }
  bean(72, 86, '#e8834a');
  bean(60, 98, '#3aa6a0');
  bean(84, 74, '#d270a0');
  plant(6, 98, 0, 7, 21, '#8a5a36', 'tall');
  // 床置きのランプ
  box(62, 52, 0, 4, 4, 1, '#3a3a44');
  box(63.5, 53.5, 1, 1, 1, 28, '#3a3a44');
  box(60, 50, 29, 8, 8, 5, '#f2e0b0', { top: '#fff0c8' });
  light(64, 54, 30, 26, '255,210,140', 0.35);

  // ── ダイニング ──（奥の椅子は、座るアバターより奥なので drawMid で描く）
  (
    [
      [100, 66],
      [124, 66],
    ] as const
  ).forEach(([x, y]) => {
    box(x, y, 0, 6, 6, 8, '#a8744a', { top: '#c08a58' });
    box(x, y, 8, 6, 1.5, 8, '#8a5a36');
  });
  (
    [
      [104, 46],
      [122, 46],
      [104, 58],
      [122, 58],
    ] as const
  ).forEach(([x, y]) => box(x, y, 0, 2, 2, 12, '#6a4428'));
  box(102, 44, 12, 24, 18, 2, '#a8744a', { top: '#c08a58' });
  (
    [
      [106, 47],
      [118, 47],
      [106, 56],
      [118, 56],
    ] as const
  ).forEach(([x, y], i) => {
    box(x, y, 14, 5, 5, 0.6, '#ffffff');
    dot(x + 2, y + 2, 15, ['#f0643a', '#5aa84a', '#e0a82a', '#c9503a'][i], 2);
  });
  box(111, 51, 14, 6, 6, 2, '#e8dcc4');
  dot(113, 53, 16.5, '#f0643a', 2);
  dot(115, 54, 16.5, '#5aa84a', 2);
  // ペンダントライトは、奥の椅子に座る 2 人の顔にかからないよう、2 人の間の高いところに吊るす
  box(120, 48, 48, 0.6, 0.6, 6, '#3a3a44');
  box(117.5, 45.5, 44, 6, 6, 4, '#f0643a');
  light(120.5, 48.5, 43, 34, '255,200,120', 0.4);
  box(98, 70, 0, 30, 6, 6, '#8a5a36', { top: '#a8744a' }); // ベンチ
  plant(134, 92, 0, 6, 31, '#3a7ab0');

  // ── バルコニー ──
  // 望遠鏡
  const [tx, ty] = [24, 112];
  (
    [
      [-3, -2],
      [3, -2],
      [0, 3],
    ] as const
  ).forEach(([dx, dy]) => {
    const a = P(tx, ty, 14);
    const b2 = P(tx + dx, ty + dy, 0);
    g.strokeStyle = '#3a3a44';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(...a);
    g.lineTo(...b2);
    g.stroke();
  });
  box(tx - 1, ty - 1, 14, 12, 3, 3, '#e8ecf2', { top: '#ffffff' });
  box(tx + 10, ty - 1.5, 14.5, 2, 4, 4, '#3a3a44');
  box(40, 108, 0, 18, 6, 6, '#8a5a36', { top: '#a8744a' }); // ベンチ
  box(40, 108, 6, 18, 1.5, 6, '#6a4428');
  plant(66, 112, 0, 5, 41, '#c2703e');
  plant(110, 110, 0, 6, 42, '#d8d3c8', 'tall');
  plant(90, 114, 0, 4, 43, '#c2703e');
  // ランタンの柱
  box(118, 120, 0, 1.5, 1.5, 26, W.beam);
  box(116, 118, 26, 6, 1, 1, W.beam);
  box(116, 118, 18, 4, 4, 6, '#e0a82a', { top: '#3a3a44' });
  light(118, 120, 21, 22, '255,190,100', 0.45);
  // 手すり
  box(10, 125, 0, 112, 1.5, 10, W.rail, { top: shade(W.rail, 0.15) });
  for (let x = 10; x <= 122; x += 6) box(x, 125, 0, 1.5, 1.5, 10, W.rail);
  box(121, 104, 0, 1.5, 22, 10, W.rail, { top: shade(W.rail, 0.15) });
  vine(30, 126, 9, 16, 7);
  vine(70, 126, 9, 22, 8);
  vine(100, 126, 9, 12, 9);
  (
    [
      [48, 126, 9],
      [86, 126, 9],
    ] as const
  ).forEach(([x, y, z]) => {
    box(x - 2, y, z - 6, 4, 2, 3, '#c2703e');
    for (let k = 0; k < 8; k++) dot(x - 3 + k, y + 1, z - 3 - (k % 3), k % 2 ? '#f2a0b4' : '#5aa84a', 1);
  });
  garland([10, 125, 10], [121, 125, 10], 14, 2, 4);

  // ── 木の葉（屋根の代わりに上をおおう） ──
  if (!canopy) {
    const rr = rng(77);
    canopy = Array.from({ length: 520 }, (): Vec => {
      const a = rr() * Math.PI * 2;
      const rad = Math.sqrt(rr());
      return [Math.cos(a) * rad * 62 - 8, Math.sin(a) * rad * 40 - 12, 98 + rr() * 22 * (1 - rad * 0.6)];
    }).sort((a, b) => a[0] + a[1] - (b[0] + b[1]) || a[2] - b[2]);
  }
  const greens = NIGHT ? ['#1e3a2a', '#26482e', '#2e5634'] : ['#2f6a34', '#3e8a3e', '#5aa84a', '#7cc45a'];
  canopy.forEach(([x, y, z], i) => {
    const c = greens[i % greens.length];
    box(x, y, z, 4, 4, 3, c, { top: shade(c, 0.08) });
    if (i % 23 === 0) dot(x + 2, y + 2, z + 3.2, '#f2a0b4', 2);
  });
  vine(-4, 24, 96, 30, 10);
  vine(-4, 60, 90, 22, 11);
  vine(46, -4, 98, 28, 12);
}

// ───── お風呂 ─────

/** お風呂の扉の位置（勉強部屋のロフトの下・階段の横の壁。x = 60 の面） */
const BATH = { x: 60, y: 24, w: 12, h: 21 };

/** お風呂に入っている人の吹き出しと看板を出す位置（扉の前）。2 人なら少しずらす */
export function bathSpots(count: number): Vec[] {
  const at: Vec = [BATH.x + 1, BATH.y + BATH.w / 2, 0];
  if (count <= 1) return [at];
  return [
    [at[0], at[1] - 4, 0],
    [at[0], at[1] + 4, 0],
  ];
}

/** 扉：のれん（ゆ）と、すりガラスの小窓。入っている人がいれば窓が暖色に灯る */
function drawBathDoor(iso: Iso, inUse: boolean) {
  const { x, y, w, h } = BATH;
  const X = x + 0.05;
  iso.flatYZ(X, y - 1, 0, w + 2, h + 1, '#5a3a24');
  iso.flatYZ(X + 0.05, y, 0, w, h, '#b48a58');
  iso.flatYZ(X + 0.1, y + w / 2 - 0.2, 0, 0.4, h, '#8a6440');
  // すりガラスの小窓
  iso.flatYZ(X + 0.1, y + 2, 12, w - 4, 4, inUse ? '#ffe2a0' : '#d8e4ea');
  if (inUse) iso.light(X + 1, y + w / 2, 14, 16, '255,200,120', 0.45);
  // のれん（2 枚。白い湯気の線）
  for (const [o, c] of [[0.5, '#2f5a9a'], [w / 2 + 0.2, '#2f5a9a']] as const) {
    iso.flatYZ(X + 0.2, y + o, h - 9, w / 2 - 0.7, 8, c);
    iso.flatYZ(X + 0.25, y + o + 1.2, h - 5, w / 2 - 3, 0.7, '#ffffff');
  }
  iso.flatYZ(X + 0.2, y - 0.5, h - 1.2, w + 1, 0.8, '#3a3a44');
}

/** 入っている人がいるときだけ毎フレーム描く、扉の上から立つ湯気 */
export function drawBathSteam(iso: Iso, t: number) {
  const { x, y, w, h } = BATH;
  const g = iso.g;
  for (let i = 0; i < 4; i++) {
    const s = (t / 1800 + i / 4) % 1;
    const [sx, sy] = iso.P(x + 1.5 + s * 2, y + 2 + ((i * 3.3) % (w - 3)), h + 1 + s * 10);
    g.fillStyle = `rgba(255,255,255,${0.75 * (1 - s)})`;
    g.beginPath();
    g.arc(sx + Math.sin(t / 400 + i) * 0.8, sy, 1.2 + s * 1.6, 0, Math.PI * 2);
    g.fill();
  }
}

/** 毎フレーム描く動く部分：電球の点滅（消えている電球を上から描く）と鍋の湯気 */
export function drawAnimated(iso: Iso, bulbs: Bulb[], t: number) {
  const g = iso.g;
  g.fillStyle = '#8a6a3a';
  const step = Math.floor(t / 600);
  for (const b of bulbs) if ((step + b.n) % 5 === 0) g.fillRect(b.x, b.y, 1, 1);
  for (let i = 0; i < 3; i++) {
    const s = (t / 400 + i * 1.3) % 4;
    iso.dot(128 + Math.sin(t / 300 + i), 5, 21 + s * 2.5, 'rgba(255,255,255,0.6)');
  }
}

/** Iso のメソッドを、モックアップと同じく関数として呼べるようにする */
function bindAll(iso: Iso) {
  return {
    P: iso.P.bind(iso),
    box: iso.box.bind(iso),
    flatXY: iso.flatXY.bind(iso),
    flatXZ: iso.flatXZ.bind(iso),
    flatYZ: iso.flatYZ.bind(iso),
    dot: iso.dot.bind(iso),
    shadow: iso.shadow.bind(iso),
    light: iso.light.bind(iso),
    garland: iso.garland.bind(iso),
    plant: iso.plant.bind(iso),
    vine: iso.vine.bind(iso),
  };
}
