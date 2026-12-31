import { describe, expect, it } from 'vitest'
import { estimateSkew } from './estimateSkew'
import { deskewImage } from './deskewImage'
import type { RawImage } from '../../types'

// 文字の代わりに小さな黒い四角を並べた、本文ページらしい画像を作る。
// vertical=true で縦書き(列が右から左へ並ぶ)、false で横書き。
function textPage(vertical: boolean, w = 700, h = 1000): RawImage {
  const data = new Uint8ClampedArray(w * h * 4).fill(255)
  const dot = (x0: number, y0: number, s: number) => {
    for (let y = y0; y < y0 + s && y < h; y += 1) {
      for (let x = x0; x < x0 + s && x < w; x += 1) {
        const i = (y * w + x) * 4
        data[i] = data[i + 1] = data[i + 2] = 20
      }
    }
  }
  // 疑似乱数(テストを毎回同じにする)。文字の抜けや行末の長さをばらつかせる。
  let seed = 7
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return seed / 2147483648
  }
  const size = 14
  const pitch = 18
  const lineGap = 30
  if (vertical) {
    for (let x = w - 90; x > 80; x -= lineGap) {
      const len = 0.6 + 0.4 * rand()
      for (let y = 90; y < 90 + (h - 180) * len; y += pitch) if (rand() > 0.08) dot(x, y, size)
    }
  } else {
    for (let y = 90; y < h - 90; y += lineGap) {
      const len = 0.6 + 0.4 * rand()
      for (let x = 80; x < 80 + (w - 160) * len; x += pitch) if (rand() > 0.08) dot(x, y, size)
    }
  }
  return { data, width: w, height: h }
}

// 中身を反時計回りに angle 度傾ける(deskewImage は時計回りに回すので符号を反転して使う)。
function tilt(image: RawImage, angle: number): RawImage {
  return deskewImage(image, -angle, [255, 255, 255])
}

describe('estimateSkew', () => {
  it.each([
    ['横書き', false, 1.5],
    ['横書き', false, -3],
    ['縦書き', true, 2],
    ['縦書き', true, -0.7],
  ])('%s のページの傾き %f° を0.2°以内で推定する', (_label, vertical, angle) => {
    const result = estimateSkew(tilt(textPage(vertical), angle))
    expect(result.angle).toBeCloseTo(angle, 0)
    expect(Math.abs(result.angle - angle)).toBeLessThan(0.2)
    expect(result.uncertain).toBe(false)
  })

  it('傾いていないページは0°付近を返す', () => {
    const result = estimateSkew(textPage(false))
    expect(Math.abs(result.angle)).toBeLessThan(0.1)
  })

  it('文字のない白紙は回さず、要確認にする', () => {
    const blank: RawImage = { data: new Uint8ClampedArray(400 * 600 * 4).fill(255), width: 400, height: 600 }
    const result = estimateSkew(blank)
    expect(result.angle).toBe(0)
    expect(result.uncertain).toBe(true)
  })

  it('推定した角度で deskewImage をかけると、傾きがほぼなくなる', () => {
    const tilted = tilt(textPage(false), 2.5)
    const fixed = deskewImage(tilted, estimateSkew(tilted).angle)
    expect(Math.abs(estimateSkew(fixed).angle)).toBeLessThan(0.2)
  })
})

describe('deskewImage', () => {
  it('角度0なら画素を変えない(コピーを返す)', () => {
    const image = textPage(false, 50, 60)
    const out = deskewImage(image, 0)
    expect(out.data).not.toBe(image.data)
    expect(Array.from(out.data)).toEqual(Array.from(image.data))
  })

  it('大きさを変えず、空いた角を紙の色で埋める', () => {
    const w = 100
    const h = 120
    const data = new Uint8ClampedArray(w * h * 4)
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 240
      data[i + 1] = 230
      data[i + 2] = 210
      data[i + 3] = 255
    }
    const out = deskewImage({ data, width: w, height: h }, 10)
    expect(out.width).toBe(w)
    expect(out.height).toBe(h)
    expect(Array.from(out.data.slice(0, 4))).toEqual([240, 230, 210, 255])
  })
})
