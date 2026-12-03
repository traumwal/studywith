import { useEffect, useState } from 'react';
import { POMODORO_PRESETS, type PomodoroPresetId } from '../constants';
import { categoryColor } from '../lib/color';
import { isLongBreak, pomodoroRemainingMs, presetOf } from '../lib/pomodoro';
import { formatClock } from '../lib/time';
import { elapsedSec, useNow, type ActiveTimer } from '../hooks/useStudyTimer';
import type { HomeState } from '../lib/home';
import type { Activity } from '../types';

interface Props {
  categories: string[];
  timer: ActiveTimer | null;
  /** 家にいるか・家で何をしているか（記録はしない） */
  home: HomeState;
  onActivity: (a: Activity) => void;
  onComeHome: () => void;
  /** 朝：寝ている間、または寝たまま外出中になったあと */
  onWakeUp: () => void;
  onGoOut: () => void;
  onStart: (category: string, pomodoro?: PomodoroPresetId) => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onChangeCategory: (category: string) => void;
}

const LAST_CATEGORY_KEY = 'studyroom:v1:lastCategory';
const LAST_MODE_KEY = 'studyroom:v1:lastTimerMode';
type Mode = 'normal' | PomodoroPresetId;

const ACTIVITY_CHOICES: [Activity, string, string][] = [
  ['idle', '🛋', 'ごろごろ'],
  ['meal', '🍚', 'ごはん'],
  ['bath', '🛁', 'お風呂'],
  ['game', '🎮', 'ゲーム'],
  ['work', '💻', '作業'],
  ['sleep', '💤', '寝る'],
];

/** 残り時間 12:34 */
function mmss(ms: number) {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
const FORGOT_STOP_SEC = 6 * 60 * 60;

/** 分野を選んでスタート / 休憩 / ストップ */
export function TimerBar({ categories, timer, home, onActivity, onComeHome, onWakeUp, onGoOut, onStart, onPause, onResume, onStop, onChangeCategory }: Props) {
  const now = useNow(1000, !!timer);
  const [choosing, setChoosing] = useState(false);
  const [category, setCategory] = useState(() => {
    const last = localStorage.getItem(LAST_CATEGORY_KEY);
    return last && categories.includes(last) ? last : categories[0] ?? '';
  });

  const [mode, setMode] = useState<Mode>(() => {
    const last = localStorage.getItem(LAST_MODE_KEY);
    return POMODORO_PRESETS.some((p) => p.id === last) ? (last as PomodoroPresetId) : 'normal';
  });

  useEffect(() => {
    if (!categories.includes(category)) setCategory(categories[0] ?? '');
  }, [categories, category]);

  const elapsed = timer ? elapsedSec(timer, now) : 0;
  const running = !!timer?.segmentStartedAt;
  const pomo = timer?.pomodoro;
  const remaining = pomo ? mmss(pomodoroRemainingMs(pomo, now)) : '';
  const pomoState = !pomo
    ? ''
    : pomo.phase === 'break'
      ? isLongBreak(pomo.preset, pomo.round)
        ? '長い休憩'
        : '休憩'
      : pomo.phaseEndsAt === null
        ? '一時停止'
        : `集中 ${pomo.round}回目`;

  useEffect(() => {
    if (!timer) {
      document.title = 'study room';
      return;
    }
    // ポモドーロは区間の残り時間を、ふつうは勉強時間の合計をタブに出す
    document.title = pomo
      ? `🍅 ${remaining} ${pomoState} ${timer.category} | study room`
      : `${running ? '●' : '☕'} ${formatClock(elapsed)} ${timer.category} | study room`;
  }, [timer, elapsed, running, pomo, remaining, pomoState]);

  if (!timer) {
    const current = ACTIVITY_CHOICES.find(([id]) => id === home.activity) ?? ACTIVITY_CHOICES[0];
    return (
      <div className="timer-bar">
        {home.atHome ? (
          <div className="home-row">
            <span className="activity-label">いまは</span>
            <button className="act now" aria-expanded={choosing} onClick={() => setChoosing((v) => !v)}>
              {current[1]} {current[2]} <span aria-hidden="true">{choosing ? '▴' : '▾'}</span>
            </button>
            {home.activity === 'sleep' ? (
              <button className="act home" onClick={onWakeUp}>
                ☀ おはよう
              </button>
            ) : (
              <button className="act out" onClick={onGoOut}>
                🚪 いってきます
              </button>
            )}
          </div>
        ) : home.slept ? (
          <div className="home-row">
            <span className="away-label">💤 寝ていました</span>
            <button className="act home" onClick={onWakeUp}>
              ☀ おはよう
            </button>
          </div>
        ) : (
          <div className="home-row">
            <span className="away-label">外出中</span>
            <button className="act home" onClick={onComeHome}>
              🏠 ただいま
            </button>
          </div>
        )}
        {home.atHome && choosing && (
          <div className="activity" role="radiogroup" aria-label="なにしてる？">
            {ACTIVITY_CHOICES.map(([id, icon, label]) => (
              <button
                key={id}
                role="radio"
                aria-checked={home.activity === id}
                className={`act ${home.activity === id ? 'selected' : ''}`}
                onClick={() => {
                  onActivity(id);
                  setChoosing(false);
                }}
              >
                {icon} {label}
              </button>
            ))}
          </div>
        )}
        <select
          className="category-select"
          value={category}
          style={{ background: category ? categoryColor(category) : undefined }}
          onChange={(e) => setCategory(e.target.value)}
          aria-label="分野"
        >
          {categories.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <div className="timer-mode" role="radiogroup" aria-label="タイマーの種類">
          {([['normal', 'ふつう'], ...POMODORO_PRESETS.map((p) => [p.id, `🍅 ${p.label}`])] as [Mode, string][]).map(([id, label]) => (
            <button
              key={id}
              role="radio"
              aria-checked={mode === id}
              className={`mode ${mode === id ? 'selected' : ''}`}
              onClick={() => {
                setMode(id);
                localStorage.setItem(LAST_MODE_KEY, id);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          className="btn primary start"
          disabled={!category}
          onClick={() => {
            localStorage.setItem(LAST_CATEGORY_KEY, category);
            onStart(category, mode === 'normal' ? undefined : mode);
          }}
        >
          ▶ スタート
        </button>
      </div>
    );
  }

  return (
    <div className={`timer-bar active ${running ? 'running' : 'paused'}`}>
      <div className="timer-info">
        <select
          className="category-select"
          value={timer.category}
          style={{ background: categoryColor(timer.category) }}
          onChange={(e) => onChangeCategory(e.target.value)}
          aria-label="分野を変更"
        >
          {[...new Set([timer.category, ...categories])].map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <span className="clock" aria-live="off">
          {formatClock(elapsed)}
        </span>
        {pomo ? (
          <span className={`pomo ${pomo.phase}`}>
            <span className="pomo-dots" aria-label={`${presetOf(pomo.preset).every}回のうち${((pomo.round - 1) % presetOf(pomo.preset).every) + 1}回目`}>
              {Array.from({ length: presetOf(pomo.preset).every }, (_, i) => (
                <i key={i} className={i < ((pomo.round - 1) % presetOf(pomo.preset).every) + (pomo.phase === 'break' ? 1 : 0) ? 'done' : i === (pomo.round - 1) % presetOf(pomo.preset).every ? 'now' : ''} />
              ))}
            </span>
            {pomoState}・残り <b>{remaining}</b>
          </span>
        ) : (
          <span className="state">{running ? '勉強中' : '休憩中'}</span>
        )}
      </div>
      {elapsed > FORGOT_STOP_SEC && <p className="warn">ストップし忘れていませんか？</p>}
      <div className="row">
        {running ? (
          <button className="btn" onClick={onPause}>
            ☕ 休憩
          </button>
        ) : (
          <button className="btn primary" onClick={onResume}>
            {pomo?.phase === 'break' ? '▶ 休憩を切り上げる' : '▶ 再開'}
          </button>
        )}
        <button className="btn danger" onClick={onStop}>
          ■ ストップして記録
        </button>
      </div>
    </div>
  );
}
