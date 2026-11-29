import type { Avatar } from '../types';

/**
 * 作り込んだアバター（SVG のパスを canvas に描く）。docs/mockups/avatar.js を移したもの。
 * 座標は「座っている面の中心」を原点に、上がマイナス。全体で幅 30・高さ 66 くらい。
 *
 * pose: 'front'（ソファでスマホ・斜め正面） / 'back'（机で勉強・斜め後ろ）
 */
export type AvatarPose = 'front' | 'back';

type Ctx = CanvasRenderingContext2D;

const LINE = '#3a2a2e';
const pathCache = new Map<string, Path2D>();
const path = (d: string) => {
  let p = pathCache.get(d);
  if (!p) {
    p = new Path2D(d);
    pathCache.set(d, p);
  }
  return p;
};
const rgb = (c: string) => {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const tone = (c: string, a: number) => {
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v + a * 255)));
  const [r, g, b] = rgb(c);
  return `rgb(${f(r)},${f(g)},${f(b)})`;
};

function shape(ctx: Ctx, d: string, fill: string | null, line: string | null = LINE, w = 1) {
  const p = path(d);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill(p);
  }
  if (line) {
    ctx.strokeStyle = line;
    ctx.lineWidth = w;
    ctx.stroke(p);
  }
}

/** 腕や足：太い線に輪郭を付ける */
function limb(ctx: Ctx, pts: [number, number][], color: string, width: number) {
  const d = 'M' + pts.map((p) => p.join(',')).join(' L');
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = LINE;
  ctx.lineWidth = width + 2;
  ctx.stroke(path(d));
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke(path(d));
}

function ellipse(ctx: Ctx, x: number, y: number, rx: number, ry: number, fill: string | null, line: string | null = LINE, w = 1) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (line) {
    ctx.strokeStyle = line;
    ctx.lineWidth = w;
    ctx.stroke();
  }
}

function strokeCurves(ctx: Ctx, list: number[][], bend: number) {
  list.forEach(([x1, y1, x2, y2]) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.quadraticCurveTo((x1 + x2) / 2 + bend, (y1 + y2) / 2, x2, y2);
    ctx.stroke();
  });
}

// ───── 髪（前から） ─────
const HAIR_CAP =
  'M -13,-45 C -14,-55 -7,-60.5 0,-60.5 C 8,-60.5 13,-55 12,-46 C 11,-49 9,-51 7,-51.5 L 5,-48.4 L 3,-51.5 L 0,-48.6 L -2.5,-52 L -5.5,-48.6 L -8,-51.5 L -10.5,-48.8 C -11.5,-47.6 -12.5,-46.3 -13,-45 Z';
const HAIR_SIDE = 'M -13,-46 C -14,-41 -13.5,-37 -12,-34.5 C -10.8,-38 -10.6,-42 -10.4,-47 Z';
const HAIR_LONG_BACK = 'M -13,-47 C -15.5,-37 -15,-27 -12,-19 C -4,-17 4,-17 12,-19 C 14.5,-27 14,-37 12.5,-47 Z';
const HAIR_LONG_LOCK = 'M -13,-46 C -15,-38 -14.6,-30 -12.6,-25 C -10.8,-29 -10.6,-38 -10.4,-46 Z';
const HAIR_SPIKES = 'M -10,-55 L -14,-61 L -6,-58.5 L -4,-66 L 1,-59.5 L 5.5,-65 L 7.5,-58 L 13.5,-60 L 11.5,-52 Z';
// ───── 髪（後ろから） ─────
const BACK_HAIR = 'M -12.5,-44 C -13,-55 -6,-60.5 0,-60.5 C 7,-60.5 12.5,-55 12,-44 C 11.5,-39 8.5,-35.5 4.5,-34.5 L -4.5,-34.5 C -9,-35.5 -12,-39 -12.5,-44 Z';
const BACK_HAIR_LONG =
  'M -12.5,-44 C -13,-55 -6,-60.5 0,-60.5 C 7,-60.5 12.5,-55 12,-44 C 12.5,-34 12,-25 9.5,-17 C 3,-15.5 -3,-15.5 -9.5,-17 C -12,-25 -12.5,-34 -12.5,-44 Z';
const BACK_SPIKES = 'M -9,-55 L -12,-62 L -5,-58.5 L -2,-66 L 2,-59.5 L 6,-65 L 7.5,-58 L 13,-61 L 11.5,-52 Z';

// ───── 体 ─────
const BODY = 'M -10,-9 C -12,-18 -11,-27 -6,-30 C -3,-31.5 3,-31.5 6,-30 C 11,-27 12,-18 10,-9 C 4,-7 -4,-7 -10,-9 Z';
const BODY_SHADE = 'M 4.5,-30.3 C 10.5,-27 12,-18 10,-9 C 8.5,-8.4 6.8,-8.1 5,-7.9 C 7,-16 7,-24 4.5,-30.3 Z';
const COLLAR = 'M -6,-30 C -4,-27 4,-27 6,-30 C 4,-32 -4,-32 -6,-30 Z';
const POCKET = 'M -6,-14 C -3,-12.6 3,-12.6 6,-14';
const HOOD_BACK = 'M -6.5,-31 C -8,-26 -5,-20.5 0,-19.8 C 5,-20.5 8,-26 6.5,-31 C 3,-29.5 -3,-29.5 -6.5,-31 Z';
const HEAD = 'M -12,-46 C -12,-56 -5,-58 0,-58 C 7,-58 11,-54 11,-46 C 11,-39 6,-34 -1,-34 C -7,-34 -12,-39 -12,-46 Z';
const PANTS = '#2e3a5e';

function hairBack(ctx: Ctx, a: Avatar, H: string) {
  if (a.hair === 'long') shape(ctx, HAIR_LONG_BACK, tone(H, -0.06));
  if (a.hair === 'bun') {
    ellipse(ctx, 6, -60, 5.2, 5, H);
    ctx.strokeStyle = tone(H, -0.18);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(6, -60, 3, Math.PI * 1.1, Math.PI * 1.7);
    ctx.stroke();
  }
  if (a.hair === 'spiky') shape(ctx, HAIR_SPIKES, H);
}

function hairFront(ctx: Ctx, a: Avatar, H: string) {
  shape(ctx, HAIR_CAP, H);
  shape(ctx, a.hair === 'long' ? HAIR_LONG_LOCK : HAIR_SIDE, H);
  // ツヤ
  ctx.strokeStyle = tone(H, 0.22);
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-7.5, -55.5);
  ctx.quadraticCurveTo(-1, -58.6, 5.5, -55.8);
  ctx.stroke();
  // 毛束の線
  ctx.strokeStyle = tone(H, -0.2);
  ctx.lineWidth = 0.7;
  strokeCurves(ctx, [[-4, -58, -6, -50], [2, -58.5, 2.5, -51], [7.5, -56, 7, -51]], 1);
}

function front(ctx: Ctx, a: Avatar, t: number) {
  const S = a.skin;
  const O = a.outfitColor;
  const H = a.hairColor;
  ellipse(ctx, -6, 9, 16, 3.2, 'rgba(40,20,20,0.16)', null);
  // 足（ソファから床へ）
  limb(ctx, [[3, -9], [-9, -2], [-12, 7]], tone(PANTS, -0.06), 6.4);
  limb(ctx, [[-4, -9], [-16, -4], [-19, 5.5]], PANTS, 6.4);
  ellipse(ctx, -13.5, 8.6, 3.6, 2.2, '#ffffff');
  ellipse(ctx, -20.5, 7.2, 3.6, 2.2, '#ffffff');
  // 体
  hairBack(ctx, a, H);
  shape(ctx, BODY, O);
  shape(ctx, BODY_SHADE, tone(O, -0.12), null);
  shape(ctx, COLLAR, tone(O, -0.18));
  shape(ctx, POCKET, null, tone(O, -0.25), 0.8);
  ctx.strokeStyle = '#f4f0ea';
  ctx.lineWidth = 0.8;
  ctx.lineCap = 'round';
  [[-2.2, -28.5, -2.4, -23.5], [2.2, -28.5, 2.4, -24.5]].forEach(([x1, y1, x2, y2]) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  });
  // 首と頭
  shape(ctx, 'M -2.4,-35 L 2.4,-35 L 2.2,-30 L -2.2,-30 Z', tone(S, -0.06), null);
  shape(ctx, HEAD, S);
  ellipse(ctx, 10.3, -44, 1.9, 2.8, S);
  ellipse(ctx, 10.4, -44, 0.8, 1.4, tone(S, -0.12), null);
  // 顔（左下のスマホを見ている）
  const blink = Math.floor(t / 140) % 32 === 0;
  for (const [x, y] of [[-7, -42], [-0.4, -42]]) {
    if (blink) {
      ctx.strokeStyle = LINE;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(x - 2.2, y);
      ctx.quadraticCurveTo(x, y + 1.4, x + 2.2, y);
      ctx.stroke();
      continue;
    }
    ellipse(ctx, x, y, 1.9, 2.4, '#3a2430', null);
    ellipse(ctx, x - 0.1, y + 0.9, 1.2, 1.1, '#8a5a44', null);
    ellipse(ctx, x - 0.6, y - 1, 0.7, 0.7, '#ffffff', null);
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - 2.3, y - 1.4);
    ctx.quadraticCurveTo(x, y - 3.4, x + 2.3, y - 1.4);
    ctx.stroke();
  }
  ellipse(ctx, -10, -38.8, 2.2, 1.2, 'rgba(240,120,120,0.45)', null);
  ellipse(ctx, 3.2, -38.8, 2.2, 1.2, 'rgba(240,120,120,0.45)', null);
  ctx.strokeStyle = LINE;
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-4.8, -37.6);
  ctx.quadraticCurveTo(-3.7, -36.6, -2.6, -37.6);
  ctx.stroke();
  hairFront(ctx, a, H);
  // 腕・スマホ・手
  limb(ctx, [[8, -27], [9.5, -19], [2.5, -16.5]], tone(O, -0.1), 5.6);
  shape(
    ctx,
    'M -5.6,-25.5 Q -5.8,-26.6 -4.6,-26.6 L 1.2,-26 Q 2.2,-25.9 2.1,-24.8 L 1.6,-17.4 Q 1.5,-16.4 0.4,-16.5 L -5.2,-17 Q -6.2,-17.1 -6.1,-18.2 Z',
    '#2a2a34',
  );
  shape(ctx, 'M -4.7,-25 L 0.9,-24.5 L 0.5,-18.4 L -5,-18.9 Z', Math.floor(t / 700) % 2 ? '#a8dcff' : '#d0f0ff', null);
  limb(ctx, [[-8, -27], [-11.5, -19.5], [-5.5, -17]], O, 5.6);
  ellipse(ctx, -5.2, -17.4, 2.5, 2.3, S);
  ellipse(ctx, 2.4, -17, 2.5, 2.3, S);
}

function back(ctx: Ctx, a: Avatar, t: number) {
  const S = a.skin;
  const O = a.outfitColor;
  const H = a.hairColor;
  const bob = (Math.floor(t / 1200) % 2) * 0.7;
  const pen = [0, 0.8, 1.6, 0.8][Math.floor(t / 160) % 4];
  ellipse(ctx, 0, 1, 12, 2.6, 'rgba(40,20,20,0.14)', null);
  // 左腕（机の上に置いている）
  limb(ctx, [[-8, -27], [-10.5, -22], [-6.5, -26.5]], tone(O, -0.1), 5.4);
  // 体（後ろ姿）
  shape(ctx, BODY, O);
  shape(ctx, 'M -10,-9 C -12,-18 -11,-27 -6,-30 C -6.5,-24 -6.5,-16 -5,-8 C -7,-8.2 -8.6,-8.5 -10,-9 Z', tone(O, -0.1), null);
  shape(ctx, HOOD_BACK, tone(O, -0.14));
  shape(ctx, 'M -4,-28 C -3,-24.5 3,-24.5 4,-28', null, tone(O, -0.28), 0.8);
  // 右腕（ペンを動かす）
  limb(ctx, [[8, -27], [13, -22.5], [11 + pen, -29]], O, 5.4);
  ellipse(ctx, 11 + pen, -29.6, 2.3, 2.2, S);
  ctx.strokeStyle = '#e8b04a';
  ctx.lineWidth = 1.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(11.5 + pen, -30);
  ctx.lineTo(13.5 + pen, -34);
  ctx.stroke();
  // 首と頭（後ろから）
  ctx.save();
  ctx.translate(0, bob);
  shape(ctx, 'M -2.6,-35.5 L 2.6,-35.5 L 2.4,-30 L -2.4,-30 Z', tone(S, -0.08), null);
  if (a.hair === 'bun') ellipse(ctx, 0.5, -61, 5.4, 5, H);
  if (a.hair === 'spiky') shape(ctx, BACK_SPIKES, H);
  // 右のほおと耳（少しだけ見える）
  shape(ctx, 'M 9,-50 C 12.5,-47 12.5,-40 9.5,-36.5 L 7,-38 Z', S);
  shape(ctx, a.hair === 'long' ? BACK_HAIR_LONG : BACK_HAIR, H);
  ellipse(ctx, 11.4, -44, 1.9, 2.8, S);
  ellipse(ctx, 11.5, -44, 0.8, 1.4, tone(S, -0.12), null);
  // つむじと毛束
  ctx.strokeStyle = tone(H, -0.2);
  ctx.lineWidth = 0.75;
  ctx.lineCap = 'round';
  strokeCurves(ctx, [[-1, -56, -6, -42], [2, -56, 4, -40], [0, -56, -1, -38]], 1.5);
  if (a.hair === 'long') {
    [[-6, -40, -7, -22], [5, -40, 6, -22]].forEach(([x1, y1, x2, y2]) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.quadraticCurveTo(x1 + 1, (y1 + y2) / 2, x2, y2);
      ctx.stroke();
    });
  }
  ctx.strokeStyle = tone(H, 0.22);
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(-8, -54);
  ctx.quadraticCurveTo(-3, -58.5, 3, -57.6);
  ctx.stroke();
  ctx.restore();
}

/** (x, y) は座っている面の中心。scale は 1 で幅 30・高さ 66 くらい。t はアニメーションの時刻（ms） */
export function drawCharacter(ctx: Ctx, x: number, y: number, a: Avatar, pose: AvatarPose, scale: number, t: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  // 人ごとにまばたき・ペンの動きの位相をずらす
  const offset = [...(a.hairColor + a.outfitColor)].reduce((n, ch) => n + ch.charCodeAt(0) * 37, 0) % 4000;
  if (pose === 'front') front(ctx, a, t + offset);
  else back(ctx, a, t + offset);
  ctx.restore();
}
