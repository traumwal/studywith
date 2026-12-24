import { useState } from 'react';
import { ROOM_THEMES } from '../constants';
import type { RoomTheme } from '../types';

interface Props {
  onCreate: (name: string, theme: RoomTheme) => Promise<void>;
  onJoin: (code: string) => Promise<void>;
  onCancel?: () => void;
}

export function RoomSetup({ onCreate, onJoin, onCancel }: Props) {
  const [roomName, setRoomName] = useState('');
  const [code, setCode] = useState('');
  const [theme, setTheme] = useState<RoomTheme>('house');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="room-setup">
      <div className="card">
        <h2>部屋をつくる</h2>
        <p className="hint">つくったら招待リンクを友達に送ってください。</p>
        <ThemePicker value={theme} onChange={setTheme} />
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => onCreate(roomName.trim() || 'みんなの勉強部屋', theme));
          }}
        >
          <input
            className="input"
            placeholder="部屋の名前（例：いつもの部屋）"
            value={roomName}
            maxLength={30}
            onChange={(e) => setRoomName(e.target.value)}
          />
          <button className="btn primary" disabled={busy}>
            つくる
          </button>
        </form>
      </div>
      <div className="card">
        <h2>招待コードで参加</h2>
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            if (code.trim()) run(() => onJoin(code));
          }}
        >
          <input
            className="input code-input"
            placeholder="ABC234"
            value={code}
            maxLength={12}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
          />
          <button className="btn primary" disabled={busy || !code.trim()}>
            参加する
          </button>
        </form>
      </div>
      {error && <p className="error">{error}</p>}
      {onCancel && (
        <button className="btn ghost" onClick={onCancel}>
          戻る
        </button>
      )}
    </div>
  );
}

/** 部屋のテーマ（家の見た目）を選ぶ。メンバー全員が同じ部屋を見る */
export function ThemePicker({ value, onChange, disabled }: { value: RoomTheme; onChange: (t: RoomTheme) => void; disabled?: boolean }) {
  return (
    <div className="theme-picker" role="radiogroup" aria-label="部屋のテーマ">
      {ROOM_THEMES.map((t) => (
        <button
          key={t.id}
          type="button"
          role="radio"
          aria-checked={value === t.id}
          className={`chip ${value === t.id ? 'selected' : ''}`}
          disabled={disabled}
          title={t.hint}
          onClick={() => onChange(t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
