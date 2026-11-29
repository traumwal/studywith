import { useEffect, useMemo, useRef, useState } from 'react';
import type { Backend } from '../backend';
import { LOG_LIMIT, MESSAGE_LOOKBACK_MS, STAMP_COOLDOWN_MS } from '../constants';
import { mergeMessages } from '../lib/messages';
import { canvasMeasure, CommentScheduler } from '../room/comments';
import { deskSetOf, effectiveStatus, type Seat } from '../room/draw';
import type { Presence, Room, RoomMessage, UserProfile } from '../types';
import { useNow } from './useStudyTimer';

const UNKNOWN_COLOR = '#9aa3b4';

export interface Who {
  name: string;
  /** 吹き出しの四角の色（椅子の色） */
  color: string;
}

/**
 * 入っている部屋のメンバーの在席・流れるコメント・スタンプをまとめて扱う。
 * 家の描画・左上の表示・LOG・部屋のパネルが同じ値を使う。
 */
export function useRoom(backend: Backend, room: Room | null, profile: UserProfile) {
  const myUid = profile.uid;
  const roomId = room?.id ?? null;
  const [presence, setPresence] = useState<Presence[]>([]);
  const now = useNow(30 * 1000);

  useEffect(() => {
    setPresence([]);
    if (!roomId) return;
    return backend.watchPresence(roomId, setPresence);
  }, [backend, roomId]);

  const seats: Seat[] = useMemo(() => {
    if (!room) return [];
    const map = new Map(presence.map((p) => [p.uid, p]));
    return room.memberIds.map((uid) => ({ uid, presence: map.get(uid), isMe: uid === myUid }));
  }, [presence, room, myUid]);

  /** 送った人の名前と、吹き出しの四角の色（椅子の色） */
  const who = (uid: string): Who => {
    if (uid === myUid) return { name: profile.displayName, color: deskSetOf(profile.avatar).chair };
    const p = presence.find((x) => x.uid === uid);
    return p ? { name: p.displayName, color: deskSetOf(p.avatar).chair } : { name: '退出したメンバー', color: UNKNOWN_COLOR };
  };
  const whoRef = useRef(who);
  whoRef.current = who;

  // ───── 流れるコメント ─────
  // 部屋を開いている間に届いたものだけ流す（タブが隠れている間のものは流さず LOG にだけ残す）
  const scheduler = useMemo(() => new CommentScheduler(canvasMeasure), [roomId]);
  const [live, setLive] = useState<RoomMessage[]>([]);
  useEffect(() => {
    setLive([]);
    if (!roomId) return;
    const seen = new Set<string>();
    const since = Date.now() - MESSAGE_LOOKBACK_MS;
    return backend.watchMessages(roomId, since, (list) => {
      const fresh = list.filter((m) => !seen.has(m.id));
      if (!fresh.length) return;
      fresh.forEach((m) => {
        seen.add(m.id);
        if (document.visibilityState !== 'visible') return;
        scheduler.push({ id: m.id, text: m.text, color: whoRef.current(m.senderId).color, auto: m.kind !== 'stamp' });
      });
      setLive((prev) => mergeMessages(prev, fresh, LOG_LIMIT));
    });
  }, [backend, roomId, scheduler]);

  // 2 日より前のスタンプ・自動メッセージを消す（無料プランでも動くよう、部屋を開いた人のアプリが掃除する）
  useEffect(() => {
    if (!roomId) return;
    backend.purgeOldMessages(roomId).catch((e) => console.warn('purge', e));
  }, [backend, roomId]);

  // ───── スタンプ ─────
  const [cooling, setCooling] = useState(false);
  const sendStamp = async (text: string) => {
    if (cooling || !roomId) return;
    setCooling(true);
    setTimeout(() => setCooling(false), STAMP_COOLDOWN_MS);
    try {
      await backend.sendMessage(roomId, { senderId: myUid, kind: 'stamp', text, createdAt: Date.now() });
    } catch (e) {
      console.warn('stamp', e);
    }
  };

  const statuses = seats.map((s) => effectiveStatus(s.presence, now));
  const studyingCount = statuses.filter((s) => s === 'studying').length;
  const homeCount = statuses.filter((s) => s !== 'offline').length;

  return { seats, scheduler, who, live, cooling, sendStamp, studyingCount, homeCount, now };
}
