import { useEffect, useState, type ReactNode } from 'react';
import type { Backend } from '../backend';
import { LOG_LIMIT } from '../constants';
import type { Who } from '../hooks/useRoom';
import { inviteUrl } from '../lib/code';
import { mergeMessages } from '../lib/messages';
import { formatDuration } from '../lib/time';
import { effectiveStatus, studiedSec, type Seat } from '../room/draw';
import { STATUS_LABEL } from '../lib/home';
import type { Room, RoomMessage, RoomTheme } from '../types';
import { RoomSetup, ThemePicker } from './RoomSetup';


/** 家の上に開く半透明のパネル。Esc か × で閉じる（onClose が無ければ閉じられない） */
export function Panel({
  title,
  side = 'right',
  onClose,
  children,
}: {
  title: string;
  /** 開いたボタンの側に出す */
  side?: 'left' | 'right';
  onClose?: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!onClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <section className={`panel glass ${side} ${onClose ? '' : 'pinned'}`} role="dialog" aria-label={title}>
      <header className="panel-header">
        <h2>{title}</h2>
        {onClose && (
          <button className="panel-close" onClick={onClose} aria-label="閉じる">
            ×
          </button>
        )}
      </header>
      <div className="panel-body">{children}</div>
    </section>
  );
}

/** 流れたスタンプと自動メッセージ（新しい順。開く前に流れたものも読み込む） */
export function LogPanel({
  backend,
  room,
  live,
  who,
  now,
}: {
  backend: Backend;
  room: Room;
  live: RoomMessage[];
  who: (uid: string) => Who;
  now: number;
}) {
  const [history, setHistory] = useState<RoomMessage[]>([]);
  useEffect(() => {
    let cancelled = false;
    setHistory([]);
    backend.listMessages(room.id, LOG_LIMIT).then((list) => {
      if (!cancelled) setHistory(list);
    });
    return () => {
      cancelled = true;
    };
  }, [backend, room.id]);
  const log = mergeMessages(history, live, LOG_LIMIT);

  return (
    <div className="log">
      {log.length === 0 ? (
        <p className="hint center">この2日間は、まだ何も流れていません</p>
      ) : (
        <ol className="log-list">
          {log.map((m) => {
            const w = who(m.senderId);
            return (
              <li key={m.id} className={m.kind === 'stamp' ? 'stamp' : 'auto'}>
                <time dateTime={new Date(m.createdAt).toISOString()}>{logTime(m.createdAt, now)}</time>
                <i className="log-dot" style={{ background: w.color }} />
                <span className="log-name">{w.name}</span>
                <span className="log-text">{m.text}</span>
              </li>
            );
          })}
        </ol>
      )}
      <p className="hint log-note">2日より前のものは自動で消えます</p>
    </div>
  );
}

/** 今日なら 21:05、それ以外は 11/26 21:05 */
function logTime(ms: number, now: number) {
  const d = new Date(ms);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return d.toDateString() === new Date(now).toDateString() ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

/** 左上の家の名前から開く：メンバーの状態・招待・部屋の切り替え・部屋をつくる / 参加する */
export function RoomPanel({
  rooms,
  room,
  seats,
  now,
  localMode,
  onSelect,
  onCreate,
  onJoin,
  onTheme,
}: {
  rooms: Room[];
  room: Room | null;
  seats: Seat[];
  now: number;
  localMode: boolean;
  onSelect: (id: string) => void;
  onCreate: (name: string, theme: RoomTheme) => Promise<void>;
  onJoin: (code: string) => Promise<void>;
  /** 部屋のテーマを変える（メンバー全員の見た目が変わる） */
  onTheme: (theme: RoomTheme) => Promise<void>;
}) {
  const [adding, setAdding] = useState(!room);
  const [copied, setCopied] = useState(false);

  if (adding || !room) {
    return <RoomSetup onCreate={onCreate} onJoin={onJoin} onCancel={room ? () => setAdding(false) : undefined} />;
  }

  return (
    <div className="room-panel stack">
      <ul className="member-list" aria-label="メンバーの状態">
        {seats.map((s) => {
          const status = effectiveStatus(s.presence, now);
          return (
            <li key={s.uid} className={`member ${status}`}>
              <i className="status-dot" />
              <span className="member-name">
                {s.presence?.displayName ?? '（未入室）'}
                {s.isMe && '（あなた）'}
              </span>
              <span className="member-status">
                {STATUS_LABEL[status]}
                {s.presence && (status === 'studying' || status === 'break') &&
                  ` · ${s.presence.category} ${formatDuration(studiedSec(s.presence, now))}`}
              </span>
            </li>
          );
        })}
      </ul>

      {room.memberIds.length < 2 && <p className="hint">まだ1人です。招待リンクを友達に送ってみましょう。</p>}
      <div className="invite card">
        <div>
          <span className="label">招待コード</span>
          <code className="invite-code">{room.id}</code>
        </div>
        <button
          className="btn"
          onClick={async () => {
            const url = inviteUrl(room.id);
            try {
              await navigator.clipboard.writeText(url);
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            } catch {
              prompt('このリンクをコピーして友達に送ってください', url);
            }
          }}
        >
          {copied ? 'コピーしました' : '招待リンクをコピー'}
        </button>
      </div>

      <div>
        <span className="label">部屋のテーマ（メンバー全員が同じ部屋を見ます）</span>
        <ThemePicker
          value={room.theme ?? 'house'}
          onChange={(t) => {
            if (t !== (room.theme ?? 'house')) onTheme(t).catch((e) => alert(e instanceof Error ? e.message : String(e)));
          }}
        />
      </div>

      <div>
        <span className="label">入っている部屋（同時に入れるのは 1 つ）</span>
        <ul className="room-switch">
          {rooms.map((r) => (
            <li key={r.id}>
              <button className={`room-switch-item ${r.id === room.id ? 'current' : ''}`} aria-current={r.id === room.id} onClick={() => onSelect(r.id)}>
                {r.name}
                {r.id === room.id && <small>いまここ</small>}
              </button>
            </li>
          ))}
        </ul>
        <button className="btn small" onClick={() => setAdding(true)}>
          ＋ 部屋をつくる / 参加する
        </button>
      </div>

      {localMode && (
        <p className="notice">ローカルモード：このブラウザの中だけに保存されます（Firebase を設定すると友達と共有できます）</p>
      )}
    </div>
  );
}
