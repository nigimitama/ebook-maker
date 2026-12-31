import type { PageEntry } from '../../types'
import type { OcrResult } from './types'

/** OCR結果の座標がどの傾き補正の角度の画像のものか(古い結果は原本 = 0)。 */
export function ocrRotationOf(result: OcrResult): number {
  return result.rotation ?? 0
}

/**
 * OCRのあとでページの傾き補正の角度が変わったか。変わっていれば、行の枠は今の
 * プレビューとずれるので、OCRをやり直すよう促す。
 */
export function isOcrRotationStale(result: OcrResult | undefined, page: PageEntry): boolean {
  if (!result) return false
  return Math.abs(ocrRotationOf(result) - (page.adjustment.rotation ?? 0)) > 1e-6
}
