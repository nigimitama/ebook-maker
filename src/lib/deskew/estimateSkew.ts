// スキャン画像の傾き(skew)推定。ブラウザ・Worker でそのまま動く純粋な TypeScript。
//
// 角度の向き: 正 = 中身が反時計回りに傾いている。補正は deskewImage(image, angle) が
// 中で逆回転する(deskewImage.ts を参照)。
//
// 手法(合成した書籍ページ1800枚と実スキャン DISE 2021 の1491枚で評価して選んだ):
// 1. 縦横両方向の射影プロファイル(Postl の方法。Leptonica の pixFindSkew と同系統)。
//    行(横書き)にも列(縦書き)にも合わせ、鋭いほうを採る。精度が高い。
// 2. フーリエ法(jdeskew, MIT License の移植)。精度はやや落ちるが、図や筋に引っ張られにくい。
// 3. 1 と 2 が 0.5° 以内で一致すれば 1 の値。1 の「もう一方の向き」と 2 が一致すればその値。
//    どちらも一致しなければ uncertain=true にして 2 の値(または 0)を返す。
//
// 依存なし。重い処理は数百ミリ秒程度なので、Worker で呼ぶことを想定している。

export interface RawImageLike {
  data: Uint8ClampedArray | Uint8Array // RGBA
  width: number
  height: number
}

export interface SkewOptions {
  /** 探す角度の範囲(±度)。既定 15 */
  maxAngle?: number
  /** 射影プロファイルで使う縮小後の長辺。既定 1200 */
  ppLongSide?: number
  /** フーリエ法で使う縮小後の長辺。既定 1024 */
  fourierLongSide?: number
  /** 2つの推定が一致したとみなす差(度)。既定 0.5 */
  agreeTol?: number
  /** 一致しないときの扱い。'fourier' = フーリエ法の値を使う(既定), 'zero' = 回さない */
  onDisagree?: 'fourier' | 'zero'
}

export interface SkewResult {
  /** 推定した傾き(度)。正 = 反時計回り */
  angle: number
  /** 2つの方法が一致しなかった。UI で「要確認」にするとよい */
  uncertain: boolean
  /** どの推定を採ったか */
  source: 'pp' | 'pp_other_axis' | 'fourier' | 'none'
  details: {
    pp: { angle: number; axis: 'h' | 'v'; confidence: number }
    ppOther: { angle: number; axis: 'h' | 'v'; confidence: number }
    fourier: number
  }
}

export function estimateSkew(image: RawImageLike, opts: SkewOptions = {}): SkewResult {
  const gray = toGray(image)
  return estimateSkewGray(gray, image.width, image.height, opts)
}

export function estimateSkewGray(gray: Uint8Array, width: number, height: number, opts: SkewOptions = {}): SkewResult {
  const maxAngle = opts.maxAngle ?? 15
  const tol = opts.agreeTol ?? 0.5
  const pp = projectionProfileSkew(gray, width, height, opts.ppLongSide ?? 1200, maxAngle)
  const fourier = fourierSkew(gray, width, height, opts.fourierLongSide ?? 1024, maxAngle)
  const details = { pp: pp.best, ppOther: pp.other, fourier }
  if (pp.points < 50) {
    return { angle: 0, uncertain: true, source: 'none', details }
  }
  if (Math.abs(pp.best.angle - fourier) <= tol) {
    return { angle: pp.best.angle, uncertain: false, source: 'pp', details }
  }
  if (Math.abs(pp.other.angle - fourier) <= tol) {
    return { angle: pp.other.angle, uncertain: false, source: 'pp_other_axis', details }
  }
  if ((opts.onDisagree ?? 'fourier') === 'fourier') {
    return { angle: fourier, uncertain: true, source: 'fourier', details }
  }
  return { angle: 0, uncertain: true, source: 'none', details }
}

// ------------------------------------------------------------------ 前処理

export function toGray(image: RawImageLike): Uint8Array {
  const { data, width, height } = image
  const out = new Uint8Array(width * height)
  for (let i = 0, j = 0; j < out.length; i += 4, j++) {
    // OpenCV の BGR2GRAY と同じ係数
    out[j] = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2])
  }
  return out
}

/** 面積平均で縮小する(OpenCV の INTER_AREA 相当)。拡大はしない。 */
export function downscaleArea(src: Uint8Array, w: number, h: number, longSide: number) {
  const s = longSide / Math.max(w, h)
  if (s >= 1) return { data: src, width: w, height: h, scale: 1 }
  const nw = Math.round(w * s)
  const nh = Math.round(h * s)
  const tmp = new Float32Array(nw * h)
  resample1d(src, w, h, nw, tmp, true)
  const out = new Float32Array(nw * nh)
  resample1d(tmp, nw, h, nh, out, false)
  const res = new Uint8Array(nw * nh)
  for (let i = 0; i < res.length; i++) res[i] = Math.min(255, Math.max(0, Math.round(out[i])))
  return { data: res, width: nw, height: nh, scale: s }
}

function resample1d(src: ArrayLike<number>, w: number, h: number, n: number, dst: Float32Array, horizontal: boolean) {
  const len = horizontal ? w : h
  const f = len / n
  const lines = horizontal ? h : w
  for (let i = 0; i < n; i++) {
    // 出力 i は入力区間 [a, b) の平均
    const a = i * f
    const b = Math.min(len, (i + 1) * f)
    const k0 = Math.floor(a)
    const k1 = Math.min(len - 1, Math.ceil(b) - 1)
    for (let l = 0; l < lines; l++) {
      let sum = 0
      for (let k = k0; k <= k1; k++) {
        const wt = Math.min(b, k + 1) - Math.max(a, k)
        sum += (horizontal ? src[l * w + k] : src[k * w + l]) * wt
      }
      dst[horizontal ? l * n + i : i * w + l] = sum / (b - a)
    }
  }
}

/** 1次元の最小/最大フィルタ(窓は中心、はみ出した部分は無視)。van Herk/Gil-Werman で O(n)。 */
function minMax1d(src: Uint8Array, w: number, h: number, k: number, horizontal: boolean, isMax: boolean): Uint8Array {
  const out = new Uint8Array(src.length)
  if (k <= 1) {
    out.set(src)
    return out
  }
  const len = horizontal ? w : h
  const lines = horizontal ? h : w
  const r = Math.floor(k / 2)
  const pad = len + 2 * k
  const buf = new Uint8Array(pad)
  const g = new Uint8Array(pad)
  const hh = new Uint8Array(pad)
  const fill = isMax ? 0 : 255
  const op = isMax ? (a: number, b: number) => (a > b ? a : b) : (a: number, b: number) => (a < b ? a : b)
  for (let l = 0; l < lines; l++) {
    buf.fill(fill)
    for (let i = 0; i < len; i++) buf[i + k] = horizontal ? src[l * w + i] : src[i * w + l]
    for (let i = 0; i < pad; i++) g[i] = i % k === 0 ? buf[i] : op(g[i - 1], buf[i])
    for (let i = pad - 1; i >= 0; i--) hh[i] = i % k === k - 1 || i === pad - 1 ? buf[i] : op(hh[i + 1], buf[i])
    for (let i = 0; i < len; i++) {
      // 窓 [i - r, i - r + k - 1](元座標)→ buf 座標で +k
      const a = i - r + k
      const b = a + k - 1
      const v = op(hh[a], g[b])
      if (horizontal) out[l * w + i] = v
      else out[i * w + l] = v
    }
  }
  return out
}

function dilateRect(src: Uint8Array, w: number, h: number, kx: number, ky: number) {
  return minMax1d(minMax1d(src, w, h, kx, true, true), w, h, ky, false, true)
}
function erodeRect(src: Uint8Array, w: number, h: number, kx: number, ky: number) {
  return minMax1d(minMax1d(src, w, h, kx, true, false), w, h, ky, false, false)
}
function closeRect(src: Uint8Array, w: number, h: number, kx: number, ky: number) {
  return erodeRect(dilateRect(src, w, h, kx, ky), w, h, kx, ky)
}
function openRect(src: Uint8Array, w: number, h: number, kx: number, ky: number) {
  return dilateRect(erodeRect(src, w, h, kx, ky), w, h, kx, ky)
}

function otsu(src: Uint8Array): number {
  const hist = new Float64Array(256)
  for (let i = 0; i < src.length; i++) hist[src[i]]++
  const n = src.length
  let sum = 0
  for (let i = 0; i < 256; i++) sum += i * hist[i]
  let sumB = 0
  let wB = 0
  let best = 0
  let th = 0
  for (let t = 0; t < 256; t++) {
    wB += hist[t]
    if (wB === 0) continue
    const wF = n - wB
    if (wF === 0) break
    sumB += t * hist[t]
    const mB = sumB / wB
    const mF = (sum - sumB) / wF
    const between = wB * wF * (mB - mF) * (mB - mF)
    if (between > best) {
      best = between
      th = t
    }
  }
  return th
}

/** インク=1 の2値画像。背景(大きなクロージング)で割って照明むらをならしてから大津。 */
export function binarize(gray: Uint8Array, w: number, h: number): Uint8Array {
  const k = Math.max(15, Math.floor(Math.min(w, h) / 20) | 1)
  const bg = closeRect(gray, w, h, k, k)
  const norm = new Uint8Array(gray.length)
  for (let i = 0; i < gray.length; i++) {
    norm[i] = Math.min(255, Math.max(0, Math.floor((gray[i] / Math.max(bg[i], 1)) * 255)))
  }
  const t = otsu(norm)
  const bw = new Uint8Array(gray.length)
  for (let i = 0; i < gray.length; i++) bw[i] = norm[i] <= t ? 1 : 0
  return bw
}

interface Components {
  labels: Int32Array
  n: number
  // 各成分の外接矩形と面積(index 0 は背景で未使用)
  x0: Int32Array
  y0: Int32Array
  x1: Int32Array
  y1: Int32Array
  area: Int32Array
}

/** 8近傍の連結成分(2パス + union-find)。 */
export function connectedComponents(bin: Uint8Array, w: number, h: number): Components {
  const labels = new Int32Array(w * h)
  const parent: number[] = [0]
  const find = (a: number) => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]]
      a = parent[a]
    }
    return a
  }
  const union = (a: number, b: number) => {
    a = find(a)
    b = find(b)
    if (a !== b) parent[Math.max(a, b)] = Math.min(a, b)
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (!bin[i]) continue
      let l = 0
      // 左・左上・上・右上の4近傍(配列を作らずに見る)
      for (let q = 0; q < 4; q++) {
        let v = 0
        if (q === 0) v = x > 0 ? labels[i - 1] : 0
        else if (q === 1) v = y > 0 && x > 0 ? labels[i - w - 1] : 0
        else if (q === 2) v = y > 0 ? labels[i - w] : 0
        else v = y > 0 && x < w - 1 ? labels[i - w + 1] : 0
        if (!v) continue
        if (!l) l = v
        else if (v !== l) union(l, v)
      }
      if (!l) {
        l = parent.length
        parent.push(l)
      }
      labels[i] = l
    }
  }
  const remap = new Int32Array(parent.length)
  let n = 0
  for (let l = 1; l < parent.length; l++) {
    const r = find(l)
    if (r === l) remap[l] = ++n
  }
  for (let l = 1; l < parent.length; l++) remap[l] = remap[find(l)]
  const x0 = new Int32Array(n + 1).fill(w)
  const y0 = new Int32Array(n + 1).fill(h)
  const x1 = new Int32Array(n + 1).fill(-1)
  const y1 = new Int32Array(n + 1).fill(-1)
  const area = new Int32Array(n + 1)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (!labels[i]) continue
      const l = remap[labels[i]]
      labels[i] = l
      area[l]++
      if (x < x0[l]) x0[l] = x
      if (x > x1[l]) x1[l] = x
      if (y < y0[l]) y0[l] = y
      if (y > y1[l]) y1[l] = y
    }
  }
  return { labels, n, x0, y0, x1, y1, area }
}

/** 紙の外(スキャナの暗い背景)を消す。縁に接する大きな暗い領域をインクから除く。 */
function removeBorderDark(gray: Uint8Array, bw: Uint8Array, w: number, h: number): Uint8Array {
  const dark = new Uint8Array(gray.length)
  for (let i = 0; i < gray.length; i++) dark[i] = gray[i] < 90 ? 1 : 0
  const cc = connectedComponents(dark, w, h)
  const kill = new Uint8Array(cc.n + 1)
  let any = false
  for (let l = 1; l <= cc.n; l++) {
    const touches = cc.x0[l] === 0 || cc.y0[l] === 0 || cc.x1[l] >= w - 1 || cc.y1[l] >= h - 1
    if (touches && cc.area[l] > 0.002 * w * h) {
      kill[l] = 1
      any = true
    }
  }
  if (!any) return bw
  const m = new Uint8Array(gray.length)
  for (let i = 0; i < m.length; i++) m[i] = kill[cc.labels[i]]
  const md = dilateRect(m, w, h, 5, 5)
  const out = bw.slice()
  for (let i = 0; i < out.length; i++) if (md[i]) out[i] = 0
  return out
}

/** 文字くらいの大きさの連結成分だけ残す(ゴミ・写真・枠を除く)。 */
function cleanComponents(bw: Uint8Array, w: number, h: number): Uint8Array {
  const cc = connectedComponents(bw, w, h)
  const keep = new Uint8Array(cc.n + 1)
  for (let l = 1; l <= cc.n; l++) {
    const ww = cc.x1[l] - cc.x0[l] + 1
    const hh = cc.y1[l] - cc.y0[l] + 1
    keep[l] = cc.area[l] >= 3 && ww < w * 0.15 && hh < h * 0.15 && cc.area[l] < 0.02 * w * h ? 1 : 0
  }
  const out = new Uint8Array(bw.length)
  for (let i = 0; i < out.length; i++) out[i] = keep[cc.labels[i]]
  return out
}

/** 画像の軸にぴったり平行な長く細い線(スキャナの筋など)と、画像の縁の帯を消す。 */
function removeAxisLines(bw: Uint8Array, w: number, h: number, frac = 0.3, edge = 0.015, maxThick = 3): Uint8Array {
  const out = bw.slice()
  for (const vertical of [true, false]) {
    const L = Math.floor((vertical ? h : w) * frac)
    let m = vertical ? closeRect(bw, w, h, 1, 5) : closeRect(bw, w, h, 5, 1)
    m = vertical ? openRect(m, w, h, 1, L) : openRect(m, w, h, L, 1)
    const cc = connectedComponents(m, w, h)
    if (cc.n === 0) continue
    const thin = new Uint8Array(cc.n + 1)
    for (let l = 1; l <= cc.n; l++) {
      const thick = vertical ? cc.x1[l] - cc.x0[l] + 1 : cc.y1[l] - cc.y0[l] + 1
      thin[l] = thick <= maxThick ? 1 : 0
    }
    const t = new Uint8Array(m.length)
    for (let i = 0; i < t.length; i++) t[i] = thin[cc.labels[i]]
    const td = dilateRect(t, w, h, 3, 3)
    for (let i = 0; i < out.length; i++) if (td[i]) out[i] = 0
  }
  const e = Math.max(2, Math.floor(edge * Math.min(w, h)))
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (y < e || y >= h - e || x < e || x >= w - e) out[y * w + x] = 0
    }
  }
  return out
}

// ------------------------------------------------------------------ 射影プロファイル

function ppScore(xs: Float64Array, ys: Float64Array, angDeg: number, axis: 'h' | 'v', hist: Float64Array, v: Float64Array): number {
  const a = (-angDeg * Math.PI) / 180
  const s = Math.sin(a)
  const c = Math.cos(a)
  const n = xs.length
  let min = Infinity
  for (let i = 0; i < n; i++) {
    const t = axis === 'h' ? -xs[i] * s + ys[i] * c : xs[i] * c + ys[i] * s
    v[i] = t
    if (t < min) min = t
  }
  let maxBin = 0
  for (let i = 0; i < n; i++) {
    const b = Math.floor(v[i] - min)
    hist[b]++
    if (b > maxBin) maxBin = b
  }
  let score = 0
  for (let b = 0; b < maxBin; b++) {
    const d = hist[b + 1] - hist[b]
    score += d * d
  }
  hist.fill(0, 0, maxBin + 1)
  return score
}

function ppSearch(xs: Float64Array, ys: Float64Array, axis: 'h' | 'v', maxAngle: number, histLen: number) {
  const step = 0.5
  const fine = 0.05
  const hist = new Float64Array(histLen)
  const buf = new Float64Array(xs.length)
  const scores: number[] = []
  const angs: number[] = []
  for (let a = -maxAngle; a <= maxAngle + 1e-9; a += step) {
    angs.push(a)
    scores.push(ppScore(xs, ys, a, axis, hist, buf))
  }
  let bi = 0
  for (let i = 1; i < scores.length; i++) if (scores[i] > scores[bi]) bi = i
  const a0 = angs[bi]
  const fa: number[] = []
  const fs: number[] = []
  for (let a = a0 - step; a <= a0 + step + 1e-9; a += fine) {
    fa.push(a)
    fs.push(ppScore(xs, ys, a, axis, hist, buf))
  }
  let j = 0
  for (let i = 1; i < fs.length; i++) if (fs[i] > fs[j]) j = i
  let best = fa[j]
  if (j > 0 && j < fs.length - 1) {
    const den = fs[j - 1] - 2 * fs[j] + fs[j + 1]
    if (den !== 0) best += ((0.5 * (fs[j - 1] - fs[j + 1])) / den) * fine
  }
  const sorted = [...scores].sort((p, q) => p - q)
  const mid = sorted.length >> 1
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  return { angle: best, confidence: scores[bi] / (median + 1e-9), axis }
}

/** 縦横両方向の射影プロファイル。best は鋭いほう、other はもう一方の向き。 */
export function projectionProfileSkew(gray: Uint8Array, w: number, h: number, longSide = 1200, maxAngle = 15) {
  const small = downscaleArea(gray, w, h, longSide)
  const W = small.width
  const H = small.height
  let bw = binarize(small.data, W, H)
  bw = removeBorderDark(small.data, bw, W, H)
  bw = cleanComponents(bw, W, H)
  bw = removeAxisLines(bw, W, H)
  let count = 0
  for (let i = 0; i < bw.length; i++) count += bw[i]
  const maxPts = 150000
  const stride = Math.max(1, Math.ceil(count / maxPts)) // 多すぎるときは間引く(決定的)
  const n = Math.ceil(count / stride)
  const xs = new Float64Array(n)
  const ys = new Float64Array(n)
  let k = 0
  let seen = 0
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!bw[y * W + x]) continue
      if (seen++ % stride === 0 && k < n) {
        xs[k] = x
        ys[k] = y
        k++
      }
    }
  }
  const empty = { angle: 0, confidence: 0, axis: 'h' as const }
  if (k < 50) return { best: empty, other: { ...empty, axis: 'v' as const }, points: k }
  const histLen = Math.ceil(Math.hypot(W, H)) + 2
  const rh = ppSearch(xs.subarray(0, k), ys.subarray(0, k), 'h', maxAngle, histLen)
  const rv = ppSearch(xs.subarray(0, k), ys.subarray(0, k), 'v', maxAngle, histLen)
  const [best, other] = rh.confidence >= rv.confidence ? [rh, rv] : [rv, rh]
  return { best, other, points: k }
}

// ------------------------------------------------------------------ フーリエ法(jdeskew の移植)
// 元: https://github.com/phamquiluan/jdeskew (MIT License)
// 以下は jdeskew のライセンス表示(この節の移植部分に適用される):
//
// MIT License
//
// Copyright (c) 2022 Luan Pham
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
// 違い: FFT の大きさを2のべき乗にしている。角度の向きを本モジュールの約束(正=反時計回り)に合わせている。

function gaussianKernel(ksize: number): Float64Array {
  const sigma = 0.3 * ((ksize - 1) * 0.5 - 1) + 0.8 // OpenCV の既定
  const k = new Float64Array(ksize)
  const r = (ksize - 1) / 2
  let s = 0
  for (let i = 0; i < ksize; i++) {
    k[i] = Math.exp(-((i - r) * (i - r)) / (2 * sigma * sigma))
    s += k[i]
  }
  for (let i = 0; i < ksize; i++) k[i] /= s
  return k
}

/** OpenCV の adaptiveThreshold(src, 255, GAUSSIAN_C, THRESH_BINARY, block, C) 相当。境界は端の複製。 */
function adaptiveThresholdGaussian(src: Uint8Array, w: number, h: number, block: number, C: number): Uint8Array {
  const k = gaussianKernel(block)
  const r = (block - 1) / 2
  const tmp = new Float64Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0
      for (let i = -r; i <= r; i++) s += k[i + r] * src[y * w + Math.min(w - 1, Math.max(0, x + i))]
      tmp[y * w + x] = s
    }
  }
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0
      for (let i = -r; i <= r; i++) s += k[i + r] * tmp[Math.min(h - 1, Math.max(0, y + i)) * w + x]
      out[y * w + x] = src[y * w + x] > Math.round(s) - C ? 255 : 0
    }
  }
  return out
}

/** その場で計算する基数2の FFT。 */
function fft1d(re: Float64Array, im: Float64Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      let t = re[i]
      re[i] = re[j]
      re[j] = t
      t = im[i]
      im[i] = im[j]
      im[j] = t
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    const wr = Math.cos(ang)
    const wi = Math.sin(ang)
    for (let i = 0; i < n; i += len) {
      let cr = 1
      let ci = 0
      for (let j = 0; j < len / 2; j++) {
        const a = i + j
        const b = a + len / 2
        const xr = re[b] * cr - im[b] * ci
        const xi = re[b] * ci + im[b] * cr
        re[b] = re[a] - xr
        im[b] = im[a] - xi
        re[a] += xr
        im[a] += xi
        const ncr = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = ncr
      }
    }
  }
}

export function fourierSkew(gray: Uint8Array, w: number, h: number, longSide = 1024, maxAngle = 15): number {
  const small = downscaleArea(gray, w, h, longSide)
  const W = small.width
  const H = small.height
  const inv = new Uint8Array(small.data.length)
  for (let i = 0; i < inv.length; i++) inv[i] = 255 - small.data[i]
  const bin = adaptiveThresholdGaussian(inv, W, H, 15, -10)
  let N = 1
  while (N < Math.max(W, H)) N <<= 1
  // 行ごとの FFT
  const re = new Float64Array(N * N)
  const im = new Float64Array(N * N)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) re[y * N + x] = bin[y * W + x]
  const rr = new Float64Array(N)
  const ri = new Float64Array(N)
  for (let y = 0; y < H; y++) {
    // 0 の行は変換しても 0
    rr.set(re.subarray(y * N, y * N + N))
    ri.fill(0)
    fft1d(rr, ri)
    re.set(rr, y * N)
    im.set(ri, y * N)
  }
  // 列ごとの FFT と振幅(fftshift 済みの位置に置く)
  const mag = new Float64Array(N * N)
  const half = N / 2
  for (let x = 0; x < N; x++) {
    for (let y = 0; y < N; y++) {
      rr[y] = re[y * N + x]
      ri[y] = im[y * N + x]
    }
    fft1d(rr, ri)
    const sx = (x + half) % N
    for (let y = 0; y < N; y++) {
      const sy = (y + half) % N
      mag[sy * N + sx] = Math.hypot(rr[y], ri[y])
    }
  }
  // 中心から各角度へ伸ばした半直線上の振幅の和が最大の角度
  const c = half
  const steps = Math.floor(maxAngle * 20 * 2)
  let bestSum = -1
  let bestT = 0
  for (let i = 0; i < steps; i++) {
    const t = ((-maxAngle + (2 * maxAngle * i) / (steps - 1)) * Math.PI) / 180
    const ct = Math.cos(t)
    const st = Math.sin(t)
    let s = 0
    for (let x = 0; x < half; x++) {
      const yy = c + Math.trunc(x * ct)
      const xx = c + Math.trunc(-x * st)
      if (yy >= 0 && yy < N && xx >= 0 && xx < N) s += mag[yy * N + xx]
    }
    if (s > bestSum) {
      bestSum = s
      bestT = t
    }
  }
  const a = (bestT * 180) / Math.PI
  if (a === -maxAngle) return 0
  return -a // jdeskew は時計回りが正なので反転
}
