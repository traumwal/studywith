import { describe, expect, it } from 'vitest';
import { HIT, mochiPose } from '../room/mochitsuki';

describe('もちつき', () => {
  const us = Array.from({ length: 401 }, (_, i) => i / 400);

  it('きねは HIT でいちばん下まで下り、その後に上がる', () => {
    const low = Math.min(...us.map((u) => mochiPose(u).kine));
    expect(mochiPose(HIT).kine).toBeCloseTo(low);
    expect(mochiPose(0.6).kine).toBeGreaterThan(0.3);
  });

  it('ふり下ろすのは、ふり上げるより速い', () => {
    const up = us.filter((u) => u < 0.45).length;
    const down = us.filter((u) => u >= 0.7 && u < HIT).length;
    expect(down).toBeLessThan(up / 2);
  });

  it('きねが下にある間は、もう 1 匹は身を乗り出さない（手をつかない）', () => {
    for (const u of us) {
      const p = mochiPose(u);
      if (p.kine < 0) expect(p.leanB).toBeGreaterThan(-0.05);
    }
  });

  it('もちは当たった瞬間にいちばんつぶれ、1 回りの間に戻る', () => {
    const at = mochiPose(HIT).squash;
    expect(at).toBeGreaterThan(0.2);
    for (const u of us) expect(mochiPose(u).squash).toBeLessThanOrEqual(at + 1e-9);
    expect(mochiPose(0.999).squash).toBeLessThan(0.05);
    expect(mochiPose(0.1).squash).toBe(0);
  });

  it('1 回りでつながっている（u = 0 と 1 が同じ姿勢）', () => {
    expect(mochiPose(0)).toEqual(mochiPose(1));
  });
});
