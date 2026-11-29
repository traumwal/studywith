/**
 * 画面全体の空（網点のグラデーションと、地平線から立ち上がる網点の入道雲）。
 * 前の部屋「空と水のテラス」の窓の空を、画面全体に広げたもの。
 *
 * - 「ドット」の単位で描き、呼び出し側でドットの大きさに拡大する（にじませない）
 * - 雲は画面より広い帯として 1 度だけ描いておき、横にずらして（端はつなげて）写す。右から左へ流れる
 * - 帯は時間帯と画面の大きさが変わったときだけ描き直す
 */

export type SkyPhase = 'day' | 'evening' | 'night';
type RGB = [number, number, number];

interface SkyPalette {
  top: string;
  bottom: string;
  cloudLight: string;
  cloudMid: string;
  cloudShadow: string;
}

/** 前の部屋と同じ色 */
const PALETTES: Record<SkyPhase, SkyPalette> = {
  day: { top: '#1c56d0', bottom: '#4a92f0', cloudLight: '#fff6ec', cloudMid: '#c4d8f6', cloudShadow: '#7fa6e6' },
  evening: { top: '#2a2f86', bottom: '#f6a066', cloudLight: '#ffe2bc', cloudMid: '#f2a07e', cloudShadow: '#8e5a8e' },
  night: { top: '#050a26', bottom: '#18306e', cloudLight: '#7484b8', cloudMid: '#36468a', cloudShadow: '#1e2a60' },
};

/** 雲が流れる速さ（ドット / ミリ秒）。前の部屋と同じ */
export const SKY_SPEED = 1 / 300;

const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];
const dither = (x: number, y: number, v: number) => v * 16 > BAYER[y & 3][x & 3] + 0.5;

function hexToRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const mix = (a: RGB, b: RGB, k: number): RGB => [0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * k)) as RGB;

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 空の帯（幅 width・高さ height ドット）を描く。幅は画面より広くしておくと、同じ雲がすぐには戻ってこない。
 * 雲は円の集まり。地平線（帯の下端）から立ち上がる入道雲と、空の途中に浮かぶ小さな雲。
 */
export function buildSkyStrip(width: number, height: number, phase: SkyPhase): HTMLCanvasElement {
  const W = Math.max(1, Math.round(width));
  const H = Math.max(1, Math.round(height));
  const pal = PALETTES[phase];
  const top = hexToRgb(pal.top);
  const bottom = hexToRgb(pal.bottom);
  const light = hexToRgb(pal.cloudLight);
  const midC = hexToRgb(pal.cloudMid);
  const dark = hexToRgb(pal.cloudShadow);

  // 雲の形（円の中心と半径）。大きさは画面の高さに合わせる
  const s0 = H / 110;
  const r = rng(42);
  const blobs: [number, number, number][] = [];
  const tower = (cx: number, s: number, n: number) => {
    for (let j = 0; j < 9; j++) blobs.push([cx + (j - 4) * 7 * s, H - 2, 7 * s]);
    for (let i = 0; i < n; i++) {
      const u = (r() - 0.5) * 2;
      const h = r();
      blobs.push([cx + u * 26 * s * (1 - h * 0.55), H - 4 - h * 46 * s * (1 - Math.abs(u) * 0.55), (6 + r() * 7) * s * (1 - h * 0.35)]);
    }
  };
  const puff = (cx: number, cy: number, s: number) => {
    for (let i = 0; i < 7; i++) blobs.push([cx + (r() - 0.5) * 34 * s, cy + (r() - 0.5) * 5 * s, (4 + r() * 4) * s]);
  };
  // 入道雲は帯の幅に合わせて並べる（大・中・小をくり返す）
  const towers = Math.max(3, Math.round(W / (90 * s0)));
  for (let i = 0; i < towers; i++) {
    const kind = i % 3;
    const s = s0 * (kind === 0 ? 1.25 : kind === 1 ? 0.75 : 0.45);
    tower(((i + 0.3 + r() * 0.4) / towers) * W, s, kind === 0 ? 36 : kind === 1 ? 22 : 9);
  }
  const puffs = Math.max(2, Math.round(W / (120 * s0)));
  for (let i = 0; i < puffs; i++) puff(((i + r()) / puffs) * W, H * (0.18 + r() * 0.3), s0 * (0.5 + r() * 0.4));

  // 円ごとに、その範囲のドットだけを調べる（いちばん内側の円の値を残す）
  const best = new Float32Array(W * H);
  const lit = new Float32Array(W * H);
  for (const [bx, by, br] of blobs) {
    const y0 = Math.max(0, Math.floor(by - br));
    const y1 = Math.min(H - 1, Math.ceil(by + br));
    for (let y = y0; y <= y1; y++) {
      for (let xi = Math.floor(bx - br); xi <= Math.ceil(bx + br); xi++) {
        const x = ((xi % W) + W) % W;
        const dx = xi - bx;
        const dy = y - by;
        const q = 1 - (dx * dx + dy * dy) / (br * br);
        const i = y * W + x;
        if (q > best[i]) {
          best[i] = q;
          lit[i] = (-dx * 0.5 - dy) / br; // 左上から光が当たる
        }
      }
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d')!;
  const img = g.createImageData(W, H);
  const d = img.data;
  const steps = 8;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // 空のグラデーションは 8 段階＋網点
      const k = y / H;
      const step = Math.floor(k * steps);
      let col = mix(top, bottom, Math.min(1, (step + (dither(x, y, k * steps - step) ? 1 : 0)) / steps));
      if (phase === 'night' && (x * 73 + y * 151) % 197 === 0) col = [255, 255, 255];
      const i = y * W + x;
      const q = best[i];
      if (q > 0) {
        // ふちは網点で空に溶かす
        const edge = q < 0.18 && !dither(x, y, q / 0.18);
        if (!edge) {
          const v = 0.5 + lit[i] * 0.45 + q * 0.15;
          if (v > 0.66) col = light;
          else if (v > 0.5) col = dither(x, y, (v - 0.5) / 0.16) ? light : midC;
          else if (v > 0.3) col = dither(x, y, (v - 0.3) / 0.2) ? midC : dark;
          else col = dark;
        }
      }
      const j = i * 4;
      d[j] = col[0];
      d[j + 1] = col[1];
      d[j + 2] = col[2];
      d[j + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return canvas;
}

/**
 * 画面に置く空の canvas（ドットの解像度のまま）に、帯を 2 回続けて写す（帯の幅 + 見えている幅）。
 * 呼び出し側はこの canvas を CSS でドットの大きさに拡大し（image-rendering: pixelated）、
 * 雲の流れは CSS の transform で横にずらすだけにする（毎回描き直さないので軽い）
 */
export function paintSkyCanvas(canvas: HTMLCanvasElement, strip: HTMLCanvasElement, visible: number) {
  canvas.width = strip.width + visible;
  canvas.height = strip.height;
  const g = canvas.getContext('2d')!;
  g.drawImage(strip, 0, 0);
  g.drawImage(strip, strip.width, 0);
}

/** 夜の月（ドットで描いた丸。雲と一緒には流れない）。ctx は画面の実ピクセル、dot は 1 ドットの大きさ */
export function drawMoon(ctx: CanvasRenderingContext2D, cw: number, ch: number, dot: number) {
  const mx = Math.round((cw / dot) * 0.82);
  const my = Math.round((ch / dot) * 0.12);
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -4; dx <= 4; dx++) {
      const q = dx * dx + dy * dy;
      if (q > 18) continue;
      ctx.fillStyle = q > 10 ? '#d8d4b8' : '#f6f2d8';
      ctx.fillRect((mx + dx) * dot, (my + dy) * dot, dot, dot);
    }
  }
}
