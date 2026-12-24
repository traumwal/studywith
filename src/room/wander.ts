/**
 * ごろごろ中に家の中を歩き回る（歩く絵のあるキャラだけ）。
 *
 * - 歩ける場所は、家具をよけた通り道の点（nodes）と、それをつなぐ線（edges）。間取りは 2D の家と 3D の家で別々に持つ
 * - 15 分を 1 回りとして、ソファに座る → どこかへ歩いて行って少し立ち止まる → ソファに戻る、をくり返す。
 *   1 回りの始めと終わりは必ずソファに座っているので、回りの変わり目で姿が飛ばない
 * - 動きは「人（uid）と時刻」だけで決まる。どの端末で見ても同じように歩き、状態を持たない
 */
import type { Facing } from './avatar';

type Vec = [number, number, number];
type P2 = [number, number];

const CYCLE_MS = 15 * 60 * 1000;

/** 通り道の間取り。座標は床の上の 2 つ（u, v）と高さ */
interface WalkMap<Id extends string> {
  /** 通り道の点（sofa はソファの前。座る人ごとに位置を変える） */
  nodes: Record<Id, P2>;
  edges: [Id, Id][];
  /** 行き先と、着いたら向く方向（u, v の向き） */
  destinations: { id: Id; face: P2 }[];
  /** 線 a–b の上の (u, v) の床の高さ */
  height: (u: number, v: number, a: Id, b: Id) => number;
  /** 歩く速さ（家の単位 / 秒） */
  speed: number;
  /** 1 歩（4 コマ）で進む距離 */
  stride: number;
}

type Leg<Id extends string> =
  | { kind: 'sit'; t0: number; t1: number }
  | { kind: 'walk'; t0: number; t1: number; ids: Id[]; pts: P2[]; len: number[] }
  | { kind: 'stand'; t0: number; t1: number; id: Id; at: P2; face: P2 };

/** どこで何をしているか。at は (u, v, 高さ)、dir は向き（u, v）、frame は歩くコマ（立ち止まっていれば null） */
export type WalkState = { mode: 'sit' } | { mode: 'walk' | 'stand'; at: Vec; dir: P2; frame: number | null };

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 間取りから、通り道を探す関数と「いつどこにいるか」を求める関数を作る */
function walker<Id extends string>(map: WalkMap<Id>) {
  const neighbors = (id: Id): Id[] => map.edges.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : []));

  /** 点から点への通り道（幅優先。通り道は木の形なので最短になる） */
  const route = (from: Id, to: Id): Id[] => {
    const prev = new Map<Id, Id | null>([[from, null]]);
    const queue: Id[] = [from];
    while (queue.length) {
      const n = queue.shift()!;
      if (n === to) break;
      for (const m of neighbors(n)) {
        if (!prev.has(m)) {
          prev.set(m, n);
          queue.push(m);
        }
      }
    }
    const path: Id[] = [];
    for (let n: Id | null | undefined = to; n; n = prev.get(n)) path.unshift(n);
    return path;
  };

  const polyline = (ids: Id[], sofa: P2) => {
    const pts = ids.map((id): P2 => (id === 'sofa' ? sofa : map.nodes[id]));
    const len = [0];
    for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { ids, pts, len };
  };

  /** 1 回り（CYCLE_MS）の予定。始めと終わりはソファに座っている */
  const plan = (seed: number, sofa: P2): Leg<Id>[] => {
    const r = rng(seed);
    const legs: Leg<Id>[] = [];
    let t = 0;
    const end = CYCLE_MS;
    const walkMs = (l: number[]) => (l[l.length - 1] / map.speed) * 1000;
    for (;;) {
      const sit = (40 + r() * 80) * 1000;
      const dest = map.destinations[Math.floor(r() * map.destinations.length)];
      const linger = (15 + r() * 30) * 1000;
      const there = polyline(route('sofa' as Id, dest.id), sofa);
      const back = polyline(route(dest.id, 'sofa' as Id), sofa);
      const trip = sit + walkMs(there.len) + linger + walkMs(back.len);
      if (t + trip > end - 20000) break;
      legs.push({ kind: 'sit', t0: t, t1: (t += sit) });
      legs.push({ kind: 'walk', t0: t, t1: (t += walkMs(there.len)), ...there });
      legs.push({ kind: 'stand', t0: t, t1: (t += linger), id: dest.id, at: there.pts[there.pts.length - 1], face: dest.face });
      legs.push({ kind: 'walk', t0: t, t1: (t += walkMs(back.len)), ...back });
    }
    legs.push({ kind: 'sit', t0: t, t1: end });
    return legs;
  };

  const planCache = new Map<string, Leg<Id>[]>();

  /** uid の人が、時刻 now にどこで何をしているか。sofa はその人が座るソファの前の点 */
  const at = (uid: string, now: number, sofa: P2): WalkState => {
    const h = hash(uid);
    const shifted = now + (h % CYCLE_MS); // 人ごとに回りの始まりをずらす
    const cycle = Math.floor(shifted / CYCLE_MS);
    const t = shifted - cycle * CYCLE_MS;
    const key = `${uid}|${cycle}|${sofa.join(',')}`;
    let legs = planCache.get(key);
    if (!legs) {
      if (planCache.size > 32) planCache.clear();
      legs = plan(h ^ Math.imul(cycle, 2654435761), sofa);
      planCache.set(key, legs);
    }
    const leg = legs.find((l) => t >= l.t0 && t < l.t1) ?? legs[legs.length - 1];
    if (leg.kind === 'sit') return { mode: 'sit' };
    if (leg.kind === 'stand') {
      return { mode: 'stand', at: [leg.at[0], leg.at[1], map.height(leg.at[0], leg.at[1], leg.id, leg.id)], dir: leg.face, frame: null };
    }
    const d = ((t - leg.t0) / 1000) * map.speed;
    let i = 1;
    while (i < leg.len.length - 1 && leg.len[i] < d) i++;
    const [ax, ay] = leg.pts[i - 1];
    const [bx, by] = leg.pts[i];
    const seg = leg.len[i] - leg.len[i - 1] || 1;
    const f = Math.min(1, Math.max(0, (d - leg.len[i - 1]) / seg));
    const x = ax + (bx - ax) * f;
    const y = ay + (by - ay) * f;
    return {
      mode: 'walk',
      at: [x, y, map.height(x, y, leg.ids[i - 1], leg.ids[i])],
      dir: [bx - ax, by - ay],
      frame: Math.floor((d / map.stride) * 4) % 4,
    };
  };

  return { route, at };
}

export function facingOf(dx: number, dy: number): Facing {
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'xp' : 'xn';
  return dy >= 0 ? 'yp' : 'yn';
}

// ───── 2D の家（森の樹上ハウス） ─────

type NodeId = 'sofa' | 'window' | 'living' | 'corner' | 'north' | 'hall' | 'stairBottom' | 'kitchen' | 'stairTop' | 'loftEdge' | 'loft';

/** 歩く速さ（2D の家の単位 / 秒） */
export const WALK_SPEED = 14;

/** 床の高さ。勉強部屋のロフト（x < 60, y < 44）は 40、階段は 1 段 4 ずつ、ほかは 1 階の床 */
export function floorZ(x: number, y: number): number {
  if (x < 60 && y < 44) return 40;
  if (x >= 60 && x < 100 && y >= 4 && y <= 18) return 40 - 4 * Math.floor((x - 60) / 4);
  return 0;
}

const SOFA_Y = 72;
const FACE_2D: Record<Facing, P2> = { xp: [1, 0], xn: [-1, 0], yp: [0, 1], yn: [0, -1] };

const house2d = walker<NodeId>({
  nodes: {
    sofa: [31, SOFA_Y], // ソファとローテーブルの間
    window: [12, 77], // 左の窓の前
    living: [48, 72],
    corner: [69, 72], // 床置きのランプの右・ビーズクッションの奥
    north: [70, 46],
    hall: [78, 33], // お風呂の扉の前
    stairBottom: [104, 16], // 階段の下（キッチンの台の手前）
    kitchen: [118, 24],
    stairTop: [57, 16], // 階段の上（勉強部屋のロフト）
    loftEdge: [56, 36],
    loft: [28, 36], // 2 つの椅子の間
  },
  edges: [
    ['sofa', 'living'],
    ['sofa', 'window'],
    ['living', 'corner'],
    ['corner', 'north'],
    ['north', 'hall'],
    ['hall', 'stairBottom'],
    ['stairBottom', 'kitchen'],
    ['stairBottom', 'stairTop'],
    ['stairTop', 'loftEdge'],
    ['loftEdge', 'loft'],
  ],
  destinations: [
    { id: 'window', face: FACE_2D.xn },
    { id: 'living', face: FACE_2D.yp },
    { id: 'corner', face: FACE_2D.yp },
    { id: 'hall', face: FACE_2D.xn },
    { id: 'kitchen', face: FACE_2D.yn },
    { id: 'loft', face: FACE_2D.yn },
  ],
  height: (x, y) => floorZ(x, y),
  speed: WALK_SPEED,
  stride: 10,
});

/** 点から点への通り道（2D の家） */
export const route = house2d.route;

export type WanderState =
  | { mode: 'sit' }
  | { mode: 'walk' | 'stand'; at: Vec; facing: Facing; frame: number | null };

/**
 * uid の人が、時刻 now にどこで何をしているか（2D の家）。sofaX はその人が座るソファの位置（x）。
 * sit のときはソファに座っている（居場所は呼び出し側のソファの席）
 */
export function wanderAt(uid: string, now: number, sofaX: number): WanderState {
  const w = house2d.at(uid, now, [sofaX, SOFA_Y]);
  if (w.mode === 'sit') return w;
  return { mode: w.mode, at: w.at, facing: facingOf(...w.dir), frame: w.frame };
}

// ───── 3D の家（house3d.ts の座標。床の上は x と z、高さは y） ─────

type Node3D =
  | 'sofa'
  | 'livingNorth'
  | 'plant'
  | 'livingSouth'
  | 'cushion'
  | 'diningSouth'
  | 'entranceGap'
  | 'entrance'
  | 'bath'
  | 'kitchenAisle'
  | 'kitchen'
  | 'stairBottom'
  | 'stairTop'
  | 'gallery'
  | 'loftMiddle'
  | 'studyDoor'
  | 'studyRoom'
  | 'studyHall'
  | 'balcony';

const FLOOR2_3D = 3.4;
/** 階段：z 5.5..7.5 を、x 14.5（下）から x 8.0（上）へ、1 段 0.65 ごとに 0.34 ずつ上がる（house3d.ts と同じ） */
export function stairHeight3D(x: number): number {
  if (x >= 14.5) return 0;
  if (x <= 8.0) return FLOOR2_3D;
  return Math.min(FLOOR2_3D, 0.34 * (Math.floor((14.5 - x) / 0.65) + 1));
}

/** 2 階の点（それ以外は 1 階の床） */
const UPSTAIRS = new Set<Node3D>(['stairTop', 'gallery', 'loftMiddle', 'studyDoor', 'studyRoom', 'studyHall', 'balcony']);

const house3d = walker<Node3D>({
  nodes: {
    sofa: [2.4, 9.5], // ソファとローテーブルの間
    livingNorth: [2.6, 7.2], // ソファの北の端の前
    plant: [2.4, 6.2], // 植木とポスターの前
    livingSouth: [2.4, 12.3], // ランプの右
    cushion: [7.5, 12.0], // ラグの右下の角（クッションのそば）
    diningSouth: [12.3, 12.3], // 食卓の手前
    entranceGap: [15.0, 11.5], // 玄関の仕切りのすき間
    entrance: [16.4, 11.5],
    bath: [16.2, 13.0], // お風呂の扉の前
    kitchenAisle: [16.4, 6.5],
    kitchen: [18.0, 2.3], // キッチンの台の前
    stairBottom: [15.0, 6.5], // 階段の下
    stairTop: [7.4, 6.5], // 階段の上（2 階の廊下）
    gallery: [4.0, 6.9], // 廊下の手すりの前（リビングを見下ろす）
    loftMiddle: [8.0, 4.3], // 2 つの部屋の間
    studyDoor: [15.5, 4.4], // 右の部屋の入り口（本棚の端と部屋の境の間）
    studyRoom: [16.6, 3.0], // 右の部屋（本棚の前）
    studyHall: [19.2, 6.4], // 右の部屋の前
    balcony: [18.0, 10.2], // バルコニー（望遠鏡のそば）
  },
  edges: [
    ['sofa', 'livingNorth'],
    ['livingNorth', 'plant'],
    ['sofa', 'livingSouth'],
    ['livingSouth', 'cushion'],
    ['cushion', 'diningSouth'],
    ['diningSouth', 'entranceGap'],
    ['entranceGap', 'entrance'],
    ['entrance', 'bath'],
    ['entrance', 'kitchenAisle'],
    ['kitchenAisle', 'kitchen'],
    ['kitchenAisle', 'stairBottom'],
    ['stairBottom', 'stairTop'],
    ['stairTop', 'gallery'],
    ['stairTop', 'loftMiddle'],
    ['loftMiddle', 'studyDoor'],
    ['studyDoor', 'studyRoom'],
    ['studyRoom', 'studyHall'],
    ['studyHall', 'balcony'],
  ],
  destinations: [
    { id: 'plant', face: [-1, 0] },
    { id: 'cushion', face: [1, 0] },
    { id: 'bath', face: [-1, 0] },
    { id: 'kitchen', face: [0, -1] },
    { id: 'gallery', face: [0, 1] },
    { id: 'studyRoom', face: [-1, 0] },
    { id: 'balcony', face: [0, 1] },
  ],
  height: (x, _z, a, b) => {
    const stairs = (a === 'stairBottom' && b === 'stairTop') || (a === 'stairTop' && b === 'stairBottom');
    if (stairs) return stairHeight3D(x);
    return UPSTAIRS.has(a) ? FLOOR2_3D : 0;
  },
  speed: 1.3,
  stride: 1.0,
});

/** 点から点への通り道（3D の家） */
export const route3D = house3d.route;

export type Wander3D = { mode: 'sit' } | { mode: 'walk' | 'stand'; at: Vec; dir: P2; frame: number | null };

/**
 * uid の人が、時刻 now にどこで何をしているか（3D の家）。sofaZ はその人が座るソファの位置（z）。
 * at は 3D の家の座標 [x, y（床の高さ）, z]、dir は向き（x, z）
 */
export function wanderAt3D(uid: string, now: number, sofaZ: number): Wander3D {
  const w = house3d.at(uid, now, [2.4, sofaZ]);
  if (w.mode === 'sit') return w;
  return { mode: w.mode, at: [w.at[0], w.at[2], w.at[1]], dir: w.dir, frame: w.frame };
}

// ───── 月の部屋（moon3d.ts）─────
// 座標は Blender で組んだときの床（x, y）で書き、three.js の (x, z) = 1.7 ×（x, -y）に直す（moon3d.ts の MOON_SCALE と同じ）

const MOON_S = 1.7;
/** 部屋の床の上面（three.js の y）。床の外（月の地面）は 0 */
export const MOON_FLOOR = MOON_S * 0.15;
/** 部屋の床の半径（three.js の単位） */
const MOON_ROOM_R = MOON_S * 4.35;
/** ソファ（三日月）の弧の中心（ちゃぶ台の真ん中） */
const MOON_SOFA_C: P2 = [MOON_S * 0.35, MOON_S * 0.25];

type MoonNode =
  | 'sofa'
  | 'ringBack'
  | 'ringRight'
  | 'mouth'
  | 'rightEnd'
  | 'helmet'
  | 'backRight'
  | 'telescope'
  | 'leftEnd'
  | 'shelf'
  | 'bath'
  | 'frontGate'
  | 'rabbits'
  | 'edge';

const m2 = (x: number, y: number): P2 => [MOON_S * x, -MOON_S * y];
const fromSofa = (deg: number, r: number): P2 => [
  MOON_SOFA_C[0] + MOON_S * r * Math.cos((deg * Math.PI) / 180),
  MOON_SOFA_C[1] - MOON_S * r * Math.sin((deg * Math.PI) / 180),
];
const outward = (deg: number): P2 => [Math.cos((deg * Math.PI) / 180), -Math.sin((deg * Math.PI) / 180)];

const moon = walker<MoonNode>({
  nodes: {
    sofa: fromSofa(130, 1.35), // ソファの前（座る人ごとに変える）
    ringBack: fromSofa(80, 1.35), // ちゃぶ台とソファの間（スツールの外側）
    ringRight: fromSofa(20, 1.35), // ソファの右の端の内側
    mouth: m2(1.06, -1.09), // 三日月の開いた口（ちゃぶ台の手前）
    rightEnd: m2(2.47, 0.32), // ソファの右の端の先
    helmet: m2(1.83, 2.18), // 宇宙服のヘルメットの前
    backRight: m2(-0.41, 2.31), // ソファの後ろ（机の椅子の手前）
    telescope: m2(-1.35, 1.61), // 望遠鏡のそば
    leftEnd: m2(-0.58, -2.24), // ソファの左の端の先
    shelf: m2(-2.81, -0.91), // 本棚の前
    bath: m2(-2.26, -2.34), // お風呂の扉の前
    frontGate: m2(0.9, -2.6), // 床の手前（ゆりかごの左）
    rabbits: m2(4.0, -3.2), // 外：もちつきのうさぎのそば
    edge: m2(1.6, -4.4), // 外：月の地面の手前のはし
  },
  edges: [
    ['sofa', 'ringBack'],
    ['ringBack', 'ringRight'],
    ['ringRight', 'mouth'],
    ['ringRight', 'rightEnd'],
    ['rightEnd', 'helmet'],
    ['helmet', 'backRight'],
    ['backRight', 'telescope'],
    ['mouth', 'leftEnd'],
    ['leftEnd', 'shelf'],
    ['leftEnd', 'bath'],
    ['mouth', 'frontGate'],
    ['frontGate', 'rabbits'],
    ['frontGate', 'edge'],
  ],
  destinations: [
    { id: 'helmet', face: outward(50) },
    { id: 'telescope', face: outward(130) },
    { id: 'shelf', face: outward(198) },
    { id: 'bath', face: outward(226) },
    { id: 'rabbits', face: [0.72, -0.69] },
    { id: 'edge', face: outward(290) },
  ],
  height: (u, v) => (Math.hypot(u, v) < MOON_ROOM_R ? MOON_FLOOR : 0),
  speed: 1.1,
  stride: 0.9,
});

/** 点から点への通り道（月の部屋） */
export const routeMoon = moon.route;

/**
 * uid の人が、時刻 now にどこで何をしているか（月の部屋）。seat はその人のソファの席（three.js の座標）。
 * at は three.js の座標 [x, y（床の高さ）, z]、dir は向き（x, z）
 */
export function wanderMoon(uid: string, now: number, seat: Vec): Wander3D {
  // ソファの席から、ちゃぶ台の中心へ向かって少し出たところが出発点
  const k = 1.35 / 1.75;
  const start: P2 = [MOON_SOFA_C[0] + (seat[0] - MOON_SOFA_C[0]) * k, MOON_SOFA_C[1] + (seat[2] - MOON_SOFA_C[1]) * k];
  const w = moon.at(uid, now, start);
  if (w.mode === 'sit') return w;
  return { mode: w.mode, at: [w.at[0], w.at[2], w.at[1]], dir: w.dir, frame: w.frame };
}
