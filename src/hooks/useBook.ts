import { useCallback, useEffect, useRef, useState } from 'react'
import { ImageStore, OpenBlockedError } from '../lib/imageStore'
import { isNameAscending, sameOrder, sortIdsByName } from '../lib/pageOrder'
import { decodeBlobToRawImage } from '../lib/decodeImage'
import { downscale, hideFromDevtools } from '../lib/downscaleImage'
import { PREVIEW_MAX_EDGE, THUMBNAIL_MAX_EDGE } from '../lib/previewSizes'
import { encodeRawImageToPng } from '../lib/encodeImage'
import { computeAutoAdjustment } from '../lib/autoAdjust'
import { applyAdjustment } from '../lib/applyAdjustment'
import { mergeSpread } from '../lib/mergeSpread'
import { toExportChapters } from '../lib/toc/chapters'
import { runExportInWorker } from '../lib/exportRunner'
import { estimateSkewInWorkers } from '../lib/deskew/skewRunner'
import type { ExportRequestPage } from '../workers/exportCore'
import type { OcrResult } from '../lib/ocr/types'
import type { AdjustmentParams, BookMetadata, Chapter, PageEntry, RawImage } from '../types'

/** 取り消せる一括調整の名前。lastBulkAdjust に入り、画面の「〜しました」に出る。 */
export const BULK_ADJUST_LABELS = {
  resize: 'リサイズを他のページに適用',
  quality: '画質を他のページに適用',
  tone: '明るさ・コントラストを他のページに適用',
  autoTone: '全ページを自動補正',
  skew: '全ページの傾きを自動補正',
} as const

export interface UseBookResult {
  pages: PageEntry[]
  /** OCR結果などをページ操作と同じDBで扱うためにストアを渡す口(useOcr用)。 */
  getStore: () => Promise<ImageStore | null>
  thumbnails: Record<string, string>
  metadata: BookMetadata
  selectedPageId: string | null
  selectedImage: RawImage | null
  /** 任意のページのプレビュー画素を取得する(選択中ページとは独立。目次の作成ステップの拡大表示用)。 */
  getPagePreview: (id: string) => Promise<RawImage>
  importFiles: (files: File[]) => Promise<void>
  selectPage: (id: string) => Promise<void>
  updateAdjustment: (id: string, adjustment: AdjustmentParams) => Promise<void>
  applyResizeToAllPages: (sourceId: string) => Promise<void>
  applyQualityToAllPages: (sourceId: string) => Promise<void>
  applyToneToAllPages: (sourceId: string) => Promise<void>
  autoAdjustAllPages: () => Promise<void>
  /**
   * 全ページの傾きを推定して傾き補正の角度(rotation)に入れる。2つの推定法が食い違った
   * ページはフーリエ法の値を入れ、rotationUncertain(要確認)を立てる。undoBulkAdjust で取り消せる。
   */
  estimateSkewAllPages: () => Promise<void>
  /** 傾きの一括推定の進み具合(実行中でなければ null)。 */
  skewProgress: { done: number; total: number } | null
  /** 取り消せる直前の一括調整の名前(なければ null)。 */
  lastBulkAdjust: string | null
  /** 直前の一括調整の前の値に全ページを戻す。 */
  undoBulkAdjust: () => Promise<void>
  reorderPages: (orderedIds: string[]) => Promise<void>
  deletePage: (id: string) => Promise<void>
  clearAllPages: () => Promise<void>
  canUndoClearAll: boolean
  undoClearAll: () => Promise<void>
  confirmMerge: (firstId: string, secondId: string) => Promise<void>
  setMetadata: (metadata: BookMetadata) => void
  exportBook: (
    format: 'pdf' | 'epub',
    onProgress?: (done: number, total: number) => void,
    options?: { embedChapters?: boolean },
  ) => Promise<Blob>
  importProgress: { done: number; total: number } | null
  error: string | null
  clearError: () => void
}

function isQuotaExceeded(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name: unknown }).name === 'QuotaExceededError'
  )
}

// デコード済みのRGBA画素は巨大(A4スキャン1枚で約15MB)なので、仕様上の
// 200ページ規模では全部を同時に保持できない。直近数ページ分だけ残し、
// それ以外は必要になった時点で保存済みBlobから再デコードする。
// Mapの反復順は挿入順なので、アクセス時にdelete→setすることで
// 最古のエントリが先頭に来る簡易LRUになる。
const RAW_IMAGE_CACHE_LIMIT = 4

// スライダー操作が止まってから調整値を書き込むまでの待機時間。
const ADJUSTMENT_WRITE_DEBOUNCE_MS = 250

// 縮小済みプレビュー(約1200px・数MB)を何ページ分メモリに残すか。
const PREVIEW_CACHE_LIMIT = 8

export function useBook(): UseBookResult {
  const storeRef = useRef<ImageStore | null>(null)
  const storeOpeningRef = useRef<Promise<ImageStore> | null>(null)
  const rawImagesRef = useRef<Map<string, RawImage>>(new Map())
  const selectedPageIdRef = useRef<string | null>(null)
  // 表示用に縮小した画素のキャッシュ(LRU)。ページの原本は不変なのでidをキーにできる。
  const previewCacheRef = useRef<Map<string, RawImage>>(new Map())
  const previewInflightRef = useRef<Map<string, Promise<RawImage | null>>>(new Map())
  const pagesRef = useRef<PageEntry[]>([])
  const pendingAdjustmentsRef = useRef<
    Map<string, { timer: ReturnType<typeof setTimeout>; adjustment: AdjustmentParams }>
  >(new Map())
  const [pages, setPages] = useState<PageEntry[]>([])
  pagesRef.current = pages
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({})
  const [metadata, setMetadata] = useState<BookMetadata>({ title: '', author: '' })
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null)
  const [selectedImage, setSelectedImage] = useState<RawImage | null>(null)
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [canUndoClearAll, setCanUndoClearAll] = useState(false)
  const [skewProgress, setSkewProgress] = useState<{ done: number; total: number } | null>(null)
  const skewRunningRef = useRef(false)
  const clearAllSnapshotRef = useRef<{
    pages: PageEntry[]
    blobs: [string, Blob][]
    ocr: OcrResult[]
    chapters: Chapter[]
  } | null>(null)

  // 一括調整(他のページにも適用・全ページを自動補正)の直前の各ページの値。
  // 全ページを上書きする操作なので、1回だけ取り消せるようにしておく。
  const [lastBulkAdjust, setLastBulkAdjust] = useState<string | null>(null)
  const bulkAdjustSnapshotRef = useRef<Map<string, AdjustmentParams> | null>(null)

  const clearError = useCallback(() => setError(null), [])

  // ストアを開くeffectより前に宣言することでクリーンアップを先に走らせる。
  // Reactはeffectのクリーンアップを宣言順に実行するため、この書き込みは
  // 接続が開いたままの状態で行える。
  useEffect(() => {
    const pending = pendingAdjustmentsRef.current
    return () => {
      const store = storeRef.current
      for (const [id, entry] of pending) {
        clearTimeout(entry.timer)
        // ImageStore.updateAdjustment はトランザクションを同期的に開くので、
        // 下の接続クローズが要求される前に開始される。
        if (store) void store.updateAdjustment(id, entry.adjustment).catch(() => {})
      }
      pending.clear()
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const opening = ImageStore.open()
    storeOpeningRef.current = opening
    opening
      .then(async (store) => {
        if (cancelled) return
        storeRef.current = store
        const loaded = await store.listPages()
        // Object URLはドキュメントの生存期間しか有効でないため、リロード後に
        // IndexedDBから復元したページはここで作り直さないとサムネイルを持たず、
        // すべての<img>が壊れた表示になる。
        const restored: Record<string, string> = {}
        for (const page of loaded) {
          // サムネイル導入前に保存されたページは持っていないので、ここで生成して
          // 保存する。遅いのはこの初回読み込みだけで済む。
          let thumbBlobId = page.thumbBlobId
          if (!thumbBlobId) {
            const original = await store.getBlob(page.blobId)
            if (!original) continue
            const thumb = await downscale(original, THUMBNAIL_MAX_EDGE)
            thumbBlobId = await store.setThumbnail(page.id, await thumb.toBlob())
            page.thumbBlobId = thumbBlobId
          }
          const blob = await store.getBlob(thumbBlobId)
          if (blob) restored[page.id] = URL.createObjectURL(blob)
        }
        if (cancelled) {
          for (const url of Object.values(restored)) URL.revokeObjectURL(url)
          return
        }
        // 置き換えではなくマージする: このeffectが listPages/getBlob を待っている間に
        // 読み込みが完了することがあり、置き換えると直前に作られたサムネイルを
        // 消して(かつリークさせて)しまう。
        setThumbnails((current) => ({ ...restored, ...current }))
        setPages(loaded)
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(
            e instanceof OpenBlockedError
              ? e.message
              : 'このブラウザは対応していません(IndexedDBが利用できません)',
          )
        }
      })
    return () => {
      cancelled = true
      opening.then((store) => store.close()).catch(() => {})
    }
  }, [])

  // IndexedDBが開き終わる前に操作が発生しうる(読み込み直後のページに
  // ファイルをドロップした場合など)。黙って何もしないのではなく、開くのを待つ。
  const getStore = useCallback(async (): Promise<ImageStore | null> => {
    if (storeRef.current) return storeRef.current
    try {
      return (await storeOpeningRef.current) ?? null
    } catch {
      return null
    }
  }, [])

  // 遅延中の調整値を即座に書き出す。IndexedDBからページを読み直す処理は
  // 必ず先にこれを呼ぶこと。さもないと古い行で楽観的更新済みのローカル状態を
  // 上書きしてしまう。
  const flushPendingAdjustments = useCallback(async () => {
    const pending = pendingAdjustmentsRef.current
    if (pending.size === 0) return
    const entries = Array.from(pending)
    pending.clear()
    const store = storeRef.current
    for (const [id, entry] of entries) {
      clearTimeout(entry.timer)
      // スライダー操作からフラッシュまでの間に行が消えている場合がある
      // (削除、または見開きへの結合)。その場合は更新対象がないだけ。
      if (store) await store.updateAdjustment(id, entry.adjustment).catch(() => {})
    }
  }, [])

  // 存在しなくなったページに対する遅延書き込みを取り消す。
  const cancelPendingAdjustment = useCallback((id: string) => {
    const entry = pendingAdjustmentsRef.current.get(id)
    if (!entry) return
    clearTimeout(entry.timer)
    pendingAdjustmentsRef.current.delete(id)
  }, [])

  const refreshPages = useCallback(async () => {
    const store = storeRef.current
    if (!store) return
    await flushPendingAdjustments()
    setPages(await store.listPages())
  }, [flushPendingAdjustments])

  const setSelected = useCallback((id: string | null) => {
    selectedPageIdRef.current = id
    setSelectedPageId(id)
  }, [])

  // エントリを最新利用として挿入(または更新)し、選択中のページでも
  // 今使ったページでもない古いエントリから追い出す。
  const cacheRawImage = useCallback((id: string, raw: RawImage) => {
    const cache = rawImagesRef.current
    cache.delete(id)
    cache.set(id, raw)
    while (cache.size > RAW_IMAGE_CACHE_LIMIT) {
      let victim: string | undefined
      for (const key of cache.keys()) {
        if (key !== id && key !== selectedPageIdRef.current) {
          victim = key
          break
        }
      }
      if (victim === undefined) break
      cache.delete(victim)
    }
  }, [])

  const ensureRawImage = useCallback(
    async (page: PageEntry): Promise<RawImage> => {
      const cached = rawImagesRef.current.get(page.id)
      if (cached) {
        cacheRawImage(page.id, cached)
        return cached
      }
      const store = storeRef.current
      if (!store) throw new Error('store not ready')
      const blob = await store.getBlob(page.blobId)
      if (!blob) throw new Error(`image data not found for page: ${page.id}`)
      const raw = await decodeBlobToRawImage(blob)
      cacheRawImage(page.id, raw)
      return raw
    },
    [cacheRawImage],
  )

  // ページを選択し、プレビュー解像度でエディタに描画する。キャンバスの幅は
  // 数百pxしかないため、原本をフルデコードすると実際に表示する画素の約65倍を
  // 処理することになり、しかもスライダー操作のたびにその全画素へ
  // applyAdjustment が走る。見開き結合と書き出しは
  // ensureRawImage / Worker 経由で引き続き原本を使う。
  const loadPreview = useCallback(
    (id: string, store: ImageStore): Promise<RawImage | null> => {
      const cache = previewCacheRef.current
      const cached = cache.get(id)
      if (cached) {
        cache.delete(id)
        cache.set(id, cached)
        return Promise.resolve(cached)
      }
      const inflight = previewInflightRef.current.get(id)
      if (inflight) return inflight
      const task = (async () => {
        // 通常は保持済みの一覧から引く。読み込み直後などで無ければストアを読み直す。
        const page =
          pagesRef.current.find((p) => p.id === id) ??
          (await store.listPages()).find((p) => p.id === id)
        if (!page) return null
        const blob = await store.getBlob(page.blobId)
        if (!blob) return null
        // 寸法は登録時に保存済みなので、原本のフルデコードで測り直さない。
        const { image } = await downscale(blob, PREVIEW_MAX_EDGE, {
          width: page.width,
          height: page.height,
        })
        const hidden = hideFromDevtools(image)
        cache.set(id, hidden)
        while (cache.size > PREVIEW_CACHE_LIMIT) {
          const oldest = cache.keys().next().value
          if (oldest === undefined || oldest === id) break
          cache.delete(oldest)
        }
        return hidden
      })().finally(() => previewInflightRef.current.delete(id))
      previewInflightRef.current.set(id, task)
      return task
    },
    [],
  )

  // ウィザードの「選択中ページ」(selectedPageId/selectedImage)とは独立に、
  // 任意のページのプレビュー画素を取得する(目次の作成ステップの拡大表示用)。
  // loadPreviewのキャッシュを共有するので、選択中ページと重複しても二重デコードしない。
  const getPagePreview = useCallback(
    async (id: string): Promise<RawImage> => {
      const store = await getStore()
      if (!store) throw new Error('store not ready')
      const preview = await loadPreview(id, store)
      if (!preview) throw new Error(`page not found: ${id}`)
      return preview
    },
    [getStore, loadPreview],
  )

  const showPreview = useCallback(
    async (id: string, store: ImageStore) => {
      setSelected(id)
      // キャッシュ済みなら待たずに同期で差し替える(一瞬の空白も出さない)。
      const cached = previewCacheRef.current.get(id)
      if (cached) {
        setSelectedImage(cached)
        void loadPreview(id, store) // LRUの並びを更新
        return
      }
      // 直前のページの画素をここで捨てる。残したままだと、デコードが終わるまでの間
      // 「前のページの画像」と「新しいページの調整値」が組み合わさって描画される。
      setSelectedImage(null)
      const preview = await loadPreview(id, store)
      // 待っている間にユーザーが別のページへ移っていたら、その選択を上書きしない。
      if (!preview || selectedPageIdRef.current !== id) return
      setSelectedImage(preview)
    },
    [setSelected, loadPreview],
  )

  const importFiles = useCallback(
    async (files: File[]) => {
      const store = await getStore()
      if (!store) return
      // 読み込み前の並びが手で並べ替えたものかどうか。並べ替え後の並びは崩さない。
      const keepManualOrder = !isNameAscending(await store.listPages())
      const newIds: string[] = []
      let firstNewId: string | null = null
      // 読めない・非対応のファイルが1つあっても読み込み全体を止めない:
      // そのファイルは飛ばして続行し、後でまとめて名前を報告する(仕様 §エラーハンドリング)。
      const failedNames: string[] = []
      let quotaExceeded = false
      setImportProgress({ done: 0, total: files.length })
      for (const [index, file] of files.entries()) {
        try {
          // ここで原本をフル解像度でデコードすることはない。自動補正の
          // ヒストグラムはサムネイル相当の画素で十分で、書き出すページに必要な
          // 原本の寸法は `downscale` が返してくれる。
          const thumb = await downscale(file, THUMBNAIL_MAX_EDGE)
          const page = await store.addPage(
            file,
            thumb.originalWidth,
            thumb.originalHeight,
            await thumb.toBlob(),
            file.name,
          )
          const auto = computeAutoAdjustment(thumb.image)
          await store.updateAdjustment(page.id, auto)
          const thumbBlob = page.thumbBlobId ? await store.getBlob(page.thumbBlobId) : undefined
          if (thumbBlob) {
            setThumbnails((current) => ({ ...current, [page.id]: URL.createObjectURL(thumbBlob) }))
          }
          if (!firstNewId) firstNewId = page.id
          newIds.push(page.id)
          // 新しくページが登録されたので、直前の「すべて登録解除」の取り消しはもう使えない。
          clearAllSnapshotRef.current = null
          setCanUndoClearAll(false)
        } catch (fileError) {
          if (isQuotaExceeded(fileError)) quotaExceeded = true
          failedNames.push(file.name)
        }
        setImportProgress({ done: index + 1, total: files.length })
      }
      setImportProgress(null)
      if (newIds.length > 0) {
        // 既定の並び順はファイル名の昇順。まだ手で並べ替えていなければ全体を昇順に並べ、
        // 手で並べ替えてあればその並びは保ったまま、新しいページを昇順で末尾に足す。
        const all = await store.listPages()
        const added = new Set(newIds)
        const ordered = keepManualOrder
          ? [
              ...all.filter((p) => !added.has(p.id)).map((p) => p.id),
              ...sortIdsByName(
                all.filter((p) => added.has(p.id)),
                'asc',
              ),
            ]
          : sortIdsByName(all, 'asc')
        if (!sameOrder(ordered, all.map((p) => p.id))) await store.reorderPages(ordered)
      }
      if (failedNames.length > 0) {
        setError(
          quotaExceeded
            ? `保存容量が不足しています。不要なページを削除してください: ${failedNames.join(', ')}`
            : `読み込みに失敗しました: ${failedNames.join(', ')}`,
        )
      } else {
        setError(null)
      }
      await refreshPages()
      if (firstNewId && !selectedPageId) {
        await showPreview(firstNewId, store)
      }
    },
    [refreshPages, selectedPageId, showPreview, getStore],
  )

  const selectPage = useCallback(
    async (id: string) => {
      const store = await getStore()
      if (!store) return
      await showPreview(id, store)
    },
    [showPreview, getStore],
  )

  // スライダー操作のたびに呼ばれる。ローカル状態は即時更新してキャンバスの
  // 再描画からIndexedDBの往復を外し、書き込み自体は遅延させる。仕様も
  // 入力イベントごとではなく確定時の保存を求めている。以前は1目盛ごとに
  // 書き込んでページ表全体を読み直しており、実物のスキャンではUIが固まっていた。
  const updateAdjustment = useCallback(async (id: string, adjustment: AdjustmentParams) => {
    // 一括操作のあとの個別調整を、取り消しで巻き戻さないよう失効させる。
    bulkAdjustSnapshotRef.current = null
    setLastBulkAdjust(null)
    setPages((current) => current.map((p) => (p.id === id ? { ...p, adjustment } : p)))
    const pending = pendingAdjustmentsRef.current
    const existing = pending.get(id)
    if (existing) clearTimeout(existing.timer)
    const timer = setTimeout(() => {
      const entry = pending.get(id)
      pending.delete(id)
      const store = storeRef.current
      if (!store || !entry) return
      void store.updateAdjustment(id, entry.adjustment).catch(() => {})
    }, ADJUSTMENT_WRITE_DEBOUNCE_MS)
    pending.set(id, { timer, adjustment })
  }, [])

  // 一括調整の前に呼び、全ページの現在の値を取り消し用に控える。
  const snapshotBeforeBulkAdjust = useCallback(async (store: ImageStore, label: string) => {
    const current = await store.listPages()
    bulkAdjustSnapshotRef.current = new Map(current.map((p) => [p.id, p.adjustment]))
    setLastBulkAdjust(label)
  }, [])

  const undoBulkAdjust = useCallback(async () => {
    const store = storeRef.current
    const snapshot = bulkAdjustSnapshotRef.current
    if (!store || !snapshot) return
    bulkAdjustSnapshotRef.current = null
    setLastBulkAdjust(null)
    await flushPendingAdjustments()
    // 一括操作のあとで削除・結合されたページは戻しようがないので飛ばす。
    for (const page of await store.listPages()) {
      const previous = snapshot.get(page.id)
      if (previous) await store.updateAdjustment(page.id, previous)
    }
    await refreshPages()
  }, [flushPendingAdjustments, refreshPages])

  // リサイズ設定だけを他のページにも複製する。明るさ・コントラスト・画質は
  // ページごとに個別の値を持っているため、ここでは触れない
  // (以前はここで調整値全体をコピーしており、リサイズを揃えるだけのつもりが
  // 他ページの補正値まで上書きしてしまっていた)。
  const applyResizeToAllPages = useCallback(
    async (sourceId: string) => {
      const store = storeRef.current
      if (!store) return
      await flushPendingAdjustments()
      const source = pages.find((p) => p.id === sourceId)
      if (!source) return
      const { resizeMode, resizeWidth, resizeHeight } = source.adjustment
      await snapshotBeforeBulkAdjust(store, BULK_ADJUST_LABELS.resize)
      for (const page of pages) {
        if (page.id === sourceId) continue
        await store.updateAdjustment(page.id, { ...page.adjustment, resizeMode, resizeWidth, resizeHeight })
      }
      await refreshPages()
    },
    [pages, refreshPages, flushPendingAdjustments, snapshotBeforeBulkAdjust],
  )

  // 画質だけを他のページにも複製する。
  const applyQualityToAllPages = useCallback(
    async (sourceId: string) => {
      const store = storeRef.current
      if (!store) return
      await flushPendingAdjustments()
      const source = pages.find((p) => p.id === sourceId)
      if (!source) return
      const { quality } = source.adjustment
      await snapshotBeforeBulkAdjust(store, BULK_ADJUST_LABELS.quality)
      for (const page of pages) {
        if (page.id === sourceId) continue
        await store.updateAdjustment(page.id, { ...page.adjustment, quality })
      }
      await refreshPages()
    },
    [pages, refreshPages, flushPendingAdjustments, snapshotBeforeBulkAdjust],
  )

  // 明るさ・コントラストだけを他のページにも複製する。
  const applyToneToAllPages = useCallback(
    async (sourceId: string) => {
      const store = storeRef.current
      if (!store) return
      await flushPendingAdjustments()
      const source = pages.find((p) => p.id === sourceId)
      if (!source) return
      const { brightness, contrast } = source.adjustment
      await snapshotBeforeBulkAdjust(store, BULK_ADJUST_LABELS.tone)
      for (const page of pages) {
        if (page.id === sourceId) continue
        await store.updateAdjustment(page.id, { ...page.adjustment, brightness, contrast })
      }
      await refreshPages()
    },
    [pages, refreshPages, flushPendingAdjustments, snapshotBeforeBulkAdjust],
  )

  const autoAdjustAllPages = useCallback(async () => {
    const store = storeRef.current
    if (!store) return
    await flushPendingAdjustments()
    await snapshotBeforeBulkAdjust(store, BULK_ADJUST_LABELS.autoTone)
    const currentPages = await store.listPages()
    for (const page of currentPages) {
      if (!page.thumbBlobId) continue
      const blob = await store.getBlob(page.thumbBlobId)
      if (!blob) continue
      const raw = await decodeBlobToRawImage(blob)
      const auto = computeAutoAdjustment(raw)
      await store.updateAdjustment(page.id, { ...page.adjustment, ...auto })
    }
    await refreshPages()
  }, [flushPendingAdjustments, refreshPages, snapshotBeforeBulkAdjust])

  // 推定は1ページ約0.6秒かかるので、読み込み時ではなくボタンで全ページまとめて行い、
  // Workerで並列に回す。推定中もほかの操作はできるので、書き込む直前に最新の値を読み直す。
  const estimateSkewAllPages = useCallback(async () => {
    const store = storeRef.current
    if (!store || skewRunningRef.current) return
    skewRunningRef.current = true
    try {
      await flushPendingAdjustments()
      const targets = await store.listPages()
      const jobs = []
      for (const page of targets) {
        const blob = await store.getBlob(page.blobId)
        if (blob) jobs.push({ id: page.id, blob, width: page.width, height: page.height })
      }
      setSkewProgress({ done: 0, total: jobs.length })
      const { estimates, failed } = await estimateSkewInWorkers(jobs, {
        onProgress: (done, total) => setSkewProgress({ done, total }),
      })
      await flushPendingAdjustments()
      await snapshotBeforeBulkAdjust(store, BULK_ADJUST_LABELS.skew)
      for (const page of await store.listPages()) {
        const estimate = estimates.get(page.id)
        if (!estimate) continue
        await store.updateAdjustment(page.id, {
          ...page.adjustment,
          rotation: Math.round(estimate.angle * 100) / 100,
          rotationUncertain: estimate.uncertain,
        })
      }
      if (failed.length > 0) {
        const names = failed.map((id) => targets.find((p) => p.id === id)?.fileName ?? id)
        setError(`傾きの推定に失敗しました: ${names.join(', ')}`)
      }
      await refreshPages()
    } finally {
      skewRunningRef.current = false
      setSkewProgress(null)
    }
  }, [flushPendingAdjustments, refreshPages, snapshotBeforeBulkAdjust])

  const reorderPages = useCallback(
    async (orderedIds: string[]) => {
      const store = storeRef.current
      if (!store) return
      await store.reorderPages(orderedIds)
      await refreshPages()
    },
    [refreshPages],
  )

  const deletePage = useCallback(
    async (id: string) => {
      const store = storeRef.current
      if (!store) return
      cancelPendingAdjustment(id)
      await store.deletePage(id)
      rawImagesRef.current.delete(id)
      previewCacheRef.current.delete(id)
      setThumbnails((current) => {
        const next = { ...current }
        if (next[id]) URL.revokeObjectURL(next[id])
        delete next[id]
        return next
      })
      if (selectedPageId === id) {
        setSelected(null)
        setSelectedImage(null)
      }
      await refreshPages()
    },
    [refreshPages, selectedPageId, setSelected, cancelPendingAdjustment],
  )

  const clearAllPages = useCallback(async () => {
    const store = storeRef.current
    if (!store) return
    for (const entry of pendingAdjustmentsRef.current.values()) clearTimeout(entry.timer)
    pendingAdjustmentsRef.current.clear()
    rawImagesRef.current.clear()
    previewCacheRef.current.clear()
    // 取り消し操作のために、消す前のページとBlobをすべて退避しておく。
    const snapshotPages = await store.listPages()
    const blobIds = new Set<string>()
    for (const page of snapshotPages) {
      blobIds.add(page.blobId)
      if (page.thumbBlobId) blobIds.add(page.thumbBlobId)
    }
    const snapshotBlobs: [string, Blob][] = []
    for (const blobId of blobIds) {
      const blob = await store.getBlob(blobId)
      if (blob) snapshotBlobs.push([blobId, blob])
    }
    const snapshotOcr = await store.listOcr()
    const snapshotChapters = await store.listChapters()
    await store.clearAll()
    clearAllSnapshotRef.current = {
      pages: snapshotPages,
      blobs: snapshotBlobs,
      ocr: snapshotOcr,
      chapters: snapshotChapters,
    }
    setCanUndoClearAll(snapshotPages.length > 0)
    setThumbnails((current) => {
      for (const url of Object.values(current)) URL.revokeObjectURL(url)
      return {}
    })
    setSelected(null)
    setSelectedImage(null)
    await refreshPages()
  }, [refreshPages, setSelected])

  const undoClearAll = useCallback(async () => {
    const store = storeRef.current
    const snapshot = clearAllSnapshotRef.current
    if (!store || !snapshot) return
    await store.restorePages(snapshot.pages, snapshot.blobs, snapshot.ocr, snapshot.chapters)
    clearAllSnapshotRef.current = null
    setCanUndoClearAll(false)
    const restoredThumbnails: Record<string, string> = {}
    for (const page of snapshot.pages) {
      if (!page.thumbBlobId) continue
      const blob = await store.getBlob(page.thumbBlobId)
      if (blob) restoredThumbnails[page.id] = URL.createObjectURL(blob)
    }
    setThumbnails(restoredThumbnails)
    await refreshPages()
  }, [refreshPages])

  const confirmMerge = useCallback(
    async (firstId: string, secondId: string) => {
      const store = storeRef.current
      if (!store) return
      const first = pages.find((p) => p.id === firstId)
      const second = pages.find((p) => p.id === secondId)
      if (!first || !second) return
      // 各ページ自身の明るさ/コントラストを結合後の画素に焼き込む。
      // 結合時に元ページは削除されるため、無調整のまま結合すると
      // ユーザーが設定した値を黙って捨てることになる。焼き込んだ上で
      // 結合後エントリの調整値は0/0から始めるのが正しい。
      const rawFirst = applyAdjustment(await ensureRawImage(first), first.adjustment)
      const rawSecond = applyAdjustment(await ensureRawImage(second), second.adjustment)
      const merged = mergeSpread(rawFirst, rawSecond)
      const blob = await encodeRawImageToPng(merged)
      const mergedThumb = await downscale(blob, THUMBNAIL_MAX_EDGE)
      const mergedThumbBlob = await mergedThumb.toBlob()
      const mergedEntry = await store.replacePagesWithMerged(
        [firstId, secondId],
        blob,
        merged.width,
        merged.height,
        mergedThumbBlob,
      )
      // 元ページは削除済みなので、遅延中の書き込みは対象を失っている。
      cancelPendingAdjustment(firstId)
      cancelPendingAdjustment(secondId)
      rawImagesRef.current.delete(firstId)
      rawImagesRef.current.delete(secondId)
      previewCacheRef.current.delete(firstId)
      previewCacheRef.current.delete(secondId)
      cacheRawImage(mergedEntry.id, merged)
      setThumbnails((current) => {
        const next = { ...current }
        if (next[firstId]) URL.revokeObjectURL(next[firstId])
        if (next[secondId]) URL.revokeObjectURL(next[secondId])
        delete next[firstId]
        delete next[secondId]
        next[mergedEntry.id] = URL.createObjectURL(mergedThumbBlob)
        return next
      })
      if (selectedPageId === firstId || selectedPageId === secondId) {
        setSelected(mergedEntry.id)
        setSelectedImage(hideFromDevtools((await downscale(blob, PREVIEW_MAX_EDGE, merged)).image))
      }
      await refreshPages()
    },
    [
      pages,
      refreshPages,
      selectedPageId,
      ensureRawImage,
      cacheRawImage,
      setSelected,
      cancelPendingAdjustment,
    ],
  )

  const exportBook = useCallback(
    async (
      format: 'pdf' | 'epub',
      onProgress?: (done: number, total: number) => void,
      options?: { embedChapters?: boolean },
    ) => {
      const store = storeRef.current
      if (!store) throw new Error('store not ready')
      // スライダー操作直後の書き出しで、遅延待ちのままの最後の調整値を
      // 取りこぼさないようにする。
      await flushPendingAdjustments()
      // デコード済み画素ではなく保存済みBlobを送る: Worker側が各ページを
      // 自前でデコードするので、ここで1冊分のRGBAを同時に抱えずに済む。
      const currentPages = await store.listPages()
      const exportPages: ExportRequestPage[] = []
      for (const page of currentPages) {
        const blob = await store.getBlob(page.blobId)
        if (!blob) throw new Error(`image data not found for page: ${page.id}`)
        exportPages.push({ blob, adjustment: page.adjustment })
      }
      const chapters =
        options?.embedChapters === false
          ? []
          : toExportChapters(
              await store.listChapters(),
              currentPages.map((p) => p.id),
            )
      return runExportInWorker({ format, metadata, pages: exportPages, chapters }, onProgress)
    },
    [metadata, flushPendingAdjustments],
  )

  return {
    pages,
    getStore,
    thumbnails,
    metadata,
    selectedPageId,
    selectedImage,
    getPagePreview,
    importFiles,
    selectPage,
    updateAdjustment,
    applyResizeToAllPages,
    applyQualityToAllPages,
    applyToneToAllPages,
    autoAdjustAllPages,
    estimateSkewAllPages,
    skewProgress,
    lastBulkAdjust,
    undoBulkAdjust,
    reorderPages,
    deletePage,
    clearAllPages,
    canUndoClearAll,
    undoClearAll,
    confirmMerge,
    setMetadata,
    exportBook,
    importProgress,
    error,
    clearError,
  }
}
