import { describe, expect, it } from 'vitest';
import { facingOf, floorZ, MOON_FLOOR, route, route3D, routeMoon, stairHeight3D, wanderAt, wanderAt3D, wanderMoon } from '../room/wander';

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

describe('wanderAt3D（3D の家）', () => {
  const T0 = Date.UTC(2026, 11, 10, 12, 0, 0);
  const samples = (uid: string) => Array.from({ length: 24 * 60 * 6 }, (_, i) => wanderAt3D(uid, T0 + i * 10_000, 9.5));

  it('ソファからバルコニーへは階段を上り、右の部屋の前を通る', () => {
    const r = route3D('sofa', 'balcony');
    expect(r.indexOf('stairBottom')).toBeLessThan(r.indexOf('stairTop'));
    expect(r.slice(-2)).toEqual(['studyHall', 'balcony']);
  });

  it('階段の高さは 1 段ずつ上がり、下は 1 階の床・上は 2 階の床', () => {
    expect(stairHeight3D(15)).toBe(0);
    expect(stairHeight3D(14.2)).toBeCloseTo(0.34);
    expect(stairHeight3D(8.3)).toBeCloseTo(3.4);
    expect(stairHeight3D(7)).toBe(3.4);
  });

  it('座る・歩く・立ち止まるがどれも起こり、家の床の上（1 階・階段・2 階）にいる', () => {
    const s = samples('someone');
    expect(new Set(s.map((w) => w.mode))).toEqual(new Set(['sit', 'walk', 'stand']));
    for (const w of s) {
      if (w.mode === 'sit') continue;
      const [x, y, z] = w.at;
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(22);
      expect(z).toBeGreaterThan(0);
      expect(z).toBeLessThan(14);
      const onStairs = z > 5.4 && z < 7.6 && x > 7.3 && x < 15.1;
      if (!onStairs) expect([0, 3.4]).toContain(y);
    }
  });

  it('階段を上って 2 階へ行くことがある', () => {
    const ys = new Set(samples('stairs-check').flatMap((w) => (w.mode === 'walk' ? [Math.round(w.at[1] * 100) / 100] : [])));
    expect(ys.has(3.4)).toBe(true);
    expect([...ys].some((y) => y > 0 && y < 3.4)).toBe(true);
  });

  it('姿が急に遠くへ飛ばない', () => {
    let prev: ReturnType<typeof wanderAt3D> | null = null;
    for (let i = 0; i < 2 * 60 * 60; i++) {
      const w = wanderAt3D('jump-check', T0 + i * 1000, 9.5);
      if (prev && prev.mode !== 'sit' && w.mode !== 'sit') {
        expect(Math.hypot(w.at[0] - prev.at[0], w.at[2] - prev.at[2])).toBeLessThan(1.5);
      }
      prev = w;
    }
  });
});

describe('wanderMoon（月の部屋）', () => {
  const T0 = Date.UTC(2026, 11, 10, 12, 0, 0);
  /** moon3d.ts の 1 人のときのソファの席 */
  const SEAT: [number, number, number] = [-1.317, 1.003, -1.854];
  /** ちゃぶ台の中心と半径（three.js の座標） */
  const TABLE = [0.595, 0.425];
  const samples = (uid: string) => Array.from({ length: 24 * 60 * 6 }, (_, i) => wanderMoon(uid, T0 + i * 10_000, SEAT));

  it('ソファから望遠鏡へは、ソファの右の端を回って後ろを通る', () => {
    expect(routeMoon('sofa', 'telescope')).toEqual(['sofa', 'ringBack', 'ringRight', 'rightEnd', 'helmet', 'backRight', 'telescope']);
    expect(routeMoon('sofa', 'bath')).toEqual(['sofa', 'ringBack', 'ringRight', 'mouth', 'leftEnd', 'bath']);
  });

  it('座る・歩く・立ち止まるがどれも起こり、部屋の中は床の高さ・外は月の地面（0）にいる', () => {
    const s = samples('someone');
    expect(new Set(s.map((w) => w.mode))).toEqual(new Set(['sit', 'walk', 'stand']));
    for (const w of s) {
      if (w.mode === 'sit') continue;
      const [x, y, z] = w.at;
      const r = Math.hypot(x, z);
      // 月のかけら（半径 6.3 × 1.7）の上
      expect(r).toBeLessThan(10);
      expect(y).toBe(r < 1.7 * 4.35 ? MOON_FLOOR : 0);
      // ちゃぶ台（半径 0.6 × 1.7）の上は通らない
      expect(Math.hypot(x - TABLE[0], z - TABLE[1])).toBeGreaterThan(1.0);
    }
  });

  it('外のうさぎのそばまで行くことがある', () => {
    const outside = ['a', 'b', 'c', 'd'].flatMap((u) => samples(u)).some((w) => w.mode !== 'sit' && w.at[1] === 0);
    expect(outside).toBe(true);
  });

  it('姿が急に遠くへ飛ばない', () => {
    let prev: ReturnType<typeof wanderMoon> | null = null;
    for (let i = 0; i < 2 * 60 * 60; i++) {
      const w = wanderMoon('jump-check', T0 + i * 1000, SEAT);
      if (prev && prev.mode !== 'sit' && w.mode !== 'sit') {
        expect(Math.hypot(w.at[0] - prev.at[0], w.at[2] - prev.at[2])).toBeLessThan(1.5);
      }
      prev = w;
    }
  });
});
