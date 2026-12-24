import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { createBackend, type Backend } from './backend';
import { Login } from './components/Login';
import { ProfileEditor } from './components/ProfileEditor';
import { LogPanel, Panel, RoomPanel } from './components/HousePanels';
import { Settings } from './components/Settings';
import { Stats } from './components/Stats';
import { TimerBar } from './components/TimerBar';
import { MIN_SESSION_SEC, POMODORO_MESSAGE_FRESH_MS, type PomodoroPresetId } from './constants';
import { useHome } from './hooks/useHome';
import { usePresencePublisher } from './hooks/usePresencePublisher';
import { useRoom } from './hooks/useRoom';
import { useStudyTimer } from './hooks/useStudyTimer';
import { useKeepAwakePref, useWakeLock } from './hooks/useWakeLock';
import { normalizeRoomCode } from './lib/code';
import { newProfile } from './lib/profile';
import { autoMessageText, stampsOf, toneOf, type AutoKind } from './lib/messages';
import { saveSession } from './lib/record';
import { formatDuration } from './lib/time';
import { House3DCanvas } from './room/House3DCanvas';
import type { AuthUser, Room, UserProfile } from './types';

const PENDING_JOIN_KEY = 'studyroom:v1:pendingJoin';
const CURRENT_ROOM_KEY = 'studyroom:v1:currentRoom';

// 招待リンク (?join=CODE) で開かれたら、ログイン後に参加できるよう覚えておく
{
  const params = new URLSearchParams(window.location.search);
  const join = params.get('join');
  if (join) {
    sessionStorage.setItem(PENDING_JOIN_KEY, normalizeRoomCode(join));
    params.delete('join');
    const qs = params.toString();
    history.replaceState(null, '', window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash);
  }
}

export function App() {
  const [backend, setBackend] = useState<Backend | null>(null);
  const [user, setUser] = useState<AuthUser | null | undefined>(undefined);
  const [profile, setProfile] = useState<UserProfile | null | undefined>(undefined);

  useEffect(() => {
    createBackend().then(setBackend);
  }, []);

  useEffect(() => {
    if (!backend) return;
    return backend.onAuthChange((u) => {
      setUser(u);
      setProfile(undefined);
    });
  }, [backend]);

  useEffect(() => {
    if (!backend || !user) return;
    let cancelled = false;
    backend.getProfile(user.uid).then((p) => {
      if (!cancelled) setProfile(p);
    });
    return () => {
      cancelled = true;
    };
  }, [backend, user]);

  if (!backend || user === undefined) return <Splash />;
  if (!user) return <Login backend={backend} />;
  if (profile === undefined) return <Splash />;
  if (profile === null) {
    return (
      <div className="center-page">
        <div className="card wide">
          <h2>アバターを選ぼう</h2>
          <p className="hint">キャラを選ぶか、髪型と色を選ぶだけ。あとから設定で変えられます。</p>
          <ProfileEditor
            initial={newProfile(user.uid, user.suggestedName ?? '')}
            submitLabel="この見た目ではじめる"
            onSubmit={async (p) => {
              await backend.saveProfile(p);
              setProfile(p);
            }}
          />
        </div>
      </div>
    );
  }
  return <Main backend={backend} profile={profile} setProfile={setProfile} />;
}

function Splash() {
  return (
    <div className="center-page">
      <p className="logo">study room</p>
    </div>
  );
}


type PanelId = 'room' | 'log' | 'stats' | 'settings';

const PANEL_TITLE: Record<PanelId, string> = { room: '部屋', log: 'LOG', stats: '記録', settings: '設定' };

/** 上下の UI の板の高さを測る（家はこの間に置く。パネルとトーストの位置にも使う） */
function useHudInsets() {
  const topRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [insets, setInsets] = useState({ top: 0, bottom: 0 });
  useEffect(() => {
    const measure = () => {
      const top = topRef.current?.getBoundingClientRect();
      const bottom = bottomRef.current?.getBoundingClientRect();
      const next = {
        top: top ? Math.ceil(top.bottom) : 0,
        bottom: bottom ? Math.ceil(window.innerHeight - bottom.top) : 0,
      };
      setInsets((prev) => (prev.top === next.top && prev.bottom === next.bottom ? prev : next));
    };
    const ro = new ResizeObserver(measure);
    if (topRef.current) ro.observe(topRef.current);
    if (bottomRef.current) ro.observe(bottomRef.current);
    window.addEventListener('resize', measure);
    measure();
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);
  return { topRef, bottomRef, insets };
}

function Main({
  backend,
  profile,
  setProfile,
}: {
  backend: Backend;
  profile: UserProfile;
  setProfile: (p: UserProfile) => void;
}) {
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [roomId, setRoomId] = useState<string | null>(() => localStorage.getItem(CURRENT_ROOM_KEY));
  const [panel, setPanel] = useState<PanelId | null>(null);
  const [toast, setToast] = useState('');
  const [sessionVersion, setSessionVersion] = useState(0);
  const { timer, start, pause, resume, stop, changeCategory } = useStudyTimer(profile.uid, (events, next) => {
    // ポモドーロで休憩に切り替わったら、手動の休憩と同じ自動メッセージを流す。
    // 閉じている間に切り替わっていた分は、まとめて流さない（いちばん新しい切り替えが最近のときだけ）
    const last = events.at(-1)!;
    if (last.kind === 'break' && Date.now() - last.at < POMODORO_MESSAGE_FRESH_MS) sendAuto('auto-break', next.category);
  });
  // スマホで勉強中（休憩中も）は画面を消さない（設定でオフにできる）
  const [keepAwake] = useKeepAwakePref();
  useWakeLock(keepAwake && timer !== null);

  useEffect(() => backend.watchMyRooms(profile.uid, setRooms), [backend, profile.uid]);

  // 入っている部屋（同時に入れるのは 1 つ）
  const current = rooms?.find((r) => r.id === roomId) ?? rooms?.[0] ?? null;
  const { home, setActivity, comeHome, goOut } = useHome(profile.uid);
  usePresencePublisher(backend, profile, current?.id ?? null, timer, home);
  const house = useRoom(backend, current, profile);
  const { topRef, bottomRef, insets } = useHudInsets();

  // 部屋がまだ無ければ、部屋をつくる / 参加するパネルを開いたままにする
  const noRoom = rooms !== null && !current;
  const shownPanel: PanelId | null = noRoom && panel !== 'settings' && panel !== 'stats' ? 'room' : panel;
  const closePanel = useCallback(() => setPanel(null), []);
  const togglePanel = (id: PanelId) => setPanel((p) => (p === id ? null : id));

  /** スタート・休憩・ストップの自動メッセージを、入っている部屋に流す */
  const sendAuto = (kind: AutoKind, category = '', durationSec = 0) => {
    if (!current) return;
    backend
      .sendMessage(current.id, {
        senderId: profile.uid,
        kind,
        text: autoMessageText(toneOf(profile), kind, category, durationSec),
        createdAt: Date.now(),
      })
      .catch((e) => console.warn('message', e));
  };

  const toastTimer = useRef(0);
  const showToast = useCallback((msg: string) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3000);
  }, []);

  const selectRoom = useCallback((id: string) => {
    setRoomId(id);
    localStorage.setItem(CURRENT_ROOM_KEY, id);
  }, []);

  const join = useCallback(
    async (code: string) => {
      const id = normalizeRoomCode(code);
      await backend.joinRoom(profile.uid, id);
      selectRoom(id);
      setPanel(null);
    },
    [backend, profile.uid, selectRoom],
  );

  // 招待リンクから来た場合は自動で参加
  useEffect(() => {
    const pending = sessionStorage.getItem(PENDING_JOIN_KEY);
    if (!pending) return;
    sessionStorage.removeItem(PENDING_JOIN_KEY);
    join(pending)
      .then(() => showToast('部屋に参加しました'))
      .catch((e) => showToast(e instanceof Error ? e.message : String(e)));
  }, [join, showToast]);

  const handleStart = (category: string, pomodoro?: PomodoroPresetId) => {
    start(category, pomodoro);
    // 家で勉強を始めたら、終えたあとは「ごろごろ」に戻る
    if (home.atHome) setActivity('idle');
    sendAuto('auto-start', category);
  };

  const handlePause = () => {
    if (!timer?.segmentStartedAt) return;
    pause();
    sendAuto('auto-break', timer.category);
  };

  const handleStop = async () => {
    const result = stop();
    if (!result) return;
    if (result.durationSec < MIN_SESSION_SEC) {
      showToast('1分未満だったので記録しませんでした');
      return;
    }
    try {
      await saveSession(backend, profile.uid, current?.id ?? null, { ...result, source: 'manual' });
      setSessionVersion((v) => v + 1);
      sendAuto('auto-stop', result.category, result.durationSec);
      showToast(`${result.category} ${formatDuration(result.durationSec)} を記録しました`);
    } catch (e) {
      console.error(e);
      showToast('記録の保存に失敗しました');
    }
  };

  const saveProfile = async (p: UserProfile) => {
    await backend.saveProfile(p);
    setProfile(p);
  };

  const status =
    rooms === null
      ? '読み込み中…'
      : !current
        ? '部屋をつくろう'
        : house.studyingCount > 0
          ? `${house.studyingCount}人が勉強中`
          : house.homeCount > 0
            ? `${house.homeCount}人が家にいます`
            : 'みんな外出中';

  return (
    <div className="house" style={{ '--hud-top': `${insets.top}px`, '--hud-bottom': `${insets.bottom}px` } as CSSProperties}>
      <House3DCanvas seats={house.seats} comments={house.scheduler} insetTop={insets.top} insetBottom={insets.bottom} theme={current?.theme} />

      <div className="hud-top" ref={topRef}>
        <button
          className={`house-name glass ${shownPanel === 'room' ? 'active' : ''}`}
          aria-expanded={shownPanel === 'room'}
          onClick={() => togglePanel('room')}
        >
          <i className={`status-dot ${house.studyingCount > 0 ? 'on' : ''}`} />
          <span className="house-title">{current?.name ?? 'study room'}</span>
          <small>{status}</small>
          {backend.kind === 'local' && <span className="local-tag">ローカル</span>}
        </button>
        <nav className="hud-icons" aria-label="メニュー">
          {(
            [
              ['log', '📜', 'LOG'],
              ['stats', '📊', '記録'],
              ['settings', '⚙︎', '設定'],
            ] as const
          ).map(([id, icon, label]) => (
            <button
              key={id}
              className={`hud-icon glass ${shownPanel === id ? 'active' : ''}`}
              aria-label={label}
              aria-expanded={shownPanel === id}
              disabled={id === 'log' && !current}
              onClick={() => togglePanel(id)}
            >
              <span aria-hidden="true">{icon}</span>
              <span className="hud-icon-label">{label}</span>
            </button>
          ))}
        </nav>
      </div>

      {shownPanel && (
        <Panel
          title={PANEL_TITLE[shownPanel]}
          side={shownPanel === 'room' ? 'left' : 'right'}
          onClose={shownPanel === 'room' && noRoom ? undefined : closePanel}>
          {shownPanel === 'room' && rooms && (
            <RoomPanel
              key={current?.id ?? 'none'}
              rooms={rooms}
              room={current}
              seats={house.seats}
              now={house.now}
              localMode={backend.kind === 'local'}
              onSelect={(id) => {
                selectRoom(id);
                setPanel(null);
              }}
              onCreate={async (name, theme) => {
                const id = await backend.createRoom(profile.uid, name, theme);
                selectRoom(id);
                setPanel(null);
              }}
              onJoin={join}
              onTheme={(theme) => backend.setRoomTheme(current!.id, theme)}
            />
          )}
          {shownPanel === 'log' && current && (
            <LogPanel backend={backend} room={current} live={house.live} who={house.who} now={house.now} />
          )}
          {shownPanel === 'stats' && <Stats backend={backend} profile={profile} room={current} version={sessionVersion} />}
          {shownPanel === 'settings' && (
            <Settings
              backend={backend}
              profile={profile}
              rooms={rooms ?? []}
              onSaveProfile={saveProfile}
              onLeaveRoom={(id) => backend.leaveRoom(profile.uid, id)}
            />
          )}
        </Panel>
      )}

      <div className="hud-bottom" ref={bottomRef}>
        {current && (
          <div className="stamps" role="group" aria-label="スタンプ">
            {stampsOf(profile).map((s) => (
              <button key={s} className="stamp" disabled={house.cooling} onClick={() => house.sendStamp(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        <div className="timer glass">
          <TimerBar
            categories={profile.categories}
            timer={timer}
            home={home}
            onActivity={(a) => {
              // 寝ていたところから別のことを選んだら「おはよう」、外出中からなら「ただいま」
              const asleep = home.atHome ? home.activity === 'sleep' : home.slept;
              if (asleep && a !== 'sleep') sendAuto('auto-wake');
              else if (!home.atHome) sendAuto('auto-home');
              if (a === 'sleep' && !(home.atHome && home.activity === 'sleep')) sendAuto('auto-sleep');
              setActivity(a);
            }}
            onComeHome={() => {
              sendAuto('auto-home');
              comeHome();
            }}
            onWakeUp={() => {
              sendAuto('auto-wake');
              comeHome();
            }}
            onGoOut={() => {
              sendAuto('auto-out');
              goOut();
            }}
            onStart={handleStart}
            onPause={handlePause}
            onResume={resume}
            onStop={handleStop}
            onChangeCategory={changeCategory}
          />
        </div>
      </div>

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}
