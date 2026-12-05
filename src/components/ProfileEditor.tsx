import { useState } from 'react';
import { CHARACTERS, DESK_SETS, DEFAULT_AVATAR, HAIR_COLORS, HAIR_STYLES, OUTFIT_COLORS, SKIN_COLORS, characterImage } from '../constants';
import type { Avatar, CharacterId, UserProfile } from '../types';
import { AvatarPreview } from './AvatarPreview';

interface Props {
  initial: UserProfile;
  submitLabel: string;
  onSubmit: (p: UserProfile) => Promise<void>;
  onCancel?: () => void;
}

function Swatches({ colors, value, onChange, label }: { colors: string[]; value: string; onChange: (c: string) => void; label: string }) {
  return (
    <div className="field">
      <span className="label">{label}</span>
      <div className="swatches" role="radiogroup" aria-label={label}>
        {colors.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={value === c}
            aria-label={c}
            className={`swatch ${value === c ? 'selected' : ''}`}
            style={{ background: c }}
            onClick={() => onChange(c)}
          />
        ))}
      </div>
    </div>
  );
}

/** 名前とアバターの設定（初回は1回だけ。あとから設定画面で変更可能） */
export function ProfileEditor({ initial, submitLabel, onSubmit, onCancel }: Props) {
  const [name, setName] = useState(initial.displayName);
  const [avatar, setAvatar] = useState<Avatar>(initial.avatar);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Avatar>) => setAvatar((a) => ({ ...a, ...patch }));
  // 「じぶんで作る」はキャラの項目ごと消す（Firestore は undefined の値を保存できない）
  const pickCharacter = (id: CharacterId | null) =>
    setAvatar(({ character: _, ...rest }) => (id ? { ...rest, character: id } : rest));
  const character = CHARACTERS.find((c) => c.id === avatar.character)?.id ?? null;

  return (
    <form
      className="profile-editor"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) return;
        setBusy(true);
        try {
          await onSubmit({ ...initial, displayName: name.trim(), avatar });
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="profile-grid">
        {character ? (
          <img className="character-preview" src={characterImage(character, 'tea')} alt="" width={192} height={216} />
        ) : (
          <AvatarPreview avatar={avatar} name={name} />
        )}
        <div className="stack">
          <div className="field">
            <span className="label">名前</span>
            <input className="input" value={name} maxLength={20} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="field">
            <span className="label">キャラ</span>
            <div className="characters" role="radiogroup" aria-label="キャラ">
              {CHARACTERS.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={character === c.id}
                  className={`character ${character === c.id ? 'selected' : ''}`}
                  onClick={() => pickCharacter(c.id)}
                >
                  <img src={characterImage(c.id, 'icon')} alt="" width={56} height={56} />
                  {c.label}
                </button>
              ))}
              <button
                type="button"
                role="radio"
                aria-checked={!character}
                className={`character ${!character ? 'selected' : ''}`}
                onClick={() => pickCharacter(null)}
              >
                <span className="character-diy" aria-hidden>
                  ✎
                </span>
                じぶんで作る
              </button>
            </div>
          </div>
          {!character && (
            <>
            <div className="field">
              <span className="label">髪型</span>
              <div className="chips">
                {HAIR_STYLES.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    className={`chip ${avatar.hair === h.id ? 'selected' : ''}`}
                    onClick={() => set({ hair: h.id })}
                  >
                    {h.label}
                  </button>
                ))}
              </div>
            </div>
            <Swatches label="髪の色" colors={HAIR_COLORS} value={avatar.hairColor} onChange={(c) => set({ hairColor: c })} />
            <Swatches label="服の色" colors={OUTFIT_COLORS} value={avatar.outfitColor} onChange={(c) => set({ outfitColor: c })} />
            <Swatches label="肌の色" colors={SKIN_COLORS} value={avatar.skin} onChange={(c) => set({ skin: c })} />
            </>
          )}
          <div className="field">
            <span className="label">机と椅子</span>
            <div className="desk-sets" role="radiogroup" aria-label="机と椅子">
              {DESK_SETS.map((d) => {
                const selected = (avatar.desk ?? DEFAULT_AVATAR.desk) === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`desk-set ${selected ? 'selected' : ''}`}
                    onClick={() => set({ desk: d.id })}
                  >
                    <span className="desk-set-icon" aria-hidden>
                      <i style={{ background: d.top }} />
                      <i style={{ background: d.chair }} />
                      <i style={{ background: d.frame }} />
                    </span>
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      <div className="row end">
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            キャンセル
          </button>
        )}
        <button className="btn primary" disabled={busy || !name.trim()}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
