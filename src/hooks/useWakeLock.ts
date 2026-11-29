import { useEffect, useState } from 'react';

const PREF_KEY = 'studyroom:v1:keepAwake';
const PREF_EVENT = 'studyroom:keepAwake';

/** このブラウザが画面を消さない機能に対応しているか */
export const wakeLockSupported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;

function readPref(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) !== 'off';
  } catch {
    return true;
  }
}

/**
 * 「勉強中は画面を消さない」の設定（既定はオン）。電池との兼ね合いは端末ごとなので、
 * プロフィールではなくこの端末（localStorage）に置く。設定画面で変えるとすぐ反映される。
 */
export function useKeepAwakePref(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(readPref);
  useEffect(() => {
    const sync = () => setOn(readPref());
    window.addEventListener(PREF_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(PREF_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  const set = (next: boolean) => {
    try {
      localStorage.setItem(PREF_KEY, next ? 'on' : 'off');
    } catch {
      // 保存できなくても、この画面の間だけは効かせる
    }
    setOn(next);
    window.dispatchEvent(new Event(PREF_EVENT));
  };
  return [on, set];
}

/**
 * active の間、画面が自動で消えないようにする（スマホで勉強中に画面が暗くなると、
 * 部屋もタイマーも見えなくなり、ポモドーロの切り替えも届かないため）。
 * 対応していないブラウザでは何もしない。画面を離れると OS が解除するので、戻ってきたら取り直す。
 */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !wakeLockSupported) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;

    const acquire = async () => {
      if (document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (cancelled) void next.release();
        else lock = next;
      } catch {
        // 省電力モードなどで断られたら諦める
      }
    };

    void acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', acquire);
      void lock?.release().catch(() => {});
    };
  }, [active]);
}
