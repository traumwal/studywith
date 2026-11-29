import { useEffect } from 'react';

/**
 * active の間、画面が自動で消えないようにする（スマホで勉強中に画面が暗くなると、
 * 部屋もタイマーも見えなくなり、ポモドーロの切り替えも届かないため）。
 * 対応していないブラウザでは何もしない。画面を離れると OS が解除するので、戻ってきたら取り直す。
 */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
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
