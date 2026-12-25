import { describe, expect, it } from 'vitest';
import { meteorGap, meteorShape } from '../room/meteors';

describe('流れ星', () => {
  it('最初は開いて 2〜4 秒、あとは 5〜13 秒ごと（ときどきすぐ続けて 1 本）', () => {
    expect(meteorGap(true, 0, 0)).toBe(2);
    expect(meteorGap(true, 1, 1)).toBe(4);
    expect(meteorGap(false, 0, 0.5)).toBe(5);
    expect(meteorGap(false, 1, 0.5)).toBe(13);
    expect(meteorGap(false, 1, 0.1)).toBeLessThan(1);
  });

  it('頭は道の上を進み、尾はいつも頭より後ろ。出始めと終わりは暗い', () => {
    let prev = -1;
    for (let i = 0; i <= 100; i++) {
      const s = meteorShape(i / 100);
      expect(s.head).toBeGreaterThanOrEqual(prev);
      expect(s.tail).toBeLessThanOrEqual(s.head);
      expect(s.tail).toBeGreaterThanOrEqual(0);
      expect(s.alpha).toBeGreaterThanOrEqual(0);
      expect(s.alpha).toBeLessThanOrEqual(1);
      prev = s.head;
    }
    expect(meteorShape(0).alpha).toBe(0);
    expect(meteorShape(1).alpha).toBe(0);
    expect(meteorShape(1).head).toBe(1);
  });
});
