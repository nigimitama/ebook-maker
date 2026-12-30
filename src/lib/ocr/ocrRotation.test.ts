import { describe, expect, it } from 'vitest'
import { isOcrRotationStale, ocrRotationOf } from './ocrRotation'
import type { OcrResult } from './types'
import type { PageEntry } from '../../types'

const page = (rotation?: number): PageEntry => ({
  id: 'p',
  order: 0,
  blobId: 'b',
  width: 10,
  height: 10,
  adjustment: { brightness: 0, contrast: 0, rotation },
})
const result = (rotation?: number): OcrResult => ({ pageId: 'p', lines: [], modelVersion: 'v', updatedAt: 1, rotation })

describe('ocrRotation', () => {
  it('角度を持たない古い結果は原本(0°)の座標とみなす', () => {
    expect(ocrRotationOf(result())).toBe(0)
    expect(isOcrRotationStale(result(), page())).toBe(false)
    expect(isOcrRotationStale(result(), page(0))).toBe(false)
  })

  it('OCRのあとでページの角度が変わったら古いと判定する', () => {
    expect(isOcrRotationStale(result(1.2), page(1.2))).toBe(false)
    expect(isOcrRotationStale(result(1.2), page(0.8))).toBe(true)
    expect(isOcrRotationStale(result(), page(0.5))).toBe(true)
  })

  it('OCR結果がなければ古くない', () => {
    expect(isOcrRotationStale(undefined, page(3))).toBe(false)
  })
})
