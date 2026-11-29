import { useEffect, useRef, useState } from 'react';
import { drawComments, type CommentScheduler } from './comments';
import {
  drawBackdrop,
  drawLighting,
  drawRoom,
  drawSeat,
  drawSeatLabels,
  effectiveStatus,
  EMPTY_SEAT,
  roomSize,
  seatPosition,
  type Seat,
} from './draw';

const FPS = 12;
/** 部屋と画面の端・上下の UI の板とのすき間（CSS ピクセル） */
const MARGIN = 12;

interface Props {
  seats: Seat[];
  /** 部屋を流れるコメント（無ければ流さない） */
  comments?: CommentScheduler;
  /** 上下の UI の板の高さ（CSS ピクセル）。部屋はこの間の真ん中に置く */
  insetTop: number;
  insetBottom: number;
}

/**
 * 画面全体に描く家（いまは「空と水のテラス」の部屋）。
 * 部屋は上下の UI の板と重ならない範囲で、実ピクセルの整数倍に拡大して真ん中に置く。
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

    const render = () => {
      const list = seatsRef.current;
      const dpr = window.devicePixelRatio || 1;
      const cw = Math.round(size.w * dpr);
      const ch = Math.round(size.h * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }

      const nowMs = Date.now();
      const now = new Date(nowMs);
      const t = performance.now() - t0;

      // 画面全体の背景
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.imageSmoothingEnabled = false;
      drawBackdrop(ctx, cw, ch, now);

      // 部屋を置く場所：上下の板の間。にじまないよう、実ピクセルで整数倍に拡大する
      const { width, height } = roomSize(list.length);
      const top = (insetTop + MARGIN) * dpr;
      const availW = cw - 2 * MARGIN * dpr;
      const availH = ch - top - (insetBottom + MARGIN) * dpr;
      const scale = Math.max(1, Math.floor(Math.min(availW / width, availH / height)));
      const ox = Math.floor((cw - width * scale) / 2);
      const oy = Math.max(0, Math.floor(top + (availH - height * scale) / 2));

      // 部屋の下に落ちる影（浮かんでいるように見せる）
      ctx.fillStyle = 'rgba(0,0,20,0.18)';
      ctx.fillRect(ox + 2 * scale, oy + height * scale, width * scale - 4 * scale, 2 * scale);

      ctx.save();
      ctx.setTransform(scale, 0, 0, scale, ox, oy);
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.clip();

      // 席数より人数が少ないときは空席を出す（席は最低 2 つ）
      const seats: Seat[] = [...list];
      while (seats.length < 2) seats.push({ uid: EMPTY_SEAT, presence: undefined, isMe: false });
      const positions = seats.map((_, i) => seatPosition(i, seats.length, width));

      drawRoom(ctx, width, height, now, t);
      seats.forEach((seat, i) => drawSeat(ctx, positions[i].cx, positions[i].deskY, seat, nowMs, t));
      const lit = seats.flatMap((seat, i) => (effectiveStatus(seat.presence, nowMs) === 'studying' ? [positions[i].cx] : []));
      drawLighting(ctx, width, height, now, lit);
      // コメントと看板は、夜でも読めるよう暗さをかけた後に描く
      if (commentsRef.current) drawComments(ctx, commentsRef.current, width, nowMs, scale);
      seats.forEach((seat, i) => drawSeatLabels(ctx, positions[i].cx, positions[i].deskY, seat, nowMs, t));
      ctx.restore();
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
