import type { OcrProgress, RunOptions, RunSummary } from '../hooks/useOcr'
import type { OcrResult } from './ocr/types'
import type { AdjustmentParams, BookMetadata, Chapter, PageEntry } from '../types'

export interface AutomationPageSummary {
  id: string
  order: number
  fileName?: string
  width: number
  height: number
  adjustment: AdjustmentParams
}

export interface AutomationState {
  step: number
  maxStep: number
  pages: AutomationPageSummary[]
  selectedPageId: string | null
  metadata: BookMetadata
  error: string | null
  importProgress: { done: number; total: number } | null
  canUndoClearAll: boolean
  /** undoBulkAdjust で取り消せる直前の一括調整の名前(なければ null)。 */
  lastBulkAdjust: string | null
  /** estimateSkewAllPages の進み具合(推定中でなければ null)。 */
  skewProgress: { done: number; total: number } | null
  ocr: {
    running: boolean
    progress: OcrProgress | null
    /** 同時処理数(同時に動かすOCR Workerの数)。 */
    concurrency: number
    /** この端末で選べる同時処理数の上限(論理コア数−1)。 */
    maxConcurrency: number
  }
  chapters: Chapter[]
}

export interface AutomationApi {
  getState: () => AutomationState
  goToStep: (step: number) => void
  getChapters: () => Chapter[]
  setChapters: (chapters: Chapter[]) => Promise<void>
  detectTocPages: () => { pageIds: string[]; unscannedPageIds: string[] }
  parseToc: (tocPageIds: string[], bodyStartPageId?: string) => Chapter[]
  runOcr: (pageId: string, opts?: RunOptions) => Promise<RunSummary>
  runOcrAll: (opts?: RunOptions) => Promise<RunSummary>
  getOcr: (pageId: string) => OcrResult | undefined
  getOcrConcurrency: () => { value: number; max: number }
  setOcrConcurrency: (n: number) => number
  setOcrLineText: (pageId: string, lineId: string, text: string) => Promise<void>
  importFiles: (files: File[]) => Promise<void>
  selectPage: (id: string) => Promise<void>
  updateAdjustment: (id: string, adjustment: AdjustmentParams) => Promise<void>
  applyResizeToAllPages: (sourceId: string) => Promise<void>
  applyQualityToAllPages: (sourceId: string) => Promise<void>
  applyToneToAllPages: (sourceId: string) => Promise<void>
  autoAdjustAllPages: () => Promise<void>
  estimateSkewAllPages: () => Promise<void>
  undoBulkAdjust: () => Promise<void>
  reorderPages: (orderedIds: string[]) => Promise<void>
  deletePage: (id: string) => Promise<void>
  clearAllPages: () => Promise<void>
  undoClearAll: () => Promise<void>
  confirmMerge: (firstId: string, secondId: string) => Promise<void>
  setMetadata: (metadata: BookMetadata) => void
  exportBook: (format: 'pdf' | 'epub') => Promise<Blob>
  clearError: () => void
  describe: () => AutomationApiDescription
}

export interface AutomationApiDescription {
  name: string
  methods: Record<Exclude<keyof AutomationApi, 'describe'>, string>
}

const API_DESCRIPTION: AutomationApiDescription = {
  name: 'ebook-maker automation API',
  methods: {
    getState: '() => AutomationState — 現在の状態(工程・ページ一覧・選択中ページ・メタデータ・エラー・OCRの実行状況等)をJSONで返す。',
    goToStep: '(step: number) => void — 工程(0:読み込み, 1:並べ替え, 2:明るさ・コントラスト補正, 3:傾き補正, 4:リサイズ・圧縮, 5:OCR確認・修正, 6:タイトルの設定, 7:目次の作成, 8:詳細＆書き出し)を切り替える。補正(2〜4)・OCR・タイトル・目次の作成は任意工程で、飛ばして8に進んでもよい。',
    getChapters: '() => Chapter[] — 目次({ id, title, pageId, level })を返す。levelは1=章, 2=節。配列順が書籍順(同一ページ内の順序も表す)。',
    setChapters: '(chapters: Chapter[]) => Promise<void> — 目次を丸ごと置き換えて保存する。空配列で目次なし。書き出し時、章があればPDFのしおり・EPUBの目次に埋め込まれる。',
    detectTocPages: '() => { pageIds: string[]; unscannedPageIds: string[] } — OCR結果から目次ページを自動検出する(先頭の一部のページが対象)。unscannedPageIdsは検出範囲内でOCR未実施のページ。',
    parseToc: '(tocPageIds: string[], bodyStartPageId?: string) => Chapter[] — 指定した目次ページのOCR結果から章の候補を作って返す(保存しない)。bodyStartPageIdは印刷ページ1ページ目に当たるページ(省略時は目次の最後の次。存在しないIDはエラー)。保存はsetChaptersで行う。',
    runOcr: '(pageId: string, opts?: { skipDone?: boolean; overwriteEdited?: boolean }) => Promise<{ skippedEdited: string[] }> — 1ページに文字認識をかける。修正済みの行があるページは見送られ、skippedEditedに入る(overwriteEdited: trueで上書き)。',
    runOcrAll: '(opts?: { skipDone?: boolean; overwriteEdited?: boolean }) => Promise<{ skippedEdited: string[] }> — 全ページに文字認識をかける。進捗は getState().ocr で確認できる。',
    getOcr: '(pageId: string) => OcrResult | undefined — ページのOCR結果(行の並びが読み順)を返す。未実行ならundefined。',
    getOcrConcurrency: '() => { value: number; max: number } — OCRの同時処理数(同時に動かすWorker数)と、この端末での上限(論理コア数−1)を返す。',
    setOcrConcurrency: '(n: number) => number — OCRの同時処理数を設定する(1〜上限に丸めて保存し、採用した値を返す)。次の実行から反映される。増やすほど速いがメモリを多く使う。',
    setOcrLineText: '(pageId: string, lineId: string, text: string) => Promise<void> — OCR結果の1行の文字を修正する(修正済みとして保存される)。',
    importFiles: '(files: File[]) => Promise<void> — 画像ファイルをページとして読み込む。',
    selectPage: '(id: string) => Promise<void> — 編集対象のページを選択する。',
    updateAdjustment: '(id: string, adjustment: AdjustmentParams) => Promise<void> — ページの調整値(明るさ・コントラスト・リサイズ・画質・傾き補正)を更新する。rotation は打ち消す傾き(度、正で時計回りに回す)、rotationUncertain は自動推定が「要確認」かどうか。',
    applyResizeToAllPages: '(sourceId: string) => Promise<void> — 指定ページのリサイズ設定を全ページに複製する。',
    applyQualityToAllPages: '(sourceId: string) => Promise<void> — 指定ページの画質設定を全ページに複製する。',
    applyToneToAllPages: '(sourceId: string) => Promise<void> — 指定ページの明るさ・コントラストを全ページに複製する。',
    autoAdjustAllPages: '() => Promise<void> — 全ページに自動補正をかける。',
    estimateSkewAllPages: '() => Promise<void> — 全ページの傾きを推定し、各ページの rotation に補正角度を入れる。2つの推定方法が食い違ったページは rotationUncertain: true(要確認)になる。進捗は getState().skewProgress。undoBulkAdjust で取り消せる。',
    undoBulkAdjust: '() => Promise<void> — 直前の一括調整(apply*ToAllPages / autoAdjustAllPages / estimateSkewAllPages)を取り消す(各ページを元の値に戻す)。取り消せるのは getState().lastBulkAdjust が null でないときだけ(個別の updateAdjustment で失効する)。',
    reorderPages: '(orderedIds: string[]) => Promise<void> — ページの並び順を変更する。',
    deletePage: '(id: string) => Promise<void> — ページを削除する。',
    clearAllPages: '() => Promise<void> — 全ページを削除する(undoClearAllで取り消し可能)。',
    undoClearAll: '() => Promise<void> — 直前のclearAllPagesを取り消す。',
    confirmMerge: '(firstId: string, secondId: string) => Promise<void> — 2ページを見開きとして結合する。',
    setMetadata: '(metadata: BookMetadata) => void — 書籍のタイトル・著者を設定する。',
    exportBook: "(format: 'pdf' | 'epub') => Promise<Blob> — 書籍を指定形式で書き出す。",
    clearError: '() => void — 表示中のエラーを消す。',
  },
}

export function toAutomationPageSummary(page: PageEntry): AutomationPageSummary {
  return {
    id: page.id,
    order: page.order,
    fileName: page.fileName,
    width: page.width,
    height: page.height,
    adjustment: page.adjustment,
  }
}

declare global {
  interface Window {
    EbookMaker?: AutomationApi
  }
}

export function installAutomationApi(api: Omit<AutomationApi, 'describe'>): void {
  if (typeof window === 'undefined') return
  window.EbookMaker = {
    ...api,
    describe: () => API_DESCRIPTION,
  }
}
