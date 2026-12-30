export interface Box {
  x: number
  y: number
  w: number
  h: number
} // 原本画像のpx座標(傾き補正をかけてOCRした結果では、補正後の画像のpx座標。OcrResult.rotation を参照)

export interface Detection extends Box {
  score: number
  classId: number
  charCount?: number
}

export interface OcrLine extends Box {
  id: string
  text: string
  edited: boolean
  /** 読み順推定で割り当てたブロック(段落)ID。手動追加した行やブロック未使用時はundefined。 */
  blockId?: string
}

export interface OcrResult {
  pageId: string
  lines: OcrLine[] // 配列順が読み順
  modelVersion: string
  updatedAt: number
  /**
   * OCRにかけた画像の傾き補正の角度(度、ページの adjustment.rotation と同じ向き)。
   * 行の座標は、原本をこの角度で補正した画像の座標になる(大きさは原本と同じ)。
   * 傾き補正の追加前の結果は持たないため任意。未指定は 0(原本そのまま)。
   */
  rotation?: number
}
