import { describe, expect, it } from 'vitest';
import { facingOf, floorZ, route, wanderAt } from '../room/wander';

describe('floorZ', () => {
  it('ロフトは 40、1 階は 0、階段は 1 段 4 ずつ下がる', () => {
    expect(floorZ(30, 30)).toBe(40);
    expect(floorZ(80, 80)).toBe(0);
    expect(floorZ(61, 16)).toBe(40);
    expect(floorZ(65, 16)).toBe(36);
    expect(floorZ(99, 16)).toBe(4);
    expect(floorZ(101, 16)).toBe(0);
  });
});

describe('route', () => {
  it('ソファからロフトへは階段を通る', () => {
    expect(route('sofa', 'loft')).toEqual(['sofa', 'living', 'corner', 'north', 'hall', 'stairBottom', 'stairTop', 'loftEdge', 'loft']);
  });
  it('帰り道は行きの逆', () => {
    expect(route('kitchen', 'sofa')).toEqual([...route('sofa', 'kitchen')].reverse());
  });
});

describe('facingOf', () => {
  it('大きい方の向きに向く', () => {
    expect(facingOf(5, 1)).toBe('xp');
    expect(facingOf(-5, 1)).toBe('xn');
    expect(facingOf(1, 5)).toBe('yp');
    expect(facingOf(1, -5)).toBe('yn');
  });
});

describe('wanderAt', () => {
  const T0 = Date.UTC(2026, 11, 9, 12, 0, 0);
  const samples = (uid: string) => Array.from({ length: 24 * 60 * 6 }, (_, i) => wanderAt(uid, T0 + i * 10_000, 31));

  it('同じ人・同じ時刻なら同じ場所（どの端末でも同じ）', () => {
    expect(wanderAt('a', T0 + 123456, 31)).toEqual(wanderAt('a', T0 + 123456, 31));
  });

  it('座る・歩く・立ち止まるがどれも起こり、歩いているときは床か階段かロフトの上にいる', () => {
    const s = samples('someone');
    const modes = new Set(s.map((w) => w.mode));
    expect(modes).toEqual(new Set(['sit', 'walk', 'stand']));
    for (const w of s) {
      if (w.mode === 'sit') continue;
      const [x, y, z] = w.at;
      expect(z).toBe(floorZ(x, y));
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(140);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(104);
    }
  });

  it('1 回り（15 分）の変わり目はソファに座っているので、姿が飛ばない', () => {
    // 回りの始まりは人ごとにずれているので、少しずつ時刻を進めて、急に遠くへ移らないことを確かめる
    let prev: ReturnType<typeof wanderAt> | null = null;
    for (let i = 0; i < 2 * 60 * 60; i++) {
      const w = wanderAt('jump-check', T0 + i * 1000, 31);
      if (prev && prev.mode !== 'sit' && w.mode !== 'sit') {
        const d = Math.hypot(w.at[0] - prev.at[0], w.at[1] - prev.at[1]);
        expect(d).toBeLessThan(15);
      }
      prev = w;
    }
  });

  it('ロフトへ行くときは階段を上る（途中の段の高さを通る）', () => {
    const zs = new Set(samples('stairs-check').flatMap((w) => (w.mode === 'walk' ? [w.at[2]] : [])));
    expect(zs.has(40)).toBe(true);
    expect([...zs].some((z) => z > 0 && z < 40)).toBe(true);
  });
});
