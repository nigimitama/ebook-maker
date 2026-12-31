import { DEFAULT_RESIZE_HEIGHT, DEFAULT_RESIZE_WIDTH } from '../types'
import type { AdjustmentParams, RawImage } from '../types'
import { computeTargetSize, resizeImage } from './resizeImage'
import { deskewImage } from './deskew/deskewImage'

export function applyAdjustment(image: RawImage, params: AdjustmentParams): RawImage {
  // 傾き補正を最初に行う。空いた角は紙の色で埋めるので、そのあとの明るさ・
  // コントラストが埋めた部分にも同じようにかかる。画像の大きさは変えない。
  const rotation = params.rotation ?? 0
  const base = rotation === 0 ? image : deskewImage(image, rotation)
  const factor = (100 + params.contrast) / 100
  const src = base.data
  const out = new Uint8ClampedArray(src.length)
  for (let i = 0; i < src.length; i += 4) {
    out[i] = (src[i] - 128) * factor + 128 + params.brightness
    out[i + 1] = (src[i + 1] - 128) * factor + 128 + params.brightness
    out[i + 2] = (src[i + 2] - 128) * factor + 128 + params.brightness
    out[i + 3] = src[i + 3]
  }
  const colorAdjusted: RawImage = { data: out, width: base.width, height: base.height }

  const resizeMode = params.resizeMode ?? 'none'
  if (resizeMode === 'none') return colorAdjusted

  const target = computeTargetSize(
    colorAdjusted.width,
    colorAdjusted.height,
    resizeMode,
    params.resizeWidth ?? DEFAULT_RESIZE_WIDTH,
    params.resizeHeight ?? DEFAULT_RESIZE_HEIGHT,
  )
  return resizeImage(colorAdjusted, target.width, target.height)
}
