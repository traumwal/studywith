import { useEffect, useRef, useState } from 'react';
import type { Avatar, PresenceStatus, RoomTheme } from '../types';
import { canWalk, drawCharacter, drawWalker, type AvatarPose, type Facing } from './avatar';
import { drawComments, type CommentScheduler } from './comments';
import { dayPhase, deskSetOf, effectiveStatus, type Seat } from './draw';
import type { DeskState, Figure, Layout, Scene3D, Vec3 } from './scene3d';
import { bubble, bubbleAligns, bubbleOf, nameTag } from './labels';
import { RoomCanvas } from './RoomCanvas';
import { buildSkyStrip, drawMoon, paintSkyCanvas, SKY_SPEED } from './sky';

/** アニメーション（キャラの絵・猫・明かり）は 12fps。回している間だけは毎フレーム描く（仕様 7. パフォーマンス） */
const FPS = 12;

interface Props {
  seats: Seat[];
  comments?: CommentScheduler;
  /** 上下の UI の板の高さ（CSS ピクセル）。家はこの間の真ん中に置く */
  insetTop: number;
  insetBottom: number;
  /** 部屋のテーマ（無ければシェアハウス） */
  theme?: RoomTheme;
}

type Place = 'desk' | 'sofa' | 'dining' | 'bed' | 'bath' | 'walk';

/** 家の中のどこに、どの姿で、誰がいるか */
interface Occupant {
  seat: Seat;
  avatar: Avatar;
  status: PresenceStatus;
  place: Place;
  pose: AvatarPose;
  at: Vec3;
  /** 絵を左右反転するか（机は奥の左を、ソファはテレビのある右を向くように） */
  flip: boolean;
  /** 自分の部屋（机・ベッド）の番号 */
  room: number;
  /** 歩いている人：進む向き（家の x, z）とコマ（null は立ち止まっている）。facing は画面の上での向き */
  walk?: { dir: [number, number]; frame: number | null; facing: Facing };
}

/**
 * 状態から居場所を決める（仕様 10.3）。2 階の個室は席の順番で決まる（左が 1 人目、右が 2 人目）。
 * 勉強中・作業中 → 自分の部屋の机 / 寝る → 自分の部屋のベッド / ごろごろ・ゲーム → 1 階のソファ
 * / 休憩・ごはん → 1 階の食卓 / お風呂 → お風呂の扉に吹き出しだけ（姿は出さない）。外出中は家に出さない。
 * ごろごろ中の歩く絵のあるキャラは、ときどき家の中を歩き回る（階段を上って 2 階やバルコニーにも行く。wander.ts）
 */
function placeOccupants(L: Layout, seats: Seat[], now: number): Occupant[] {
  const list: Occupant[] = [];
  const sofa: Omit<Occupant, 'at' | 'place' | 'flip'>[] = [];
  const dining: Omit<Occupant, 'at' | 'place' | 'flip'>[] = [];
  seats.slice(0, L.desks.length).forEach((seat, room) => {
    const p = seat.presence;
    if (!p?.avatar) return;
    const status = effectiveStatus(p, now);
    const o = { seat, avatar: p.avatar, status, room };
    if (status === 'studying') list.push({ ...o, place: 'desk', pose: 'back', at: L.desks[room], flip: true });
    else if (status === 'working') list.push({ ...o, place: 'desk', pose: 'work', at: L.desks[room], flip: true });
    else if (status === 'sleeping') list.push({ ...o, place: 'bed', pose: 'sleep', at: L.pillows[room], flip: L.sleepFlip?.[room] ?? false });
    else if (status === 'bathing') list.push({ ...o, place: 'bath', pose: 'front', at: L.bathDoor, flip: false });
    else if (status === 'away') sofa.push({ ...o, pose: 'front' });
    else if (status === 'gaming') sofa.push({ ...o, pose: 'game' });
    else if (status === 'break') dining.push({ ...o, pose: 'tea' });
    else if (status === 'eating') dining.push({ ...o, pose: 'tea' });
  });
  const spots = L.sofa(sofa.length);
  sofa.forEach((o, i) => {
    if (o.status === 'away' && canWalk(o.avatar)) {
      const w = L.wander(o.seat.uid, now, spots[i].at);
      if (w.mode !== 'sit') {
        list.push({ ...o, place: 'walk', at: w.at, flip: false, walk: { dir: w.dir, frame: w.frame, facing: 'xp' } });
        return;
      }
    }
    list.push({ ...o, place: 'sofa', at: spots[i].at, flip: spots[i].flip });
  });
  const chairs = L.dining(dining.length);
  dining.forEach((o, i) => list.push({ ...o, place: 'dining', at: chairs[i].at, flip: chairs[i].flip }));
  return list;
}

function deskStates(seats: Seat[], now: number): DeskState[] {
  return [0, 1].map((i) => {
    const p = seats[i]?.presence;
    if (!p?.avatar) return { top: null, chair: null, lamp: false, screen: false };
    const set = deskSetOf(p.avatar);
    const status = effectiveStatus(p, now);
    return { top: set.top, chair: set.chair, lamp: status === 'studying', screen: status === 'working' };
  });
}

// キャラの絵を描く canvas（アバターの単位で幅 60・上 56・下 24。原点は座面の中心、寝る姿は枕）
const SPRITE_PX = 4;
const SPRITE_W = 60;
const SPRITE_UP = 56;
const SPRITE_DOWN = 24;
/** アバターの 1 単位が家の何単位か */
const WORLD_PER_UNIT = 0.046;
/** 2D の家と同じ比率で描く（寝る姿の頭の位置が 2D の家の単位で決まっているため） */
const AVATAR_SCALE = 0.62;
/** 歩いている姿の大きさ（座っている姿に対して） */
const WALKER_SCALE = 0.8;

function drawFigure(canvas: HTMLCanvasElement, o: Occupant, t: number) {
  const w = SPRITE_W * SPRITE_PX;
  const h = (SPRITE_UP + SPRITE_DOWN) * SPRITE_PX;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const g = canvas.getContext('2d')!;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  g.translate(w / 2, SPRITE_UP * SPRITE_PX);
  if (o.flip) g.scale(-1, 1);
  g.scale(SPRITE_PX / AVATAR_SCALE, SPRITE_PX / AVATAR_SCALE);
  // 歩いている人は足もとが原点（立っている絵）
  // 立つと座っている姿より背が高く、扉や家具より大きく見えるので少し小さくする
  if (o.walk) drawWalker(g, 0, 0, o.avatar, o.walk.facing, o.walk.frame, AVATAR_SCALE * WALKER_SCALE);
  else drawCharacter(g, 0, 0, o.avatar, o.pose, AVATAR_SCALE, t, false);
}

function drawZzz(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, k: number) {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 3; i++) {
    const s = (((t / 2400 + i / 3) % 1) + 1) % 1;
    ctx.globalAlpha = s < 0.15 ? s / 0.15 : 1 - (s - 0.15) / 0.85;
    ctx.font = `bold ${(4 + s * 3) * k}px sans-serif`;
    ctx.fillStyle = '#3a5ab0';
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = k * 0.8;
    const zx = x + s * 7 * k;
    const zy = y - s * 9 * k;
    ctx.strokeText('z', zx, zy);
    ctx.fillText('z', zx, zy);
  }
  ctx.restore();
}

/** お風呂の扉の上にのぼる湯気 */
function drawSteam(ctx: CanvasRenderingContext2D, x: number, y: number, t: number, k: number) {
  ctx.save();
  for (let i = 0; i < 4; i++) {
    const s = (((t / 2600 + i / 4) % 1) + 1) % 1;
    ctx.globalAlpha = (1 - s) * 0.7;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x + Math.sin(s * 6 + i * 2) * 2.5 * k + (i - 1.5) * 2.4 * k, y - s * 10 * k, (1.6 + s * 2.4) * k, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * 画面全体に描く 3D の家。ドラッグで回転、ホイール・ピンチでズーム。
 * WebGL が使えないときは 2D の家（RoomCanvas）を出す。
 */
export function House3DCanvas(props: Props) {
  const { seats, comments, insetTop, insetBottom } = props;
  const theme: RoomTheme = props.theme ?? 'house';
  const wrapRef = useRef<HTMLDivElement>(null);
  const glRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const skyRef = useRef<HTMLCanvasElement>(null);
  const moonRef = useRef<HTMLCanvasElement>(null);
  const seatsRef = useRef(seats);
  seatsRef.current = seats;
  const commentsRef = useRef(comments);
  commentsRef.current = comments;
  const insetsRef = useRef({ top: insetTop, bottom: insetBottom });
  insetsRef.current = { top: insetTop, bottom: insetBottom };
  const resizeRef = useRef<() => void>(() => {});
  const [failed, setFailed] = useState(false);

  useEffect(() => resizeRef.current(), [insetTop, insetBottom]);

  // 空：2D の家と同じ、網点のグラデーションと網点の入道雲（sky.ts）。家の後ろに敷き、雲は右から左へ流れる。
  // 帯は時間帯と大きさが変わったときだけ描き、流れは CSS の transform でずらすだけ。月は流れないので別の canvas に描く。
  // 3D の家を読み込む前から出しておく
  useEffect(() => {
    const wrap = wrapRef.current;
    const sky = skyRef.current;
    const moon = moonRef.current;
    if (!wrap || !sky || !moon || failed || theme !== 'house') return;
    let timer = 0;
    let stopped = false;
    let key = '';
    let shift = '';
    let stripW = 0;
    let dot = 2;
    const t0 = performance.now();
    const paint = () => {
      const dpr = window.devicePixelRatio || 1;
      const cw = Math.round(wrap.clientWidth * dpr);
      const ch = Math.round(wrap.clientHeight * dpr);
      if (cw === 0 || ch === 0) return;
      const phase = dayPhase(new Date());
      // 1 ドットの大きさは 2D の家とだいたい同じにする（家が画面に収まる倍率）
      dot = Math.max(2, Math.round(Math.min(cw / 276, ch / 260)));
      const skyW = Math.ceil(cw / dot);
      const skyH = Math.ceil(ch / dot);
      const k = `${phase}|${skyW}x${skyH}|${dot}|${dpr}`;
      if (key !== k) {
        stripW = Math.max(640, skyW * 2);
        paintSkyCanvas(sky, buildSkyStrip(stripW, skyH, phase), skyW);
        sky.style.width = `${(sky.width * dot) / dpr}px`;
        sky.style.height = `${(skyH * dot) / dpr}px`;
        moon.width = cw;
        moon.height = ch;
        const g = moon.getContext('2d');
        if (g) {
          g.clearRect(0, 0, cw, ch);
          if (phase === 'night') drawMoon(g, cw, ch, dot);
        }
        key = k;
        shift = '';
      }
      const s = `translateX(${-((Math.floor((performance.now() - t0) * SKY_SPEED) % stripW) * dot) / dpr}px)`;
      if (shift !== s) {
        sky.style.transform = s;
        shift = s;
      }
    };
    const loop = () => {
      if (stopped) return;
      if (document.visibilityState === 'visible') paint();
      timer = window.setTimeout(loop, 1000 / FPS);
    };
    const ro = new ResizeObserver(paint);
    ro.observe(wrap);
    loop();
    return () => {
      stopped = true;
      clearTimeout(timer);
      ro.disconnect();
    };
  }, [failed, theme]);

  useEffect(() => {
    const wrap = wrapRef.current;
    const gl = glRef.current;
    const overlay = overlayRef.current;
    if (!wrap || !gl || !overlay || failed) return;
    let disposed = false;
    let house: Scene3D | null = null;
    let raf = 0;
    let ro: ResizeObserver | null = null;
    const figureCanvases = new Map<string, HTMLCanvasElement>();

    // 部屋のテーマごとに、形と座る場所を読み込む（three.js ごと別のチャンク）
    (theme === 'moon' ? import('./moon3d') : import('./house3d'))
      .then((P) => {
        if (disposed) return;
        try {
          house = P.createScene(gl);
        } catch (e) {
          console.error(e);
          setFailed(true);
          return;
        }
        const h3 = house;
        const ctx = overlay.getContext('2d')!;
        let size = { w: 0, h: 0 };
        let occupants: Occupant[] = [];
        let needRender = true;
        let last = -Infinity;
        const t0 = performance.now();
        const resize = () => {
          size = { w: wrap.clientWidth, h: wrap.clientHeight };
          if (size.w === 0 || size.h === 0) return;
          const dpr = window.devicePixelRatio || 1;
          overlay.width = Math.round(size.w * dpr);
          overlay.height = Math.round(size.h * dpr);
          h3.resize(size.w, size.h, insetsRef.current.top, insetsRef.current.bottom);
          needRender = true;
        };
        resizeRef.current = resize;
        ro = new ResizeObserver(resize);
        ro.observe(wrap);


        /** 12fps ごと：人の居場所・机・時間帯・キャラの絵を更新する */
        const step = (nowMs: number, t: number) => {
          const list = seatsRef.current;
          h3.setPhase(dayPhase(new Date(nowMs)));
          occupants = placeOccupants(P.LAYOUT, list, nowMs);
          // 歩く絵の向きは、画面の上で進む向きから決める（手前へ進めば手前向き、左へ進めば左右反転）。カメラを回しても合うように
          for (const o of occupants) {
            if (!o.walk) continue;
            const [dx, dz] = o.walk.dir;
            const n = Math.hypot(dx, dz) || 1;
            const a = h3.project(o.at, size.w, size.h);
            const b = h3.project([o.at[0] + (dx / n) * 0.5, o.at[1], o.at[2] + (dz / n) * 0.5], size.w, size.h);
            if (!a || !b) continue;
            const front = b[1] >= a[1];
            const left = b[0] < a[0];
            o.walk.facing = front ? (left ? 'yp' : 'xp') : left ? 'xn' : 'yn';
          }
          h3.setDesks(deskStates(list, nowMs));
          h3.setTv(occupants.some((o) => o.status === 'gaming'));
          h3.setSleepers([0, 1].map((i) => occupants.some((o) => o.place === 'bed' && o.room === i)));
          const figures: Figure[] = [];
          const shown = new Set<string>();
          for (const o of occupants) {
            if (o.place === 'bath') continue;
            const key = o.seat.uid;
            shown.add(key);
            let c = figureCanvases.get(key);
            if (!c) {
              c = document.createElement('canvas');
              figureCanvases.set(key, c);
            }
            drawFigure(c, o, t);
            figures.push({
              key,
              canvas: c,
              at: o.at,
              center: [0.5, SPRITE_DOWN / (SPRITE_UP + SPRITE_DOWN)],
              size: [SPRITE_W * WORLD_PER_UNIT, (SPRITE_UP + SPRITE_DOWN) * WORLD_PER_UNIT],
            });
          }
          for (const key of figureCanvases.keys()) if (!shown.has(key)) figureCanvases.delete(key);
          h3.syncFigures(figures, true);
        };

        /** 家の上に重ねる文字：コメント・吹き出し・名前・Zzz・湯気 */
        const drawOverlay = (nowMs: number, t: number) => {
          const dpr = window.devicePixelRatio || 1;
          const { w, h } = size;
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, overlay.width, overlay.height);
          const kk = dpr * Math.max(1.9, Math.min(2.4, w / 420));
          const anchors = occupants.map((o) => {
            const head: Vec3 =
              o.place === 'bath'
                ? [h3.bathAnchor.x, h3.bathAnchor.y + 1.25, h3.bathAnchor.z]
                : o.place === 'bed'
                  ? [o.at[0], o.at[1] + 1.25, o.at[2]]
                  : o.place === 'walk'
                    ? [o.at[0], o.at[1] + 2.15, o.at[2]]
                    : [o.at[0], o.at[1] + 1.8, o.at[2]];
            const foot: Vec3 = o.place === 'bath' ? [h3.bathAnchor.x, h3.bathAnchor.y + 0.85, h3.bathAnchor.z] : [o.at[0], o.at[1] - 0.12, o.at[2]];
            return { head: h3.project(head, w, h), foot: h3.project(foot, w, h) };
          });
          for (const o of occupants) {
            if (o.place === 'bed') {
              const z = h3.project([o.at[0], o.at[1] + 0.9, o.at[2]], w, h);
              if (z) drawZzz(ctx, z[0] * dpr + 4 * kk, z[1] * dpr, t, kk);
            }
            if (o.place === 'bath') {
              const s = h3.project(h3.bathAnchor, w, h);
              if (s) drawSteam(ctx, s[0] * dpr, s[1] * dpr, t, kk);
            }
          }
          if (commentsRef.current) {
            ctx.setTransform(kk, 0, 0, kk, 0, (insetsRef.current.top + 4) * dpr);
            drawComments(ctx, commentsRef.current, overlay.width / kk, nowMs, kk);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
          }
          const aligns = bubbleAligns(occupants.map((o, i) => ({ place: o.place, x: anchors[i].head?.[0] ?? 0 })));
          occupants.forEach((o, i) => {
            const { head, foot } = anchors[i];
            const [text, dot] = bubbleOf(o.seat.presence!, o.status, nowMs);
            if (head) bubble(ctx, head[0] * dpr, head[1] * dpr, text, dot, kk, aligns[i]);
            if (foot) nameTag(ctx, foot[0] * dpr, foot[1] * dpr, o.seat.presence!.displayName, o.seat.isMe, kk, aligns[i]);
          });
        };

        const loop = (now: number) => {
          raf = requestAnimationFrame(loop);
          if (document.visibilityState !== 'visible' || size.w === 0) return;
          const t = now - t0;
          const moved = h3.tick(t / 1000);
          const due = now - last >= 1000 / FPS;
          if (!moved && !due && !needRender) return;
          const nowMs = Date.now();
          if (due) {
            last = now;
            step(nowMs, t);
            h3.tick(t / 1000);
          }
          needRender = false;
          h3.render();
          drawOverlay(nowMs, t);
        };
        resize();
        raf = requestAnimationFrame(loop);
      })
      .catch((e) => {
        console.error(e);
        if (!disposed) setFailed(true);
      });

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro?.disconnect();
      resizeRef.current = () => {};
      house?.dispose();
    };
  }, [failed, theme]);

  if (failed) return <RoomCanvas {...props} />;
  return (
    <div ref={wrapRef} className={`house-canvas-wrap house3d theme-${theme}`}>
      {theme === 'house' && (
        <>
          <canvas ref={skyRef} className="house-sky" aria-hidden="true" />
          <canvas ref={moonRef} className="house-canvas house3d-moon" aria-hidden="true" />
        </>
      )}
      {/* テーマを変えたら canvas ごと作り直す（WebGL の設定が部屋ごとに違うため） */}
      <canvas key={theme} ref={glRef} className="house-canvas house3d-gl" role="img" aria-label="部屋（ドラッグで回転、ホイール・ピンチで拡大縮小）" />
      <canvas ref={overlayRef} className="house-canvas house3d-overlay" aria-hidden="true" />
    </div>
  );
}
