import { useCallback, useEffect, useState } from 'react';
import { initialHome, resolveHome, type HomeState } from '../lib/home';
import type { Activity } from '../types';

const key = (uid: string) => `studyroom:v1:home:${uid}`;
const ACTIVITIES: Activity[] = ['idle', 'meal', 'bath', 'game', 'work', 'sleep'];
/** 開いている間、最後に開いていた時刻を覚え直す間隔 */
const SEEN_INTERVAL_MS = 60 * 1000;

function load(uid: string, now: number): HomeState {
  try {
    const raw = localStorage.getItem(key(uid));
    if (raw) {
      const s = JSON.parse(raw) as HomeState;
      if (typeof s.atHome === 'boolean' && ACTIVITIES.includes(s.activity) && typeof s.since === 'number' && typeof s.lastSeen === 'number') {
        return resolveHome(s, now);
      }
    }
  } catch {
    // 読めなければ初めから
  }
  return initialHome(now);
}

function save(uid: string, s: HomeState) {
  try {
    localStorage.setItem(key(uid), JSON.stringify(s));
  } catch {
    // 保存できなくても、開いている間はこの状態にする
  }
}

/**
 * 自分が家にいるか・家で何をしているか（仕様 10.3）。端末ごとに覚えておく（記録はしない）。
 * 開いたときと、開いている間 1 分ごとに、時間が来たもの（ごはん → ごろごろ など）を進める
 */
export function useHome(uid: string) {
  const [home, setHome] = useState<HomeState>(() => load(uid, Date.now()));

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      // 開いた時点で、閉じていた間の時間を先に進めてから「開いている」ことを覚える
      setHome((prev) => {
        const next = { ...resolveHome(prev, now), lastSeen: now };
        save(uid, next);
        return next;
      });
    };
    setHome(load(uid, Date.now()));
    tick();
    const id = setInterval(tick, SEEN_INTERVAL_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [uid]);

  const update = useCallback(
    (patch: Partial<HomeState>) => {
      setHome((prev) => {
        const now = Date.now();
        const next = { ...prev, ...patch, lastSeen: now };
        save(uid, next);
        return next;
      });
    },
    [uid],
  );

  /** 家で何をしているかを変える（外出中なら家に帰ったことにする） */
  const setActivity = useCallback((activity: Activity) => update({ atHome: true, activity, since: Date.now(), slept: false }), [update]);
  /** ただいま・おはよう：家に戻ってごろごろ */
  const comeHome = useCallback(() => update({ atHome: true, activity: 'idle', since: Date.now(), slept: false }), [update]);
  const goOut = useCallback(() => update({ atHome: false, activity: 'idle', since: Date.now(), slept: false }), [update]);

  return { home, setActivity, comeHome, goOut };
}
