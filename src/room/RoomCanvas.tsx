import { useEffect, useRef, useState } from 'react';
import { categoryColor } from '../lib/color';
import type { Avatar, PresenceStatus } from '../types';
import { drawCharacter, type AvatarPose } from './avatar';
import { drawComments, type CommentScheduler } from './comments';
import { dayPhase, deskSetOf, effectiveStatus, shortDuration, studiedSec, type Seat } from './draw';
import {
  DEFAULT_DESKS,
  DESK_SEATS,
  drawAnimated,
  drawBackdrop,
  drawHouseLayer,
  HOUSE_BOUNDS,
  Iso,
  LABEL_OFFSET,
  sofaSeats,
  type DeskLook,
  type HouseLayer,
  type HouseLook,
  type Light,
} from './forest';

const FPS = 12;
/** 家と、画面の端・上下の UI の板とのすき間（CSS ピクセル） */
const MARGIN = 12;
/** アバターの大きさ（家の単位） */
const AVATAR_SCALE = 0.62;
/** 吹き出しと名前の看板は家より少し大きく描く */
const LABEL_SCALE = 1.15;
const ME_COLOR = '#f0643a';
const FONT = '"Hiragino Kaku Gothic ProN", "Noto Sans JP", "Meiryo", sans-serif';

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
  place: 'desk' | 'sofa';
  at: [number, number, number];
  pose: AvatarPose;
}

/**
 * 状態から居場所を決める（仕様 10.3）。
 * 勉強中 → 勉強部屋の自分の机（席の順番で机が決まる） / 休憩中・開いているだけ → ソファでスマホ（2 人なら並ぶ）。
 * オフライン（寝室で寝ている）はポーズができるまで家には出さない。
 */
export function placeOccupants(seats: Seat[], now: number): Occupant[] {
  const list: Occupant[] = [];
  const sofa: { seat: Seat; avatar: Avatar; status: PresenceStatus }[] = [];
  seats.slice(0, DESK_SEATS.length).forEach((seat, i) => {
    const p = seat.presence;
    if (!p?.avatar) return;
    const status = effectiveStatus(p, now);
    if (status === 'studying') list.push({ seat, avatar: p.avatar, status, place: 'desk', at: DESK_SEATS[i], pose: 'back' });
    else if (status === 'break' || status === 'away') sofa.push({ seat, avatar: p.avatar, status });
  });
  const spots = sofaSeats(sofa.length);
  sofa.forEach((o, i) => list.push({ ...o, place: 'sofa', at: spots[i], pose: 'front' }));
  return list;
}

/** 机の色はその席の人の設定（机と椅子の組み合わせ）。勉強中だけライトと画面が灯る */
function deskLooks(seats: Seat[], now: number): [DeskLook, DeskLook] {
  return DEFAULT_DESKS.map((def, i) => {
    const p = seats[i]?.presence;
    if (!p?.avatar) return def;
    const set = deskSetOf(p.avatar);
    return { top: set.top, legs: def.legs, chair: set.chair, arm: set.arm, lit: effectiveStatus(p, now) === 'studying' };
  }) as [DeskLook, DeskLook];
}

type BubbleAlign = 'center' | 'left' | 'right';

/** 同じ場所（机どうし・ソファ）に 2 人いたら、左の人の吹き出しは左へ、右の人は右へ伸ばす */
function bubbleAligns(occupants: Occupant[]): BubbleAlign[] {
  return occupants.map((o) => {
    const others = occupants.filter((x) => x !== o && x.place === o.place);
    if (others.length === 0) return 'center';
    return others.every((x) => x.at[0] > o.at[0]) ? 'left' : 'right';
  });
}

interface Layers {
  key: string;
  /** 背景（空）と家の奥。画面全体の大きさ */
  back: HTMLCanvasElement;
  /** 家の手前の 2 枚は、家のまわりだけの大きさ（at の位置に写す） */
  mid: HTMLCanvasElement;
  front: HTMLCanvasElement;
  at: [number, number];
  lights: Light[];
  bulbs: Iso['bulbs'];
}

/** 家の手前の部分が入る範囲（拡大前の単位・P の原点からのずれ）。木の葉と浮島の分だけ広めにとる */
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
  backdrop: HTMLCanvasElement,
): Omit<Layers, 'key'> {
  const lights: Light[] = [];
  const bulbs: Iso['bulbs'] = [];
  const x0 = Math.max(0, Math.floor((ox + LAYER_RECT.left) * k));
  const y0 = Math.max(0, Math.floor((oy + LAYER_RECT.top) * k));
  const x1 = Math.min(cw, Math.ceil((ox + LAYER_RECT.right) * k));
  const y1 = Math.min(ch, Math.ceil((oy + LAYER_RECT.bottom) * k));
  const make = (layer: HouseLayer, full: boolean) => {
    const c = document.createElement('canvas');
    c.width = full ? cw : Math.max(1, x1 - x0);
    c.height = full ? ch : Math.max(1, y1 - y0);
    const g = c.getContext('2d')!;
    if (full) g.drawImage(backdrop, 0, 0, cw, ch);
    g.setTransform(k, 0, 0, k, full ? 0 : -x0, full ? 0 : -y0);
    const iso = new Iso(g, ox, oy, look.phase === 'night');
    drawHouseLayer(iso, layer, look);
    lights.push(...iso.lights);
    bulbs.push(...iso.bulbs);
    return c;
  };
  return { back: make('back', true), mid: make('mid', false), front: make('front', false), at: [x0, y0], lights, bulbs };
}

function glowAt(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: string, a: number) {
  const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
  gr.addColorStop(0, `rgba(${rgb},${a})`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = gr;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

/**
 * 頭上の吹き出し（分野の色の四角 ＋ 文字）。画面の解像度でくっきり描く。
 * align は吹き出しを伸ばす向き（同じ場所に 2 人いるとき、左の人は左へ・右の人は右へ伸ばして重ならないようにする）
 */
function bubble(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, dot: string, k: number, align: BubbleAlign) {
  ctx.font = `bold ${5.5 * k}px ${FONT}`;
  const w = ctx.measureText(text).width + 12 * k;
  const h = 10 * k;
  const bx = Math.round(align === 'center' ? x - w / 2 : align === 'left' ? x - w + 6 * k : x - 6 * k);
  const by = Math.round(y - h - 3 * k);
  ctx.fillStyle = 'rgba(20,40,100,0.2)';
  ctx.fillRect(bx + k, by + k, w, h);
  ctx.fillStyle = '#fff';
  ctx.fillRect(bx, by, w, h);
  ctx.fillRect(x - k, by + h, 2 * k, 2 * k);
  ctx.fillStyle = dot;
  ctx.fillRect(bx + 3 * k, by + h / 2 - 1.5 * k, 3 * k, 3 * k);
  ctx.fillStyle = '#1f3a78';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(text, bx + 8 * k, by + h / 2 + 0.5 * k);
}

/** 名前の看板。自分は朱色 */
function nameTag(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, me: boolean, k: number) {
  ctx.font = `bold ${4.5 * k}px ${FONT}`;
  const w = ctx.measureText(text).width + 6 * k;
  const h = 7 * k;
  const bx = Math.round(x - w / 2);
  ctx.fillStyle = me ? ME_COLOR : '#e2cca2';
  ctx.fillRect(bx, y, w, h);
  ctx.fillStyle = me ? '#fff' : '#4a3420';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y + h / 2 + 0.3 * k);
}

function bubbleOf(o: Occupant, now: number): [string, string] {
  const p = o.seat.presence!;
  if (o.status === 'studying') return [`${p.category ?? '勉強'} ${shortDuration(studiedSec(p, now))}`, categoryColor(p.category ?? '')];
  if (o.status === 'break') return [`休憩中 ${shortDuration(studiedSec(p, now))}`, '#d9a43a'];
  return ['ごろごろ中', '#9a7ad6'];
}

/**
 * 画面全体に描く家（シェアハウス「森の樹上ハウス」）。
 * 家は上下の UI の板の間に収まる大きさで真ん中に置く（木の葉と浮島は板の下にはみ出してよい）。
 * 12fps で描き、タブが見えていないときは止める（仕様 7. パフォーマンス）。
 */
export function RoomCanvas({ seats, comments, insetTop, insetBottom }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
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
    if (!canvas || size.w === 0 || size.h === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let timer = 0;
    let stopped = false;
    const t0 = performance.now();
    let layers: Layers | null = null;
    let backdrop: { key: string; image: HTMLCanvasElement } | null = null;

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

      // 背景（空と下の景色）と家：時間帯・大きさ・机の見た目が変わったときだけ描き直す
      const look: HouseLook = { phase, desks: deskLooks(list, nowMs) };
      const bgKey = `${phase}|${cw}x${ch}|${k}`;
      const key = `${bgKey}|${JSON.stringify(look.desks)}`;
      if (layers?.key !== key) {
        if (backdrop?.key !== bgKey) backdrop = { key: bgKey, image: drawBackdrop(cw / k, ch / k, phase) };
        layers = { key, ...renderLayers(cw, ch, k, ox, oy, look, backdrop.image) };
      }

      const occupants = placeOccupants(list, nowMs);
      const iso = new Iso(ctx, ox, oy, phase === 'night');
      const drawAvatars = (place: Occupant['place']) => {
        ctx.setTransform(k, 0, 0, k, 0, 0);
        for (const o of occupants) {
          if (o.place !== place) continue;
          const [sx, sy] = iso.P(...o.at);
          drawCharacter(ctx, sx, sy, o.avatar, o.pose, AVATAR_SCALE, t);
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      };
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(layers.back, 0, 0);
      drawAvatars('desk');
      ctx.drawImage(layers.mid, ...layers.at);
      drawAvatars('sofa');
      ctx.drawImage(layers.front, ...layers.at);
      ctx.setTransform(k, 0, 0, k, 0, 0);
      drawAnimated(iso, layers.bulbs, t);
      ctx.setTransform(1, 0, 0, 1, 0, 0);

      // 時間帯の暗さと明かり
      if (phase === 'night') {
        ctx.fillStyle = 'rgba(4,8,34,0.38)';
        ctx.fillRect(0, 0, cw, ch);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (const l of layers.lights) glowAt(ctx, l.x * k, l.y * k, l.r * k, l.rgb, l.a);
        ctx.restore();
      } else if (phase === 'evening') {
        ctx.fillStyle = 'rgba(120,40,60,0.10)';
        ctx.fillRect(0, 0, cw, ch);
      }

      // コメントと吹き出し・看板は、夜でも読めるよう暗さの後に描く
      const kk = k * LABEL_SCALE;
      if (commentsRef.current) {
        ctx.setTransform(kk, 0, 0, kk, 0, (insetTop + 4) * dpr);
        drawComments(ctx, commentsRef.current, cw / kk, nowMs, kk);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      }
      const aligns = bubbleAligns(occupants);
      occupants.forEach((o, i) => {
        const off = LABEL_OFFSET[o.place];
        const [bx, by] = iso.P(o.at[0] + off.bubble[0], o.at[1] + off.bubble[1], o.at[2] + off.bubble[2]);
        const [nx, ny] = iso.P(o.at[0] + off.name[0], o.at[1] + off.name[1], o.at[2] + off.name[2]);
        const [text, dot] = bubbleOf(o, nowMs);
        bubble(ctx, bx * k, by * k, text, dot, kk, aligns[i]);
        nameTag(ctx, nx * k, ny * k, o.seat.presence!.displayName, o.seat.isMe, kk);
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
      <canvas ref={canvasRef} className="house-canvas" role="img" aria-label="家" />
    </div>
  );
}
