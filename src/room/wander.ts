/**
 * ごろごろ中に家の中を歩き回る（歩く絵のあるキャラだけ）。
 *
 * - 歩ける場所は、家具をよけた通り道の点（NODES）と、それをつなぐ線（EDGES）。1 階の床・階段・勉強部屋のロフト
 * - 15 分を 1 回りとして、ソファに座る → どこかへ歩いて行って少し立ち止まる → ソファに戻る、をくり返す。
 *   1 回りの始めと終わりは必ずソファに座っているので、回りの変わり目で姿が飛ばない
 * - 動きは「人（uid）と時刻」だけで決まる。どの端末で見ても同じように歩き、状態を持たない
 */
import type { Facing } from './avatar';

type Vec = [number, number, number];

/** 歩く速さ（家の単位 / 秒） */
export const WALK_SPEED = 14;
/** 1 歩（4 コマ）で進む距離 */
const STRIDE = 10;
const CYCLE_MS = 15 * 60 * 1000;

type NodeId = 'sofa' | 'window' | 'living' | 'corner' | 'north' | 'hall' | 'stairBottom' | 'kitchen' | 'stairTop' | 'loftEdge' | 'loft';

/** 通り道の点（z は floorZ で決まるので 0 のまま）。sofa はソファの前（座る人ごとに x を変える） */
const NODES: Record<NodeId, [number, number]> = {
  sofa: [31, 72], // ソファとローテーブルの間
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
};

const EDGES: [NodeId, NodeId][] = [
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
];

/** 行き先と、着いたら向く方向 */
const DESTINATIONS: { id: NodeId; face: Facing }[] = [
  { id: 'window', face: 'xn' },
  { id: 'living', face: 'yp' },
  { id: 'corner', face: 'yp' },
  { id: 'hall', face: 'xn' },
  { id: 'kitchen', face: 'yn' },
  { id: 'loft', face: 'yn' },
];

/** 床の高さ。勉強部屋のロフト（x < 60, y < 44）は 40、階段は 1 段 4 ずつ、ほかは 1 階の床 */
export function floorZ(x: number, y: number): number {
  if (x < 60 && y < 44) return 40;
  if (x >= 60 && x < 100 && y >= 4 && y <= 18) return 40 - 4 * Math.floor((x - 60) / 4);
  return 0;
}

function neighbors(id: NodeId): NodeId[] {
  return EDGES.flatMap(([a, b]) => (a === id ? [b] : b === id ? [a] : []));
}

/** 点から点への通り道（幅優先。通り道は木の形なので最短になる） */
export function route(from: NodeId, to: NodeId): NodeId[] {
  const prev = new Map<NodeId, NodeId | null>([[from, null]]);
  const queue: NodeId[] = [from];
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
  const path: NodeId[] = [];
  for (let n: NodeId | null | undefined = to; n; n = prev.get(n)) path.unshift(n);
  return path;
}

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

type Leg =
  | { kind: 'sit'; t0: number; t1: number }
  | { kind: 'walk'; t0: number; t1: number; pts: [number, number][]; len: number[] }
  | { kind: 'stand'; t0: number; t1: number; at: [number, number]; face: Facing };

function polyline(ids: NodeId[], sofaX: number): { pts: [number, number][]; len: number[] } {
  const pts = ids.map((id): [number, number] => (id === 'sofa' ? [sofaX, NODES.sofa[1]] : NODES[id]));
  const len = [0];
  for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, len };
}

/** 1 回り（CYCLE_MS）の予定。始めと終わりはソファに座っている */
function plan(seed: number, sofaX: number): Leg[] {
  const r = rng(seed);
  const legs: Leg[] = [];
  let t = 0;
  const end = CYCLE_MS;
  for (;;) {
    const sit = (40 + r() * 80) * 1000;
    const dest = DESTINATIONS[Math.floor(r() * DESTINATIONS.length)];
    const linger = (15 + r() * 30) * 1000;
    const there = polyline(route('sofa', dest.id), sofaX);
    const back = polyline(route(dest.id, 'sofa'), sofaX);
    const walkMs = (l: number[]) => (l[l.length - 1] / WALK_SPEED) * 1000;
    const trip = sit + walkMs(there.len) + linger + walkMs(back.len);
    if (t + trip > end - 20000) break;
    legs.push({ kind: 'sit', t0: t, t1: (t += sit) });
    legs.push({ kind: 'walk', t0: t, t1: (t += walkMs(there.len)), ...there });
    legs.push({ kind: 'stand', t0: t, t1: (t += linger), at: there.pts[there.pts.length - 1], face: dest.face });
    legs.push({ kind: 'walk', t0: t, t1: (t += walkMs(back.len)), ...back });
  }
  legs.push({ kind: 'sit', t0: t, t1: end });
  return legs;
}

export function facingOf(dx: number, dy: number): Facing {
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? 'xp' : 'xn';
  return dy >= 0 ? 'yp' : 'yn';
}

export type WanderState =
  | { mode: 'sit' }
  | { mode: 'walk' | 'stand'; at: Vec; facing: Facing; frame: number | null };

const planCache = new Map<string, Leg[]>();

/**
 * uid の人が、時刻 now にどこで何をしているか。sofaX はその人が座るソファの位置（x）。
 * sit のときはソファに座っている（居場所は呼び出し側のソファの席）
 */
export function wanderAt(uid: string, now: number, sofaX: number): WanderState {
  const h = hash(uid);
  const shifted = now + (h % CYCLE_MS); // 人ごとに回りの始まりをずらす
  const cycle = Math.floor(shifted / CYCLE_MS);
  const t = shifted - cycle * CYCLE_MS;
  const key = `${uid}|${cycle}|${sofaX}`;
  let legs = planCache.get(key);
  if (!legs) {
    if (planCache.size > 32) planCache.clear();
    legs = plan(h ^ Math.imul(cycle, 2654435761), sofaX);
    planCache.set(key, legs);
  }
  const leg = legs.find((l) => t >= l.t0 && t < l.t1) ?? legs[legs.length - 1];
  if (leg.kind === 'sit') return { mode: 'sit' };
  if (leg.kind === 'stand') return { mode: 'stand', at: [leg.at[0], leg.at[1], floorZ(...leg.at)], facing: leg.face, frame: null };
  const d = ((t - leg.t0) / 1000) * WALK_SPEED;
  let i = 1;
  while (i < leg.len.length - 1 && leg.len[i] < d) i++;
  const [ax, ay] = leg.pts[i - 1];
  const [bx, by] = leg.pts[i];
  const seg = leg.len[i] - leg.len[i - 1] || 1;
  const f = Math.min(1, Math.max(0, (d - leg.len[i - 1]) / seg));
  const x = ax + (bx - ax) * f;
  const y = ay + (by - ay) * f;
  return { mode: 'walk', at: [x, y, floorZ(x, y)], facing: facingOf(bx - ax, by - ay), frame: Math.floor((d / STRIDE) * 4) % 4 };
}
