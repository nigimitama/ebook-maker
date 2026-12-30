// 型チェックは tsconfig.worker.json が担当し、DOMの代わりにWebWorkerのlibを
// 与える(exportWorker.ts / ocrWorker.ts と同じ理由)。
import { estimateSkew } from '../lib/deskew/estimateSkew'
import type { SkewWorkerRequest, SkewWorkerResponse } from '../lib/deskew/deskewMessages'
import { fitWithin, PREVIEW_MAX_EDGE } from '../lib/previewSizes'

function post(message: SkewWorkerResponse): void {
  ;(self as unknown as Worker).postMessage(message)
}

// 推定器は内部で長辺1200px(射影プロファイル)・1024px(フーリエ法)に縮小するので、
// プレビューと同じ長辺1200pxでデコードすれば精度は変わらない。createImageBitmap が
// デコード時に縮小するので、原本のフル解像度の画素は作らない。
async function decodeForEstimate(request: SkewWorkerRequest) {
  const target = fitWithin(request.width, request.height, PREVIEW_MAX_EDGE)
  const bitmap = await createImageBitmap(request.blob, {
    resizeWidth: target.width,
    resizeHeight: target.height,
    resizeQuality: 'high',
  })
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('OffscreenCanvas 2D context unavailable')
    ctx.drawImage(bitmap, 0, 0)
    return ctx.getImageData(0, 0, bitmap.width, bitmap.height)
  } finally {
    bitmap.close()
  }
}

self.onmessage = async (event: MessageEvent<SkewWorkerRequest>) => {
  const { id } = event.data
  try {
    const image = await decodeForEstimate(event.data)
    const result = estimateSkew(image)
    post({ id, ok: true, angle: result.angle, uncertain: result.uncertain })
  } catch (error) {
    post({ id, ok: false, error: error instanceof Error ? error.message : String(error) })
  }
}
