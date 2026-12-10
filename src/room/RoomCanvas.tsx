import { useEffect, useRef, useState } from 'react';
import type { Avatar, PresenceStatus } from '../types';
import { canWalk, drawCharacter, drawWalker, type AvatarPose, type Facing } from './avatar';
import { drawComments, type CommentScheduler } from './comments';
import { buildSkyStrip, drawMoon, paintSkyCanvas, SKY_SPEED } from './sky';
import { dayPhase, deskSetOf, effectiveStatus, type Seat } from './draw';
import { bubble, bubbleAligns, bubbleOf, nameTag } from './labels';
import {
  DEFAULT_DESKS,
  DESK_SEATS,
  drawAnimated,
  drawBathSteam,
  drawHouseLayer,
  HOUSE_BOUNDS,
  Iso,
  LABEL_OFFSET,
  bathSpots,
  bedSpots,
  diningSeats,
  sofaSeats,
  type DeskLook,
  type HouseLayer,
  type HouseLook,
  type Light,
} from './forest';
import { wanderAt } from './wander';

const FPS = 12;
/** 家と、画面の端・上下の UI の板とのすき間（CSS ピクセル） */
const MARGIN = 12;
/** アバターの大きさ（家の単位） */
const AVATAR_SCALE = 0.62;
/** 吹き出しと名前の看板は家より少し大きく描く */
const LABEL_SCALE = 1.15;

interface Props {
  seats: Seat[];
  /** 家を流れるコメント（無ければ流さない） */
  comments?: CommentScheduler;
  /** 上下の UI の板の高さ（CSS ピクセル）。家はこの間の真ん中に置く */
  insetTop: number;
  insetBottom: number;
}

/** 家の中のどこに、どの向きで、誰がいるか */
interface Occupant {
  seat: Seat;
  avatar: Avatar;
  status: PresenceStatus;
  place: 'desk' | 'sofa' | 'dining' | 'bed' | 'bath' | 'walk';
  at: [number, number, number];
  pose: AvatarPose;
  /** 歩いている人の向きとコマ（frame が null なら立ち止まっている） */
  walk?: { facing: Facing; frame: number | null };
}

/**
 * 状態から居場所を決める（仕様 10.3）。
 * 勉強中 → 勉強部屋の自分の机（席の順番で机が決まる） / ごろごろ → ソファでくつろぐ（歩く絵のあるキャラは、
 * ときどき家の中を歩き回る。wander.ts） / ゲーム中 → ソファでテレビゲーム
 * （ソファは 2 人なら並ぶ） / 休憩中・ごはん中 → 食卓でお茶（食卓は 2 人なら奥の椅子に並ぶ）
 * / おやすみ中 → 寝室のベッド（2 人なら枕を並べる） / 作業中 → 自分の机でパソコン / お風呂中 → お風呂の扉の前に吹き出しだけ（姿は出さない）。
 * 外出中（オフライン）は家には出さない。
 */
export function placeOccupants(seats: Seat[], now: number): Occupant[] {
  const list: Occupant[] = [];
  const sofa: Omit<Occupant, 'place' | 'at'>[] = [];
  const dining: Omit<Occupant, 'place' | 'at'>[] = [];
  const bed: Omit<Occupant, 'place' | 'at'>[] = [];
  const bath: Omit<Occupant, 'place' | 'at'>[] = [];
  seats.slice(0, DESK_SEATS.length).forEach((seat, i) => {
    const p = seat.presence;
    if (!p?.avatar) return;
    const status = effectiveStatus(p, now);
    const o = { seat, avatar: p.avatar, status };
    if (status === 'studying') list.push({ ...o, place: 'desk', at: DESK_SEATS[i], pose: 'back' });
    else if (status === 'working') list.push({ ...o, place: 'desk', at: DESK_SEATS[i], pose: 'work' });
    else if (status === 'bathing') bath.push({ ...o, pose: 'front' });
    else if (status === 'away') sofa.push({ ...o, pose: 'front' });
    else if (status === 'break') dining.push({ ...o, pose: 'tea' });
    else if (status === 'eating') dining.push({ ...o, pose: 'tea' });
    else if (status === 'gaming') sofa.push({ ...o, pose: 'game' });
    else if (status === 'sleeping') bed.push({ ...o, pose: 'sleep' });
  });
  const spots = sofaSeats(sofa.length);
  sofa.forEach((o, i) => {
    if (o.status === 'away' && canWalk(o.avatar)) {
      const w = wanderAt(o.seat.uid, now, spots[i][0]);
      if (w.mode !== 'sit') {
        list.push({ ...o, place: 'walk', at: w.at, walk: { facing: w.facing, frame: w.frame } });
        return;
      }
    }
    list.push({ ...o, place: 'sofa', at: spots[i] });
  });
  const chairs = diningSeats(dining.length);
  dining.forEach((o, i) => list.push({ ...o, place: 'dining', at: chairs[i] }));
  const doors = bathSpots(bath.length);
  bath.forEach((o, i) => list.push({ ...o, place: 'bath', at: doors[i] }));
  const pillows = bedSpots(bed.length);
  bed.forEach((o, i) => list.push({ ...o, place: 'bed', at: pillows[i] }));
  return list;
}

/** 机の色はその席の人の設定（机と椅子の組み合わせ）。勉強中だけライトと画面が灯る */
function deskLooks(seats: Seat[], now: number): [DeskLook, DeskLook] {
  return DEFAULT_DESKS.map((def, i) => {
    const p = seats[i]?.presence;
    if (!p?.avatar) return def;
    const set = deskSetOf(p.avatar);
    const status = effectiveStatus(p, now);
    return { top: set.top, legs: def.legs, chair: set.chair, arm: set.arm, lit: status === 'studying', screen: status === 'working' };
  }) as [DeskLook, DeskLook];
}

interface Layers {
  key: string;
  /** 家の奥・途中・手前の 3 枚。家のまわりだけの大きさ（at の位置に写す） */
  back: HTMLCanvasElement;
  mid: HTMLCanvasElement;
  front: HTMLCanvasElement;
  at: [number, number];
  lights: Light[];
  bulbs: Iso['bulbs'];
}

/** 家が入る範囲（拡大前の単位・P の原点からのずれ）。木の葉と浮島の分だけ広めにとる */
const LAYER_RECT = { left: -140, right: 160, top: -190, bottom: 150 };

/**
 * 動かない部分を 3 枚の画像に描いておく。見た目（時間帯・大きさ・机）が変わったときだけ描き直す。
 * 毎フレームはこの 3 枚を写し、その間にアバターを描くだけにする（仕様 10.5「ずっと開いていても軽く」）
 */
function renderLayers(
  cw: number,
  ch: number,
  k: number,
  ox: number,
  oy: number,
  look: HouseLook,
): Omit<Layers, 'key'> {
  const lights: Light[] = [];
  const bulbs: Iso['bulbs'] = [];
  const x0 = Math.max(0, Math.floor((ox + LAYER_RECT.left) * k));
  const y0 = Math.max(0, Math.floor((oy + LAYER_RECT.top) * k));
  const x1 = Math.min(cw, Math.ceil((ox + LAYER_RECT.right) * k));
  const y1 = Math.min(ch, Math.ceil((oy + LAYER_RECT.bottom) * k));
  const make = (layer: HouseLayer) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, x1 - x0);
    c.height = Math.max(1, y1 - y0);
    const g = c.getContext('2d')!;
    g.setTransform(k, 0, 0, k, -x0, -y0);
    const iso = new Iso(g, ox, oy, look.phase === 'night');
    drawHouseLayer(iso, layer, look);
    lights.push(...iso.lights);
    bulbs.push(...iso.bulbs);
    return c;
  };
  return { back: make('back'), mid: make('mid'), front: make('front'), at: [x0, y0], lights, bulbs };
}

function glowAt(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: string, a: number) {
  const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, `rgba(${rgb},${a})`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = gr;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

/**
 * 画面全体に描く家（シェアハウス「森の樹上ハウス」）。
 * 家は上下の UI の板の間に収まる大きさで真ん中に置く（木の葉と浮島は板の下にはみ出してよい）。
 * 12fps で描き、タブが見えていないときは止める（仕様 7. パフォーマンス）。
 */
export function RoomCanvas({ seats, comments, insetTop, insetBottom }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const skyRef = useRef<HTMLCanvasElement>(null);
  const seatsRef = useRef(seats);
  seatsRef.current = seats;
  const commentsRef = useRef(comments);
  commentsRef.current = comments;
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const skyCanvas = skyRef.current;
    if (!canvas || !skyCanvas || size.w === 0 || size.h === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let timer = 0;
    let stopped = false;
    const t0 = performance.now();
    let layers: Layers | null = null;
    /** 空の canvas に描いてある帯（時間帯と大きさ） */
    let skyKey = '';
    /** 空の canvas を最後にずらした量（雲が 1 ドット動いたときだけ CSS を書き換える） */
    let skyShift = '';

    const render = () => {
      const dpr = window.devicePixelRatio || 1;
      const cw = Math.round(size.w * dpr);
      const ch = Math.round(size.h * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      const nowMs = Date.now();
      const t = performance.now() - t0;
      const phase = dayPhase(new Date(nowMs));
      const list = seatsRef.current;

      // 家の大きさと位置：上下の板の間に収める
      const B = HOUSE_BOUNDS;
      const top = (insetTop + MARGIN) * dpr;
      const bottom = ch - (insetBottom + MARGIN) * dpr;
      const k = Math.max(0.5, Math.min((cw - 2 * MARGIN * dpr) / (B.right - B.left), (bottom - top) / (B.bottom - B.top)));
      const ox = cw / 2 / k - (B.left + B.right) / 2;
      const oy = (top + bottom) / 2 / k - (B.top + B.bottom) / 2;

      // 空（家の下の canvas）：網点の入道雲が右から左へ流れる。
      // 帯は時間帯と大きさが変わったときだけ描き、流れは CSS の transform でずらすだけにする
      const dot = Math.max(2, Math.round(k));
      const skyW = Math.ceil(cw / dot);
      const skyH = Math.ceil(ch / dot);
      const stripW = Math.max(640, skyW * 2);
      const key0 = `${phase}|${skyW}x${skyH}|${dot}|${dpr}`;
      if (skyKey !== key0) {
        paintSkyCanvas(skyCanvas, buildSkyStrip(stripW, skyH, phase), skyW);
        skyCanvas.style.width = `${(skyCanvas.width * dot) / dpr}px`;
        skyCanvas.style.height = `${(skyH * dot) / dpr}px`;
        skyKey = key0;
        skyShift = '';
      }
      const shift = `translateX(${-((Math.floor(t * SKY_SPEED) % stripW) * dot) / dpr}px)`;
      if (skyShift !== shift) {
        skyCanvas.style.transform = shift;
        skyShift = shift;
      }

      // 家：時間帯・大きさ・机の見た目が変わったときだけ描き直す
      const occupants = placeOccupants(list, nowMs);
      const bathing = occupants.some((o) => o.place === 'bath');
      const tv = occupants.some((o) => o.status === 'gaming');
      const look: HouseLook = { phase, desks: deskLooks(list, nowMs), bath: bathing, tv };
      const key = `${phase}|${cw}x${ch}|${k}|${JSON.stringify(look.desks)}|${bathing}|${tv}`;
      if (layers?.key !== key) layers = { key, ...renderLayers(cw, ch, k, ox, oy, look) };

      const iso = new Iso(ctx, ox, oy, phase === 'night');
      const drawAvatars = (...places: Occupant['place'][]) => {
        ctx.setTransform(k, 0, 0, k, 0, 0);
        for (const o of occupants) {
          if (!places.includes(o.place)) continue;
          const [sx, sy] = iso.P(...o.at);
          drawCharacter(ctx, sx, sy, o.avatar, o.pose, AVATAR_SCALE, t);
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      };
      /** 歩いている人は、ソファと食卓の人の後・手前の家具の前に、奥の人から描く */
      const drawWalkers = () => {
        ctx.setTransform(k, 0, 0, k, 0, 0);
        occupants
          .filter((o) => o.place === 'walk' && o.walk)
          .sort((a, b) => a.at[0] + a.at[1] - (b.at[0] + b.at[1]))
          .forEach((o) => {
            const [sx, sy] = iso.P(...o.at);
            drawWalker(ctx, sx, sy, o.avatar, o.walk!.facing, o.walk!.frame, AVATAR_SCALE);
          });
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      };
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      ctx.drawImage(layers.back, ...layers.at);
      drawAvatars('desk', 'bed');
      ctx.drawImage(layers.mid, ...layers.at);
      drawAvatars('sofa', 'dining');
      drawWalkers();
      ctx.drawImage(layers.front, ...layers.at);
      ctx.setTransform(k, 0, 0, k, 0, 0);
      drawAnimated(iso, layers.bulbs, t);
      if (bathing) drawBathSteam(iso, t);
      ctx.setTransform(1, 0, 0, 1, 0, 0);

      // 時間帯の暗さと明かり。暗さは家とアバターにだけかける（空はもう時間帯の色）
      if (phase !== 'day') {
        ctx.save();
        ctx.globalCompositeOperation = 'source-atop';
        ctx.fillStyle = phase === 'night' ? 'rgba(4,8,34,0.38)' : 'rgba(120,40,60,0.10)';
        ctx.fillRect(0, 0, cw, ch);
        ctx.restore();
      }
      if (phase === 'night') {
        drawMoon(ctx, cw, ch, dot);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (const l of layers.lights) glowAt(ctx, l.x * k, l.y * k, l.r * k, l.rgb, l.a);
        ctx.restore();
      }

      // コメントと吹き出し・看板は、夜でも読めるよう暗さの後に描く
      const kk = k * LABEL_SCALE;
      if (commentsRef.current) {
        ctx.setTransform(kk, 0, 0, kk, 0, (insetTop + 4) * dpr);
        drawComments(ctx, commentsRef.current, cw / kk, nowMs, kk);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      }
      const aligns = bubbleAligns(occupants.map((o) => ({ place: o.place, x: o.at[0] })));
      occupants.forEach((o, i) => {
        const off = LABEL_OFFSET[o.place];
        const [bx, by] = iso.P(o.at[0] + off.bubble[0], o.at[1] + off.bubble[1], o.at[2] + off.bubble[2]);
        const [nx, ny] = iso.P(o.at[0] + off.name[0], o.at[1] + off.name[1], o.at[2] + off.name[2]);
        const [text, dot] = bubbleOf(o.seat.presence!, o.status, nowMs);
        bubble(ctx, bx * k, by * k, text, dot, kk, aligns[i]);
        nameTag(ctx, nx * k, ny * k, o.seat.presence!.displayName, o.seat.isMe, kk, o.place === 'desk' ? 'center' : aligns[i]);
      });
    };

    const loop = () => {
      if (stopped) return;
      if (document.visibilityState === 'visible') render();
      timer = window.setTimeout(loop, 1000 / FPS);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') render();
    };
    document.addEventListener('visibilitychange', onVisibility);
    loop();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [size, insetTop, insetBottom]);

  return (
    <div ref={wrapRef} className="house-canvas-wrap">
      <canvas ref={skyRef} className="house-sky" aria-hidden="true" />
      <canvas ref={canvasRef} className="house-canvas" role="img" aria-label="家" />
    </div>
  );
}
