import { categoryColor } from '../lib/color';
import type { Presence, PresenceStatus } from '../types';
import { shortDuration, studiedSec } from './draw';

/** 家の上に重ねる文字（吹き出し・名前の看板）。2D の家（RoomCanvas）と 3D の家（House3DCanvas）で共通 */

export const ME_COLOR = '#f0643a';
export const FONT = '"Hiragino Kaku Gothic ProN", "Noto Sans JP", "Meiryo", sans-serif';

export type BubbleAlign = 'center' | 'left' | 'right';

/** 同じ場所（机どうし・ソファ）に 2 人いたら、左の人の吹き出しは左へ、右の人は右へ伸ばす。x は画面の横の位置 */
export function bubbleAligns(items: { place: string; x: number }[]): BubbleAlign[] {
  return items.map((o) => {
    const others = items.filter((x) => x !== o && x.place === o.place);
    if (others.length === 0) return 'center';
    return others.every((x) => x.x > o.x) ? 'left' : 'right';
  });
}

/**
 * 頭上の吹き出し（分野の色の四角 ＋ 文字）。画面の解像度でくっきり描く。
 * align は吹き出しを伸ばす向き（同じ場所に 2 人いるとき、左の人は左へ・右の人は右へ伸ばして重ならないようにする）
 */
export function bubble(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, dot: string, k: number, align: BubbleAlign) {
  ctx.font = `bold ${5.5 * k}px ${FONT}`;
  const w = ctx.measureText(text).width + 12 * k;
  const h = 10 * k;
  const bx = Math.round(alignedLeft(x, w, k, align));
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

/** 幅 w の札を、x を基準に align の向きへ伸ばしたときの左端（左右に伸ばすときは x から 4 だけはみ出す） */
function alignedLeft(x: number, w: number, k: number, align: BubbleAlign) {
  if (align === 'center') return x - w / 2;
  return align === 'left' ? x - w + 4 * k : x - 4 * k;
}

/** 名前の看板。自分は朱色。同じ場所に 2 人いるときは吹き出しと同じ向きへ伸ばす */
export function nameTag(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, me: boolean, k: number, align: BubbleAlign) {
  ctx.font = `bold ${4.5 * k}px ${FONT}`;
  const w = ctx.measureText(text).width + 6 * k;
  const h = 7 * k;
  const bx = Math.round(alignedLeft(x, w, k, align));
  ctx.fillStyle = me ? ME_COLOR : '#e2cca2';
  ctx.fillRect(bx, y, w, h);
  ctx.fillStyle = me ? '#fff' : '#4a3420';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(text, bx + w / 2, y + h / 2 + 0.3 * k);
}

/** 吹き出しの文字と、左の四角の色 */
export function bubbleOf(p: Presence, status: PresenceStatus, now: number): [string, string] {
  if (status === 'studying') return [`${p.category ?? '勉強'} ${shortDuration(studiedSec(p, now))}`, categoryColor(p.category ?? '')];
  if (status === 'break') return [`休憩中 ${shortDuration(studiedSec(p, now))}`, '#d9a43a'];
  // 一時的なことは、始めてからの時間も出す（長すぎれば、そのままにしているのが分かる）
  const since = p.activitySince ? ` ${shortDuration(Math.max(0, now - p.activitySince) / 1000)}` : '';
  if (status === 'eating') return [`ごはん中${since}`, '#e8834a'];
  if (status === 'bathing') return [`お風呂中${since}`, '#4a8ad0'];
  if (status === 'gaming') return [`ゲーム中${since}`, '#3aa8c8'];
  if (status === 'working') return [`作業中${since}`, '#6a7a8a'];
  if (status === 'sleeping') return ['おやすみ中', '#5a6ab8'];
  return ['ごろごろ中', '#9a7ad6'];
}
