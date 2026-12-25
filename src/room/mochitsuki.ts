/**
 * 月の部屋のもちつき（外のうさぎ 2 匹）の動き。1 回りの中の割合 u（0〜1）から姿勢を決める。
 * きねをふり上げる → 上で止める → ふり下ろす（もちがつぶれる）→ きねが上がっている間に、
 * もう 1 匹が身を乗り出してもちを返す。
 */

/** 1 回り（1 回つく）の秒数 */
export const MOCHI_PERIOD = 2;

/** きねの角度（ラジアン）。0 が Blender で組んだふり上げた形、+ がもっと上、- が下（もちに当たるのは STRIKE） */
const TOP = 0.35;
const STRIKE = -0.8;
/** ふり下ろしてもちに当たる時（u） */
export const HIT = 0.82;

const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - 2 * (1 - x) * (1 - x));
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
/** a〜b の間だけ 0→1→0 と山になる */
const bump = (u: number, a: number, b: number) => (u <= a || u >= b ? 0 : Math.sin((Math.PI * (u - a)) / (b - a)));

export type MochiPose = {
  /** きねと腕の角度（肩のまわり） */
  kine: number;
  /** つくうさぎの前への傾き（- が前） */
  leanA: number;
  /** 返すうさぎの前への傾き（- が前） */
  leanB: number;
  /** もちのつぶれ具合（0 がふつう） */
  squash: number;
};

export function mochiPose(u: number): MochiPose {
  u -= Math.floor(u);
  let kine: number;
  if (u < 0.45) kine = STRIKE + (TOP - STRIKE) * ease(u / 0.45);
  else if (u < 0.7) kine = TOP + 0.03 * Math.sin(((u - 0.45) / 0.25) * Math.PI);
  else if (u < HIT) {
    const x = (u - 0.7) / (HIT - 0.7);
    kine = TOP + (STRIKE - TOP) * x * x; // だんだん速く
  } else kine = STRIKE;
  // つくうさぎは、ふり下ろすときに少し前へかがむ
  const leanA = -0.12 * clamp01((TOP - kine) / (TOP - STRIKE));
  // 返すうさぎは、きねが上がりきった間だけ身を乗り出す
  const leanB = -0.42 * bump(u, 0.3, 0.66);
  // 当たった瞬間につぶれて、ゆっくり戻る。返すときも少しへこむ
  const hit = u >= HIT ? 0.28 * Math.exp(-(u - HIT) * 22) : 0;
  const squash = hit + 0.08 * bump(u, 0.38, 0.58);
  return { kine, leanA, leanB, squash };
}
