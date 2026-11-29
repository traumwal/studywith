import { useCallback, useEffect, useState } from 'react';
import type { Activity } from '../types';

const key = (uid: string) => `studyroom:v1:activity:${uid}`;
const ACTIVITIES: Activity[] = ['idle', 'meal', 'game', 'sleep'];

function load(uid: string): Activity {
  try {
    const v = localStorage.getItem(key(uid));
    return ACTIVITIES.includes(v as Activity) ? (v as Activity) : 'idle';
  } catch {
    return 'idle';
  }
}

/** 勉強していないときに「なにしてる？」で選んだこと。端末ごとに覚えておく（記録はしない） */
export function useActivity(uid: string) {
  const [activity, setState] = useState<Activity>(() => load(uid));
  useEffect(() => setState(load(uid)), [uid]);
  const setActivity = useCallback(
    (next: Activity) => {
      try {
        if (next === 'idle') localStorage.removeItem(key(uid));
        else localStorage.setItem(key(uid), next);
      } catch {
        // 保存できなくても、開いている間は選んだ状態にする
      }
      setState(next);
    },
    [uid],
  );
  return [activity, setActivity] as const;
}
