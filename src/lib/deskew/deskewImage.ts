// 画像を回転して傾きを直す。大きさは元のまま(はみ出した角は切れる、空いた角は背景色で埋める)。
// 書籍のスキャンは余白があるので、通常の補正角(数度以内)なら本文は切れない。

import type { RawImageLike } from './estimateSkew'

/**
 * estimateSkew の角度(正 = 中身が反時計回りに傾いている)を打ち消すように回す。
 * 双線形補間。fill を省くと、画像の四辺の明るい側の色(紙の色)で埋める。
 */
export function deskewImage(
  image: RawImageLike,
  skewDeg: number,
  fill?: [number, number, number],
): { data: Uint8ClampedArray; width: number; height: number } {
  const { width: w, height: h, data } = image
  const out = new Uint8ClampedArray(w * h * 4)
  if (Math.abs(skewDeg) < 1e-3) {
    out.set(data)
    return { data: out, width: w, height: h }
  }
  const bg = fill ?? paperColor(image)
  // 出力画素 (x, y) に対応する入力位置: 中身を -skew 回した画像を作るので、入力は +skew 側を見る
  const t = (skewDeg * Math.PI) / 180
  const c = Math.cos(t)
  const s = Math.sin(t)
  const cx = (w - 1) / 2
  const cy = (h - 1) / 2
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = x - cx
      const dy = y - cy
      // 出力は入力を時計回りに skew 回したもの。逆に、入力位置は出力位置を反時計回りに回した所
      // (画像座標は y が下向きなので、見た目の反時計回りは [c, s; -s, c])
      const sx = c * dx + s * dy + cx
      const sy = -s * dx + c * dy + cy
      const o = (y * w + x) * 4
      const x0 = Math.floor(sx)
      const y0 = Math.floor(sy)
      if (x0 < 0 || y0 < 0 || x0 >= w - 1 || y0 >= h - 1) {
        out[o] = bg[0]
        out[o + 1] = bg[1]
        out[o + 2] = bg[2]
        out[o + 3] = 255
        continue
      }
      const fx = sx - x0
      const fy = sy - y0
      const i00 = (y0 * w + x0) * 4
      const i10 = i00 + 4
      const i01 = i00 + w * 4
      const i11 = i01 + 4
      for (let ch = 0; ch < 4; ch++) {
        const top = data[i00 + ch] * (1 - fx) + data[i10 + ch] * fx
        const bot = data[i01 + ch] * (1 - fx) + data[i11 + ch] * fx
        out[o + ch] = top * (1 - fy) + bot * fy
      }
    }
  }
  return { data: out, width: w, height: h }
}

/** 四辺の画素のうち明るい半分の平均色を紙の色とみなす。 */
function paperColor(image: RawImageLike): [number, number, number] {
  const { width: w, height: h, data } = image
  const px: number[][] = []
  const push = (x: number, y: number) => {
    const i = (y * w + x) * 4
    px.push([data[i], data[i + 1], data[i + 2]])
  }
  const step = Math.max(1, Math.floor(Math.max(w, h) / 200))
  for (let x = 0; x < w; x += step) {
    push(x, 0)
    push(x, h - 1)
  }
  for (let y = 0; y < h; y += step) {
    push(0, y)
    push(w - 1, y)
  }
  px.sort((a, b) => b[0] + b[1] + b[2] - (a[0] + a[1] + a[2]))
  const top = px.slice(0, Math.max(1, px.length >> 1))
  const m = [0, 0, 0]
  for (const p of top) for (let k = 0; k < 3; k++) m[k] += p[k]
  return [Math.round(m[0] / top.length), Math.round(m[1] / top.length), Math.round(m[2] / top.length)]
}
