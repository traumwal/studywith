import { characterImage } from '../constants';
import type { Avatar, CharacterId } from '../types';

/**
 * 作り込んだアバター（SVG のパスを canvas に描く）。docs/mockups/avatar.js を移したもの。
 * 座標は「座っている面の中心」を原点に、上がマイナス。全体で幅 30・高さ 66 くらい。
 *
 * pose: 'front'（ソファでごろごろ・斜め正面） / 'game'（ソファでテレビゲーム・斜め正面）
 *       / 'tea'（食卓でお茶。ごはん中もこの姿・斜め正面）
 *       / 'back'（机で勉強・斜め後ろ） / 'work'（机でパソコン作業・斜め後ろ） / 'sleep'（ベッドで寝ている。原点は枕の真ん中の敷布団の高さ）
 * 歩く姿（ごろごろ中に家の中を歩き回る）は、歩く絵のあるキャラだけ（drawWalker）
 */
export type AvatarPose = 'front' | 'game' | 'tea' | 'back' | 'work' | 'sleep';
type Holding = 'phone' | 'game' | 'tea';

/** お茶をすすっている間（4.2 秒に 1 回、1 秒だけ）は、カップを口もとへ上げて目を閉じる */
const sipping = (t: number) => t % 4200 < 1000;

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

function front(ctx: Ctx, a: Avatar, t: number, holding: Holding) {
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
  const blink = Math.floor(t / 140) % 32 === 0 || (holding === 'tea' && sipping(t));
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
  if (holding === 'phone') {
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
    return;
  }
  if (holding === 'tea') {
    // 両手でカップを持つ。ときどき口もとへ上げてすする。持っている間は湯気が立つ
    const sip = sipping(t);
    const my = sip ? -31 : -21;
    limb(ctx, [[8, -27], [10, -20], [2.5, my + 1]], tone(O, -0.1), 5.6);
    limb(ctx, [[-8, -27], [-11.5, -20], [-6.5, my + 1]], O, 5.6);
    shape(ctx, `M -5.6,${my - 4} L 1.6,${my - 4} L 1.4,${my + 2} Q 1.2,${my + 3.6} -0.4,${my + 3.6} L -3.6,${my + 3.6} Q -5.2,${my + 3.6} -5.4,${my + 2} Z`, '#f4efe4');
    shape(ctx, `M -5.5,${my - 1} L 1.5,${my - 1} L 1.45,${my + 0.6} L -5.45,${my + 0.6} Z`, '#e8834a', null);
    ellipse(ctx, -2, my - 4, 3.6, 0.9, '#8a5a36', LINE, 0.8);
    if (!sip) {
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 1;
      ctx.lineCap = 'round';
      const w = Math.sin(t / 300) * 0.8;
      strokeCurves(ctx, [[-3.5, my - 6, -3.5 + w, my - 12], [-0.5, my - 6.5, -0.5 - w, my - 11]], 1.6);
    }
    ellipse(ctx, -6.4, my + 1, 2.5, 2.3, S);
    ellipse(ctx, 2.4, my + 1, 2.5, 2.3, S);
    return;
  }
  // 腕・横持ちのゲーム機・手（ときどき画面が光り、親指が動く）
  const press = Math.floor(t / 220) % 3 === 0 ? 0.6 : 0;
  limb(ctx, [[8, -27], [10.5, -20], [6.5, -18.5]], tone(O, -0.1), 5.6);
  limb(ctx, [[-8, -27], [-12, -20], [-9, -18.5]], O, 5.6);
  shape(
    ctx,
    'M -10.5,-22.2 Q -10.5,-23.8 -8.8,-23.8 L 6.6,-23.8 Q 8.3,-23.8 8.3,-22.2 L 8.3,-16.8 Q 8.3,-15.2 6.6,-15.2 L -8.8,-15.2 Q -10.5,-15.2 -10.5,-16.8 Z',
    '#4a4f6a',
  );
  const flash = Math.floor(t / 900) % 4;
  shape(ctx, 'M -5.6,-22.6 L 3.4,-22.6 L 3.4,-16.4 L -5.6,-16.4 Z', ['#8ae0c0', '#ffd27a', '#9ac8ff', '#f2a0b4'][flash], LINE, 0.6);
  dpad(ctx, -7.8, -19.6, 1.2, 3.6, '#2a2a34');
  ellipse(ctx, 5.8, -20.6, 0.9, 0.9, '#f0643a', null);
  ellipse(ctx, 6.8, -18.6, 0.9, 0.9, '#e0a82a', null);
  ellipse(ctx, -8.6, -18.4 + press, 2.5, 2.3, S);
  ellipse(ctx, 6.4, -18.4 + (press ? 0 : 0.6), 2.5, 2.3, S);
}

/** 十字キー（中心 (x, y)・腕の長さ l・太さ w） */
function dpad(ctx: Ctx, x: number, y: number, w: number, l: number, c: string) {
  ctx.fillStyle = c;
  ctx.fillRect(x - l / 2, y - w / 2, l, w);
  ctx.fillRect(x - w / 2, y - l / 2, w, l);
}

function back(ctx: Ctx, a: Avatar, t: number, typing: boolean) {
  const S = a.skin;
  const O = a.outfitColor;
  const H = a.hairColor;
  const bob = (Math.floor(t / 1200) % 2) * 0.7;
  const pen = [0, 0.8, 1.6, 0.8][Math.floor(t / 160) % 4];
  ellipse(ctx, 0, 1, 12, 2.6, 'rgba(40,20,20,0.14)', null);
  // 足：椅子の右わきから床へ下ろしている（左足は椅子の陰で見えない）
  limb(ctx, [[5, -8], [11, 3.5], [15, 11.5]], PANTS, 6);
  ellipse(ctx, 16.6, 12.6, 3.6, 2.2, '#ffffff');
  // 左腕（勉強中は机の上に置き、作業中はキーボードを打つ）
  const keyL = typing && Math.floor(t / 180) % 2 === 0 ? 0.8 : 0;
  const keyR = typing && Math.floor(t / 180) % 2 === 1 ? 0.8 : 0;
  if (typing) {
    limb(ctx, [[-8, -27], [-11.5, -23], [-7.5, -29.5 + keyL]], tone(O, -0.1), 5.4);
    ellipse(ctx, -7.5, -30 + keyL, 2.3, 2.2, S);
  } else {
    limb(ctx, [[-8, -27], [-10.5, -22], [-6.5, -26.5]], tone(O, -0.1), 5.4);
  }
  // 体（後ろ姿）
  shape(ctx, BODY, O);
  shape(ctx, 'M -10,-9 C -12,-18 -11,-27 -6,-30 C -6.5,-24 -6.5,-16 -5,-8 C -7,-8.2 -8.6,-8.5 -10,-9 Z', tone(O, -0.1), null);
  shape(ctx, HOOD_BACK, tone(O, -0.14));
  shape(ctx, 'M -4,-28 C -3,-24.5 3,-24.5 4,-28', null, tone(O, -0.28), 0.8);
  if (typing) {
    limb(ctx, [[8, -27], [12.5, -23], [9, -29.5 + keyR]], O, 5.4);
    ellipse(ctx, 9, -30 + keyR, 2.3, 2.2, S);
  }
  // 右腕（ペンを動かす）
  if (!typing) limb(ctx, [[8, -27], [13, -22.5], [11 + pen, -29]], O, 5.4);
  if (!typing) {
    ellipse(ctx, 11 + pen, -29.6, 2.3, 2.2, S);
    ctx.strokeStyle = '#e8b04a';
    ctx.lineWidth = 1.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(11.5 + pen, -30);
    ctx.lineTo(13.5 + pen, -34);
    ctx.stroke();
  }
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

/** 家の単位 (x, y, z) を、拡大 scale の中での座標に（x は右下・y は左下・z は上） */
function isoAt(scale: number) {
  const k = 1 / scale;
  return (x: number, y: number, z: number): [number, number] => [(x - y) * k, ((x + y) / 2 - z) * k];
}

function poly(ctx: Ctx, pts: [number, number][], fill: string, line: string | null = LINE, w = 1) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (line) {
    ctx.strokeStyle = line;
    ctx.lineWidth = w;
    ctx.stroke();
  }
}

/**
 * ベッドで寝ている。原点は枕の真ん中・敷布団の上の高さ。頭は枕の上、体は掛け布団の中（y の向きに伸びる）。
 * 掛け布団は息に合わせてゆっくりふくらみ、頭の上に Zzz が浮かぶ
 */
function sleep(ctx: Ctx, a: Avatar, t: number, scale: number, cover: boolean) {
  sleepHead(ctx, a, scale);
  if (cover) sleepCover(ctx, t, scale);
}

function sleepHead(ctx: Ctx, a: Avatar, scale: number) {
  const I = isoAt(scale);
  const S = a.skin;
  const H = a.hairColor;
  // 頭（少し小さめ・あおむけで目を閉じている）
  const [hx, hy] = I(0, 0.5, 5);
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(-0.12);
  ctx.scale(0.74, 0.74);
  ctx.translate(0, 46);
  if (a.hair === 'long') shape(ctx, 'M -13,-47 C -16,-40 -16,-33 -14,-29 C -5,-27 5,-27 13,-29 C 15,-33 15,-40 12.5,-47 Z', tone(H, -0.06));
  if (a.hair === 'bun') ellipse(ctx, 6, -60, 5.2, 5, H);
  if (a.hair === 'spiky') shape(ctx, HAIR_SPIKES, H);
  shape(ctx, HEAD, S);
  ellipse(ctx, 10.3, -44, 1.9, 2.8, S);
  for (const x of [-7, -0.4]) {
    ctx.strokeStyle = LINE;
    ctx.lineWidth = 1.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - 2.3, -41.6);
    ctx.quadraticCurveTo(x, -39.8, x + 2.3, -41.6);
    ctx.stroke();
  }
  ellipse(ctx, -10, -38.4, 2.2, 1.2, 'rgba(240,120,120,0.5)', null);
  ellipse(ctx, 3.2, -38.4, 2.2, 1.2, 'rgba(240,120,120,0.5)', null);
  ellipse(ctx, -3.7, -36.6, 1, 0.8, '#b0545a', null);
  hairFront(ctx, a, H);
  ctx.restore();
}

/** 掛け布団と Zzz（絵のアバターでも同じものを重ねる） */
function sleepCover(ctx: Ctx, t: number, scale: number) {
  const I = isoAt(scale);
  // 掛け布団（ベッドと同じ白地に朱色のしま）。体の形に少し盛り上がり、息に合わせてふくらむ
  const W = 5;
  const y0 = 2.5;
  const y1 = 14.5;
  const breath = Math.sin(t / 700) * 0.2;
  const top = 2.4 + breath;
  const foot = 1.6 + breath * 0.5;
  const edge = '#c9b8a0';
  poly(ctx, [I(-W, y1, 0), I(W, y1, 0), I(W, y1, foot), I(-W, y1, foot)], '#e6dccb', edge, 0.8);
  poly(ctx, [I(W, y0, 0), I(W, y1, 0), I(W, y1, foot), I(W, y0, top)], '#d8ccb8', edge, 0.8);
  poly(ctx, [I(-W, y0, top), I(W, y0, top), I(W, y1, foot), I(-W, y1, foot)], '#fbf7ef', edge, 0.8);
  const zAt = (y: number) => top + ((foot - top) * (y - y0)) / (y1 - y0);
  const fold = y0 + 2;
  for (const sx of [-3.5, -0.5, 2.5]) {
    poly(ctx, [I(sx, fold, zAt(fold)), I(sx + 1.5, fold, zAt(fold)), I(sx + 1.5, y1, foot), I(sx, y1, foot)], '#e8834a', null);
    poly(ctx, [I(sx, y1, 0), I(sx + 1.5, y1, 0), I(sx + 1.5, y1, foot), I(sx, y1, foot)], '#d0703c', null);
  }
  // 折り返し（首もと）
  poly(ctx, [I(-W, y0, top), I(W, y0, top), I(W, fold, zAt(fold)), I(-W, fold, zAt(fold))], '#ffffff', edge, 0.8);
  poly(ctx, [I(-W, fold, zAt(fold)), I(W, fold, zAt(fold)), I(W, fold + 0.5, zAt(fold + 0.5)), I(-W, fold + 0.5, zAt(fold + 0.5))], '#c9503a', null);

  // Zzz（ゆっくり右上へ浮かんで消える）
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 3; i++) {
    const s = ((t / 2400 + i / 3) % 1 + 1) % 1;
    const [zx, zy] = I(5 + s * 6, -1 - s * 4, 7 + s * 6);
    ctx.globalAlpha = s < 0.15 ? s / 0.15 : 1 - (s - 0.15) / 0.85;
    ctx.font = `bold ${7 + s * 5}px sans-serif`;
    ctx.fillStyle = '#3a5ab0';
    ctx.fillText('z', zx, zy);
  }
  ctx.globalAlpha = 1;
}

// ───── 絵のキャラ ─────
// Blender で作ったボクセルのキャラの絵（public/avatars/<キャラ>/<pose>.webp、背景は透明。作り方は tools/voxel-avatar）。
// (ax, ay) は絵の中の「座っている面の中心」（寝る姿は頭の真ん中）、u は絵の 1px がアバターの単位でいくつか。
// flip は左右反転（机の姿は机の方を向くように、寝る姿は体が掛け布団の向きに伸びるように）
type Sprite = { ax: number; ay: number; u: number; flip?: boolean };
/** ブロックの子（Blender で描いた絵）。1px = 家の 1/12 単位 */
const VOXEL = 0.1344;
/** セーターの子・森の精霊・ベレー帽の子（同じ骨組み）は、そのままだと少し小さく見えるので 15% 大きく描く */
const SWEATER = VOXEL / 1.15;
const SPRITES: Record<CharacterId, Record<AvatarPose, Sprite>> = {
  beret: {
    tea: { ax: 136, ay: 325, u: SWEATER },
    front: { ax: 128, ay: 314, u: SWEATER },
    game: { ax: 143, ay: 326, u: SWEATER },
    back: { ax: 185, ay: 321, u: SWEATER },
    work: { ax: 171, ay: 318, u: SWEATER },
    sleep: { ax: 199, ay: 78, u: 0.065 },
  },
  spirit: {
    tea: { ax: 183, ay: 315, u: SWEATER },
    front: { ax: 166, ay: 327.5, u: SWEATER },
    game: { ax: 190, ay: 315, u: SWEATER },
    back: { ax: 206, ay: 323, u: SWEATER },
    work: { ax: 194, ay: 324, u: SWEATER },
    sleep: { ax: 196, ay: 76, u: 0.065 },
  },
  lavender: {
    tea: { ax: 153, ay: 347.5, u: VOXEL },
    front: { ax: 163, ay: 348, u: VOXEL },
    game: { ax: 167, ay: 348.5, u: VOXEL },
    back: { ax: 172, ay: 337.5, u: VOXEL },
    work: { ax: 158, ay: 335.5, u: VOXEL },
    sleep: { ax: 270, ay: 85, u: 0.075 },
  },
  sweater: {
    tea: { ax: 136, ay: 308, u: SWEATER },
    front: { ax: 131, ay: 313, u: SWEATER },
    game: { ax: 143, ay: 306, u: SWEATER },
    back: { ax: 157, ay: 310, u: SWEATER },
    work: { ax: 146, ay: 311, u: SWEATER },
    sleep: { ax: 200, ay: 75, u: 0.065 },
  },
};

/**
 * 歩く絵（ごろごろ中に家の中を歩き回る）。f は手前向き（右下へ歩く）、b は奥向き（右上へ歩く）。
 * 左向きは左右反転して使う。4 コマで 1 歩きぶん、立ち止まっているときは stand。(ax, ay) は足もとの床
 */
type WalkSet = { f: Sprite; b: Sprite; standF: Sprite; standB: Sprite };
const WALKS: Partial<Record<CharacterId, WalkSet>> = {
  lavender: {
    f: { ax: 146, ay: 389, u: VOXEL },
    b: { ax: 147, ay: 389, u: VOXEL },
    standF: { ax: 147, ay: 385, u: VOXEL },
    standB: { ax: 147, ay: 385, u: VOXEL },
  },
  beret: {
    f: { ax: 124, ay: 410, u: SWEATER },
    b: { ax: 157, ay: 427, u: SWEATER },
    standF: { ax: 124, ay: 410, u: SWEATER },
    standB: { ax: 157, ay: 427, u: SWEATER },
  },
  spirit: {
    f: { ax: 167, ay: 431, u: SWEATER },
    b: { ax: 181, ay: 429, u: SWEATER },
    standF: { ax: 167, ay: 431, u: SWEATER },
    standB: { ax: 181, ay: 429, u: SWEATER },
  },
  sweater: {
    f: { ax: 126, ay: 417, u: SWEATER },
    b: { ax: 135, ay: 415, u: SWEATER },
    standF: { ax: 126, ay: 417, u: SWEATER },
    standB: { ax: 135, ay: 415, u: SWEATER },
  },
};
const WALK_FRAMES = 4;

/** 歩く向き。xp は家の x の向き（画面の右下）、yp は y の向き（左下）、xn は左上、yn は右上 */
export type Facing = 'xp' | 'xn' | 'yp' | 'yn';

/** 歩く絵があるキャラか（無ければ、ごろごろ中はソファにいる） */
export function canWalk(a: Avatar): boolean {
  return !!(a.character && WALKS[a.character]);
}

const images = new Map<string, HTMLImageElement>();
const WALK_NAMES = ['stand_f', 'stand_b', ...[0, 1, 2, 3].flatMap((i) => [`walk_f${i}`, `walk_b${i}`])];

function request(id: CharacterId, name: string): HTMLImageElement {
  const key = `${id}/${name}`;
  let img = images.get(key);
  if (!img) {
    img = new Image();
    img.src = characterImage(id, name);
    images.set(key, img);
  }
  return img;
}

/** 歩く絵は全部まとめて読み込み始める（向きが変わった瞬間に絵が無くて消えないように） */
function loadWalkImage(id: CharacterId, name: string): HTMLImageElement | null {
  if (!images.has(`${id}/${name}`)) WALK_NAMES.forEach((n) => request(id, n));
  const img = request(id, name);
  return img.complete && img.naturalWidth > 0 ? img : null;
}

/**
 * 歩いている（frame は 0〜3）か、立ち止まっている（frame が null）姿を描く。(x, y) は足もとの床。
 * 手前向き（xp・yp）は f の絵、奥向き（xn・yn）は b の絵。yp と xn は左右反転
 */
export function drawWalker(ctx: Ctx, x: number, y: number, a: Avatar, facing: Facing, frame: number | null, scale: number) {
  const set = a.character ? WALKS[a.character] : undefined;
  if (!set || !a.character) return;
  const front = facing === 'xp' || facing === 'yp';
  const name = frame === null ? `stand_${front ? 'f' : 'b'}` : `walk_${front ? 'f' : 'b'}${frame % WALK_FRAMES}`;
  const sp = frame === null ? (front ? set.standF : set.standB) : front ? set.f : set.b;
  const img = loadWalkImage(a.character, name);
  if (!img) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  if (facing === 'yp' || facing === 'xn') ctx.scale(-1, 1);
  ctx.scale(sp.u, sp.u);
  ctx.drawImage(img, -sp.ax, -sp.ay);
  ctx.restore();
}
const POSES: AvatarPose[] = ['back', 'work', 'front', 'game', 'tea', 'sleep'];
/**
 * キャラの絵。初めて出てきたときに 6 枚（歩く絵のあるキャラは歩く絵も）まとめて読み込み始める
 * （姿が変わったときに待たないように）
 */
function spriteImage(id: CharacterId, pose: AvatarPose): HTMLImageElement | null {
  if (!images.has(`${id}/${pose}`)) {
    POSES.forEach((p) => request(id, p));
    if (WALKS[id]) WALK_NAMES.forEach((n) => request(id, n));
  }
  const img = request(id, pose);
  return img.complete && img.naturalWidth > 0 ? img : null;
}

/**
 * 絵のキャラを描く。知らないキャラ（新しいキャラを古いアプリで見たとき）は false で、髪型と色のアバターを描く。
 * 絵がまだ読み込み中のときは何も描かない（髪型と色のアバターが一瞬見えないように）
 */
function drawSprite(ctx: Ctx, id: CharacterId, pose: AvatarPose, t: number, scale: number, cover: boolean): boolean {
  const sp = SPRITES[id]?.[pose];
  if (!sp) return false;
  const img = spriteImage(id, pose);
  if (!img) return true;
  ctx.save();
  if (pose === 'sleep') {
    // 頭は枕の上（髪型と色のアバターの頭と同じ場所）。体は掛け布団の中
    const [hx, hy] = isoAt(scale)(0, 0.5, 5);
    ctx.translate(hx, hy - 4);
  }
  if (sp.flip) ctx.scale(-1, 1);
  ctx.scale(sp.u, sp.u);
  ctx.drawImage(img, -sp.ax, -sp.ay);
  ctx.restore();
  if (pose === 'sleep' && cover) sleepCover(ctx, t, scale);
  return true;
}

/**
 * (x, y) は座っている面の中心。scale は 1 で幅 30・高さ 66 くらい。t はアニメーションの時刻（ms）。
 * cover は寝る姿の掛け布団と Zzz（3D の家では布団を家の側で作るので描かない）
 */
export function drawCharacter(ctx: Ctx, x: number, y: number, a: Avatar, pose: AvatarPose, scale: number, t: number, cover = true) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  if (a.character && drawSprite(ctx, a.character, pose, t, scale, cover)) {
    ctx.restore();
    return;
  }
  ctx.lineJoin = 'round';
  // 人ごとにまばたき・ペンの動きの位相をずらす
  const offset = [...(a.hairColor + a.outfitColor)].reduce((n, ch) => n + ch.charCodeAt(0) * 37, 0) % 4000;
  if (pose === 'front') front(ctx, a, t + offset, 'phone');
  else if (pose === 'game' || pose === 'tea') front(ctx, a, t + offset, pose);
  else if (pose === 'sleep') sleep(ctx, a, t + offset, scale, cover);
  else back(ctx, a, t + offset, pose === 'work');
  ctx.restore();
}
