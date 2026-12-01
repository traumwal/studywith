import type { Activity, Presence, PresenceStatus } from '../types';

/**
 * 「家にいる時間を共有する」ためのきまり（仕様 10.3）。
 *
 * - 家にいるか外出中かは「ただいま / いってきます」で切り替える。家にいる間は、アプリを閉じても家にいる
 * - ごはん・お風呂のような一時的なことは、時間が来たらごろごろ（ソファ）に戻る。家からは消えない
 * - 寝るは朝まで（12 時間）ベッドにいて、そのあとは外出中と同じ扱い。朝は「おはよう」で家に戻る（寝ている間も押せる）
 * - 押し忘れ対策：寝ている以外で、長い間（8 時間）一度もアプリを開かなかったら外出中にする
 */

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

/** 一時的なことの長さ。過ぎたらごろごろに戻る（寝るだけは外出中になる） */
export const ACTIVITY_LIMIT_MS: Partial<Record<Activity, number>> = {
  meal: 1 * HOUR,
  bath: 1 * HOUR,
  game: 3 * HOUR,
  work: 3 * HOUR,
  sleep: 12 * HOUR,
};

/** この間一度もアプリを開かなければ、家にいても外出中にする（寝ているときは除く） */
export const HOME_IDLE_OUT_MS = 8 * HOUR;

export const STATUS_OF: Record<Activity, PresenceStatus> = {
  idle: 'away',
  meal: 'eating',
  bath: 'bathing',
  game: 'gaming',
  work: 'working',
  sleep: 'sleeping',
};

const ACTIVITY_OF = Object.fromEntries(Object.entries(STATUS_OF).map(([a, s]) => [s, a])) as Partial<Record<PresenceStatus, Activity>>;

/** 端末に置く自分の状態 */
export interface HomeState {
  atHome: boolean;
  activity: Activity;
  /** activity を始めた時刻 */
  since: number;
  /** 最後にアプリを開いていた時刻（押し忘れ対策） */
  lastSeen: number;
  /** 寝たまま時間が来て外出中になった（朝に開いたら「ただいま」ではなく「おはよう」を出す） */
  slept?: boolean;
}

export function initialHome(now: number): HomeState {
  return { atHome: true, activity: 'idle', since: now, lastSeen: now };
}

/** 時間が来たものを進める（一時的なこと → ごろごろ、寝る・長く開かなかった → 外出中） */
export function resolveHome(s: HomeState, now: number): HomeState {
  if (!s.atHome) return s;
  const limit = ACTIVITY_LIMIT_MS[s.activity];
  if (s.activity === 'sleep') {
    return limit && now - s.since > limit ? { ...s, atHome: false, activity: 'idle', since: s.since + limit, slept: true } : s;
  }
  if (now - s.lastSeen > HOME_IDLE_OUT_MS) return { ...s, atHome: false, activity: 'idle', since: s.lastSeen + HOME_IDLE_OUT_MS };
  if (limit && now - s.since > limit) return { ...s, activity: 'idle', since: s.since + limit };
  return s;
}

/**
 * 相手の画面での状態。presence は相手が最後に送ったもの（閉じている間は届かない）なので、
 * 自分の端末の resolveHome と同じきまりで今の状態を求める
 */
export function effectiveStatus(p: Presence | undefined, now: number): PresenceStatus {
  if (!p || p.status === 'offline') return 'offline';
  const since = p.activitySince ?? p.updatedAt;
  if (p.status === 'sleeping') return now - since > ACTIVITY_LIMIT_MS.sleep! ? 'offline' : 'sleeping';
  if (now - p.updatedAt > HOME_IDLE_OUT_MS) return 'offline';
  const activity = ACTIVITY_OF[p.status];
  const limit = activity && ACTIVITY_LIMIT_MS[activity];
  if (limit && now - since > limit) return 'away';
  return p.status;
}

/** 部屋のパネルなどに出す状態の名前 */
export const STATUS_LABEL: Record<PresenceStatus, string> = {
  studying: '勉強中',
  break: '休憩中',
  away: 'ごろごろ中',
  eating: 'ごはん中',
  bathing: 'お風呂中',
  gaming: 'ゲーム中',
  working: '作業中',
  sleeping: 'おやすみ中',
  offline: '外出中',
};

/** 家にいるか（外出中・オフライン以外） */
export const isHome = (status: PresenceStatus) => status !== 'offline';
