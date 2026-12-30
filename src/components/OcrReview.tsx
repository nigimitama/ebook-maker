import { useEffect, useMemo, useRef, useState } from 'react'
import type { UseOcrResult } from '../hooks/useOcr'
import type { OcrResult } from '../lib/ocr/types'
import type { PageEntry, RawImage } from '../types'
import { buildPlainText, hasOcrText, ocrFileName } from '../lib/ocrText'
import { buildParagraphs } from '../lib/paragraphs'
import { deskewImage } from '../lib/deskew/deskewImage'
import { hideFromDevtools } from '../lib/downscaleImage'
import { isOcrRotationStale, ocrRotationOf } from '../lib/ocr/ocrRotation'
import { OcrLineList } from './OcrLineList'
import { OcrOverlay } from './OcrOverlay'
import { OcrParagraphList } from './OcrParagraphList'
import { OcrSettings } from './OcrSettings'
import { ProgressBar } from './ProgressBar'

export interface OcrReviewProps {
  pages: PageEntry[]
  thumbnails: Record<string, string>
  selectedPageId: string | null
  /** 選択中ページのプレビュー解像度の画素。まだ届いていなければ null。 */
  selectedImage: RawImage | null
  onSelect: (id: string) => void
  ocr: UseOcrResult
  /** 書き出すテキストファイル名に使う書名。 */
  title?: string
}

function statusOf(result: OcrResult | undefined): '未' | '済' | '修正あり' {
  if (!result) return '未'
  return result.lines.some((l) => l.edited) ? '修正あり' : '済'
}

const STATUS_CLASS: Record<ReturnType<typeof statusOf>, string> = {
  未: 'none',
  済: 'done',
  修正あり: 'edited',
}

const STAGE_LABEL: Record<string, string> = {
  detecting: '文字の領域を検出中',
  recognizing: '文字を認識中',
}

export function OcrReview({
  pages,
  thumbnails,
  selectedPageId,
  selectedImage,
  onSelect,
  ocr,
  title,
}: OcrReviewProps) {
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<'lines' | 'paragraphs'>('lines')
  const [addMode, setAddMode] = useState(false)
  const [overwrite, setOverwrite] = useState<null | { kind: 'one' | 'all'; pageId: string | null }>(null)
  const baseline = useRef<unknown>(undefined)
  const textareas = useRef<Map<string, HTMLTextAreaElement>>(new Map())

  const page = pages.find((p) => p.id === selectedPageId) ?? null
  const result = page ? ocr.results[page.id] : undefined
  const lines = result?.lines ?? []
  const allIds = pages.map((p) => p.id)
  // 行の枠はOCRにかけた画像(傾き補正後)の座標なので、同じ角度で補正したプレビューに重ねる。
  // OCR前はページの今の角度で見せる(OCRにかけるのはその画像になる)。
  const overlayRotation = result ? ocrRotationOf(result) : (page?.adjustment.rotation ?? 0)
  const overlayImage = useMemo(
    () =>
      selectedImage && overlayRotation !== 0
        ? hideFromDevtools(deskewImage(selectedImage, overlayRotation))
        : selectedImage,
    [selectedImage, overlayRotation],
  )
  const rotationStale = page ? isOcrRotationStale(result, page) : false
  // 段落プレビュー中は、画像に重ねる枠も行の枠ではなく段落(所属行の外接矩形)の枠にする。
  const overlayLines =
    viewMode === 'paragraphs'
      ? buildParagraphs(lines).map((p) => ({ id: p.id, ...p.box, text: p.text, edited: false }))
      : lines

  // ページを切り替えたら選択と各モードをリセットする。
  useEffect(() => {
    setSelectedLineId(null)
    setAddMode(false)
    setOverwrite(null)
  }, [selectedPageId])

  async function runThisPage(opts?: { overwriteEdited: true }) {
    if (!page) return
    setOverwrite(null)
    const summary = opts ? await ocr.runOne(page.id, opts) : await ocr.runOne(page.id)
    if (summary.skippedEdited.length > 0) setOverwrite({ kind: 'one', pageId: page.id })
  }

  async function runEveryPage(opts?: { overwriteEdited: true }) {
    setOverwrite(null)
    const summary = await ocr.runAll(allIds, { skipDone: true, ...opts })
    if (summary.skippedEdited.length > 0) setOverwrite({ kind: 'all', pageId: null })
  }

  function saveText() {
    const text = buildPlainText(pages, ocr.results)
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = ocrFileName(title)
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  function selectLine(id: string) {
    setSelectedLineId(id)
    textareas.current.get(id)?.focus()
  }

  // 対象ページの結果が(再実行・編集で)変わったら、古い確認は出さない。
  // 通知を出した時点(のコミット)の結果を基準にし、それ以降に変わったら消す。
  // await をまたいで取った値とは比べない(最新のpropsを描画後に読む)。
  const watched = overwrite?.kind === 'one' ? ocr.results[overwrite.pageId ?? ''] : ocr.results
  const overwriteVisible = overwrite !== null
  useEffect(() => {
    baseline.current = overwrite ? watched : undefined
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overwrite])
  useEffect(() => {
    if (overwrite && watched !== baseline.current) setOverwrite(null)
  }, [overwrite, watched])

  const stage = ocr.progress?.stage
  const parallel = ocr.progress?.concurrency ?? 1
  const progressLabel =
    stage && STAGE_LABEL[stage]
      ? STAGE_LABEL[stage]
      : parallel > 1
        ? `文字認識中(${parallel}並列)`
        : '文字認識中'

  return (
    <div className="ocr-review">
      {ocr.error && (
        <div role="alert" data-testid="ocr-error-banner" className="error-banner">
          <span>{ocr.error}</span>
          <button type="button" onClick={ocr.clearError}>
            閉じる
          </button>
        </div>
      )}

      <OcrSettings
        value={ocr.concurrency}
        max={ocr.maxConcurrency}
        disabled={ocr.running}
        onChange={ocr.setConcurrency}
      />

      <div className="ocr-review__toolbar">
        <button
          type="button"
          className="btn btn-primary"
          disabled={ocr.running || !page}
          onClick={() => void runThisPage()}
        >
          このページをOCR
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={ocr.running || pages.length === 0}
          onClick={() => void runEveryPage()}
        >
          全ページをOCR
        </button>
        {ocr.running && (
          <button type="button" className="btn btn-ghost" onClick={ocr.cancel}>
            中止
          </button>
        )}
        <button
          type="button"
          className={addMode ? 'btn btn-ghost page-row__merge--active' : 'btn btn-ghost'}
          aria-pressed={addMode}
          disabled={!result || viewMode === 'paragraphs'}
          onClick={() => setAddMode((v) => !v)}
        >
          枠を追加
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={!hasOcrText(pages, ocr.results)}
          onClick={saveText}
        >
          テキストを保存(.txt)
        </button>
      </div>

      {overwriteVisible && !ocr.running && (
        <div className="ocr-review__notice" data-testid="ocr-overwrite-notice">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() =>
              overwrite?.kind === 'one' ? void runThisPage({ overwriteEdited: true }) : void runEveryPage({ overwriteEdited: true })
            }
          >
            修正済みの行があります。上書きして再実行
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => setOverwrite(null)}>
            そのままにする
          </button>
        </div>
      )}

      {rotationStale && !ocr.running && (
        <div className="ocr-review__notice ocr-review__notice--warning" data-testid="ocr-rotation-stale">
          <span>
            OCRのあとで傾き補正の角度が変わりました。枠は前の角度の画像に合わせて表示しています。
          </span>
          <button type="button" className="btn btn-ghost" onClick={() => void runThisPage()}>
            このページをOCRし直す
          </button>
        </div>
      )}

      {ocr.running && (
        <div data-testid="ocr-progress">
          {stage === 'loading-models' && (
            <p className="ocr-review__hint">
              モデルを読み込み中(初回のみ約157MBをダウンロードします)…
            </p>
          )}
          <ProgressBar
            done={ocr.progress?.done ?? 0}
            total={ocr.progress?.total ?? 0}
            label={progressLabel}
            testId="ocr-progress-bar"
          />
        </div>
      )}

      <div className="page-adjust-layout ocr-review__layout">
        <div className="ocr-review__pages panel">
          <ul className="page-list__items">
            {pages.map((p) => {
              const status = statusOf(ocr.results[p.id])
              const stale = isOcrRotationStale(ocr.results[p.id], p)
              return (
              <li
                key={p.id}
                data-testid={`ocr-page-${p.id}`}
                role="button"
                tabIndex={0}
                aria-current={p.id === selectedPageId ? 'true' : undefined}
                className={p.id === selectedPageId ? 'page-row page-row--selected' : 'page-row'}
                onClick={() => onSelect(p.id)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    onSelect(p.id)
                  }
                }}
              >
                <img src={thumbnails[p.id]} alt={`page ${p.order + 1}`} className="page-list__thumb" />
                <span className="page-row__name" title={p.fileName ?? `ページ ${p.order + 1}`}>
                  {p.fileName ?? `ページ ${p.order + 1}`}
                </span>
                <span
                  className={`ocr-status ocr-status--${stale ? 'stale' : STATUS_CLASS[status]}`}
                  data-testid={`ocr-status-${p.id}`}
                  title={stale ? 'OCRのあとで傾き補正の角度が変わりました' : undefined}
                >
                  {stale ? `${status}・角度変更` : status}
                </span>
              </li>
              )
            })}
          </ul>
        </div>

        <div className="ocr-review__image panel">
          {page ? (
            <OcrOverlay
              image={overlayImage}
              originalWidth={page.width}
              originalHeight={page.height}
              lines={overlayLines}
              variant={viewMode === 'paragraphs' ? 'paragraph' : 'line'}
              selectedLineId={selectedLineId}
              onSelectLine={selectLine}
              addMode={addMode}
              onAddBox={(box) => {
                void ocr.addLine(page.id, box, selectedLineId ?? undefined)
                setAddMode(false)
              }}
            />
          ) : (
            <p>ページを選択してください</p>
          )}
        </div>

        <div className="ocr-review__lines panel">
          {result ? (
            <>
              <div className="ocr-review__view-toggle" role="group" aria-label="表示切り替え">
                <button
                  type="button"
                  className={viewMode === 'lines' ? 'btn btn-primary' : 'btn btn-ghost'}
                  aria-pressed={viewMode === 'lines'}
                  onClick={() => setViewMode('lines')}
                >
                  行ごと
                </button>
                <button
                  type="button"
                  className={viewMode === 'paragraphs' ? 'btn btn-primary' : 'btn btn-ghost'}
                  aria-pressed={viewMode === 'paragraphs'}
                  onClick={() => setViewMode('paragraphs')}
                >
                  段落プレビュー
                </button>
              </div>
              {viewMode === 'lines' ? (
                <OcrLineList
                  lines={lines}
                  selectedLineId={selectedLineId}
                  onSelectLine={setSelectedLineId}
                  registerTextareaRef={(id, el) => {
                    if (el) textareas.current.set(id, el)
                    else textareas.current.delete(id)
                  }}
                  onCommit={(lineId, text) => void ocr.updateLine(page!.id, lineId, text)}
                  onDelete={(lineId) => void ocr.deleteLine(page!.id, lineId)}
                  onMove={(lineId, to) => void ocr.moveLine(page!.id, lineId, to)}
                />
              ) : (
                <OcrParagraphList lines={lines} />
              )}
            </>
          ) : (
            <p className="ocr-review__empty">このページはまだOCRされていません。</p>
          )}
        </div>
      </div>

      <p className="ocr-review__attribution">
        OCRモデル: 国立国会図書館 NDLOCR-Lite (
        <a
          href="https://creativecommons.org/licenses/by/4.0/deed.ja"
          target="_blank"
          rel="noopener noreferrer"
        >
          CC BY 4.0
        </a>
        ) のモデルを ONNX 形式のまま配信
      </p>
    </div>
  )
}
