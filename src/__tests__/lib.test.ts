import { describe, expect, it } from 'vitest';
import { totalsByCategory, totalsByDay, totalSec } from '../lib/stats';
import { addDays, formatClock, formatDuration, startOfWeek } from '../lib/time';
import { normalizeRoomCode, generateRoomCode } from '../lib/code';
import { categoryColor } from '../lib/color';
import { deskSetOf, effectiveStatus, roomSize, seatPosition, studiedSec } from '../room/draw';
import { elapsedSec } from '../hooks/useStudyTimer';
import { DEFAULT_AVATAR } from '../constants';
import { HOME_IDLE_OUT_MS, resolveHome } from '../lib/home';
import { presenceStatus } from '../hooks/usePresencePublisher';
import type { Activity, Presence, StudySession } from '../types';

const s = (category: string, startedAt: number, min: number): StudySession => ({
  id: `${category}-${startedAt}`,
  category,
  startedAt,
  endedAt: startedAt + min * 60000,
  durationSec: min * 60,
  source: 'manual',
});

describe('time', () => {
  it('formats durations', () => {
    expect(formatDuration(0)).toBe('0分');
    expect(formatDuration(45 * 60 + 30)).toBe('45分');
    expect(formatDuration(3600)).toBe('1時間');
    expect(formatDuration(3600 + 20 * 60)).toBe('1時間20分');
    expect(formatClock(3725)).toBe('01:02:05');
  });

  it('weeks start on Monday', () => {
    const wed = new Date(2026, 10, 25, 15, 30).getTime(); // 2026-11-25 (水)
    const mon = new Date(startOfWeek(wed));
    expect(mon.getDay()).toBe(1);
    expect(mon.getDate()).toBe(23);
    expect(mon.getHours()).toBe(0);
    const sun = new Date(2026, 10, 29, 23, 0).getTime();
    expect(startOfWeek(sun)).toBe(mon.getTime());
  });
});

describe('stats', () => {
  const week = startOfWeek(new Date(2026, 10, 25).getTime());
  const list = [
    s('TOEIC', week + 10 * 3600e3, 30),
    s('TOEIC', addDays(week, 2) + 9 * 3600e3, 45),
    s('CG', addDays(week, 2) + 20 * 3600e3, 90),
  ];

  it('totals by category, largest first', () => {
    expect(totalsByCategory(list)).toEqual([
      { category: 'CG', sec: 5400 },
      { category: 'TOEIC', sec: 4500 },
    ]);
    expect(totalSec(list)).toBe(9900);
  });

  it('totals by day', () => {
    const days = totalsByDay(list, week);
    expect(days).toHaveLength(7);
    expect(days.map((d) => d.sec / 60)).toEqual([30, 0, 135, 0, 0, 0, 0]);
    expect(days[2].byCategory[0].category).toBe('CG');
  });
});

describe('room code', () => {
  it('normalizes input', () => {
    expect(normalizeRoomCode(' abc-234 ')).toBe('ABC234');
  });
  it('generates readable codes', () => {
    const code = generateRoomCode();
    expect(code).toMatch(/^[A-HJ-KM-NP-Z2-9]{6}$/);
  });
  it('category colors are stable', () => {
    expect(categoryColor('TOEIC')).toBe(categoryColor('TOEIC'));
  });
});

describe('presence', () => {
  const now = 1_000_000_000_000;
  const base: Presence = {
    uid: 'u',
    displayName: 'a',
    avatar: DEFAULT_AVATAR,
    status: 'studying',
    category: 'TOEIC',
    startedAt: now - 10 * 60000,
    accumulatedSec: 300,
    updatedAt: now - 1000,
  };

  it('keeps a friend at home while their app is closed, until the rules say otherwise', () => {
    const H = 60 * 60 * 1000;
    expect(effectiveStatus(base, now)).toBe('studying');
    expect(effectiveStatus(undefined, now)).toBe('offline');
    expect(effectiveStatus({ ...base, status: 'offline' }, now)).toBe('offline');
    // 閉じていても家にいる。8 時間開かなければ外出中
    expect(effectiveStatus({ ...base, status: 'away', updatedAt: now - 3 * H }, now)).toBe('away');
    expect(effectiveStatus({ ...base, status: 'away', updatedAt: now - HOME_IDLE_OUT_MS - 1 }, now)).toBe('offline');
    // ごはんは 1 時間でごろごろに戻る
    expect(effectiveStatus({ ...base, status: 'eating', activitySince: now - 30 * 60000 }, now)).toBe('eating');
    expect(effectiveStatus({ ...base, status: 'eating', activitySince: now - H - 1 }, now)).toBe('away');
    // 寝ているときは 12 時間ベッドにいて、そのあと外出中
    const sleeping: Presence = { ...base, status: 'sleeping', activitySince: now - 10 * H, updatedAt: now - 10 * H };
    expect(effectiveStatus(sleeping, now)).toBe('sleeping');
    expect(effectiveStatus({ ...sleeping, activitySince: now - 12 * H - 1 }, now)).toBe('offline');
  });

  it('derives presence status from the timer and home', () => {
    const running = { category: 'x', startedAt: 0, accumulatedSec: 0, segmentStartedAt: now };
    const at = (activity: Activity, atHome = true) => ({ atHome, activity });
    expect(presenceStatus(running, at('sleep', false))).toBe('studying');
    expect(presenceStatus({ ...running, segmentStartedAt: null }, at('game'))).toBe('break');
    expect(presenceStatus(null, at('idle', false))).toBe('offline');
    expect(presenceStatus(null, at('idle'))).toBe('away');
    expect(presenceStatus(null, at('meal'))).toBe('eating');
    expect(presenceStatus(null, at('bath'))).toBe('bathing');
    expect(presenceStatus(null, at('work'))).toBe('working');
    expect(presenceStatus(null, at('sleep'))).toBe('sleeping');
  });

  it('moves my own state forward when time is up', () => {
    const H = 60 * 60 * 1000;
    const s = (activity: Activity, ago: number, seenAgo = 0) => ({ atHome: true, activity, since: now - ago, lastSeen: now - seenAgo });
    expect(resolveHome(s('meal', 30 * 60000), now).activity).toBe('meal');
    expect(resolveHome(s('meal', H + 1), now)).toMatchObject({ atHome: true, activity: 'idle' });
    expect(resolveHome(s('game', 2 * H), now).activity).toBe('game');
    expect(resolveHome(s('sleep', 11 * H, 11 * H), now)).toMatchObject({ atHome: true, activity: 'sleep' });
    expect(resolveHome(s('sleep', 12 * H + 1, 12 * H), now)).toMatchObject({ atHome: false, slept: true });
    expect(resolveHome(s('idle', 9 * H, HOME_IDLE_OUT_MS + 1), now)).toMatchObject({ atHome: false });
    expect(resolveHome(s('idle', 9 * H, HOME_IDLE_OUT_MS + 1), now).slept).toBeFalsy();
    const out = { atHome: false, activity: 'idle' as const, since: 0, lastSeen: 0 };
    expect(resolveHome(out, now)).toBe(out);
  });

  it('computes studied time excluding breaks', () => {
    expect(studiedSec(base, now)).toBe(900);
    expect(studiedSec({ ...base, status: 'break', startedAt: null }, now)).toBe(300);
  });

  it('timer elapsed', () => {
    expect(elapsedSec({ category: 'x', startedAt: 0, accumulatedSec: 60, segmentStartedAt: now - 30000 }, now)).toBe(90);
    expect(elapsedSec({ category: 'x', startedAt: 0, accumulatedSec: 60, segmentStartedAt: null }, now)).toBe(60);
  });

  it('desk set falls back to the default for old avatars', () => {
    expect(deskSetOf({ ...DEFAULT_AVATAR, desk: undefined }).id).toBe('ash');
    expect(deskSetOf({ ...DEFAULT_AVATAR, desk: 'walnut' }).id).toBe('walnut');
    expect(deskSetOf(undefined).id).toBe('ash');
  });

  it('room layout has at least two seats side by side', () => {
    // 席は最低 2 つ。2 人までは同じ広さで、増えたら横に広がる
    expect(roomSize(1)).toEqual(roomSize(2));
    expect(roomSize(3).width).toBeGreaterThan(roomSize(2).width);
    const { width } = roomSize(2);
    const a = seatPosition(0, 2, width);
    const b = seatPosition(1, 2, width);
    expect(a.deskY).toBe(b.deskY);
    expect((a.cx + b.cx) / 2).toBe(width / 2);
  });
});
