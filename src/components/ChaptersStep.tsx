import { useEffect, useMemo, useState } from 'react'
import type { OcrResult } from '../lib/ocr/types'
import { newChapterId, sortChapters } from '../lib/toc/chapters'
import { detectTocPages, tocScanWindow } from '../lib/toc/detectTocPages'
import { defaultBodyStartIndex, parseToc } from '../lib/toc/parseToc'
import type { Chapter, PageEntry, RawImage, TocSelection } from '../types'
import { OcrLineList } from './OcrLineList'
import { AdjustedPreview, ZoomModal } from './ZoomModal'
import { ZoomThumbButton } from './ZoomThumbButton'

export interface TocOcrPanelProps {
  result: OcrResult | undefined
  onUpdateLine: (lineId: string, text: string) => void
  onDeleteLine: (lineId: string) => void
  onMoveLine: (lineId: string, toIndex: number) => void
}

// 拡大表示モーダルの右側に出す、OCR結果の編集パネル。プレビュー画像を
// 見ながらその場でテキストの修正・並べ替え・削除ができる(目次を解析する前の
// 整形用途)。行の追加(枠選択)はOCR確認・修正ステップの役割なのでここでは扱わない。
function TocOcrPanel({ result, onUpdateLine, onDeleteLine, onMoveLine }: TocOcrPanelProps) {
  if (!result || result.lines.length === 0) {
    return (
      <div>
        <p className="toc-ocr-panel__title">OCR結果</p>
        <p>OCR未実施です。</p>
      </div>
    )
  }
  return (
    <div>
      <p className="toc-ocr-panel__title">OCR結果</p>
      <OcrLineList
        lines={result.lines}
        onCommit={(lineId, text) => onUpdateLine(lineId, text)}
        onDelete={(lineId) => onDeleteLine(lineId)}
        onMove={(lineId, toIndex) => onMoveLine(lineId, toIndex)}
      />
    </div>
  )
}

export interface ChaptersStepProps {
  pages: PageEntry[]
  thumbnails: Record<string, string>
  ocrResults: Record<string, OcrResult>
  ocrRunning: boolean
  /** 検出範囲(先頭N枚)のうち未OCRのページにOCRをかける。 */
  onRunOcr: (pageIds: string[]) => void
  chapters: Chapter[]
  onChange: (chapters: Chapter[]) => void
  /** 拡大表示用に、指定ページの原本から生成したプレビュー画素を取得する(サムネイルより高精細)。 */
  getPagePreview: (pageId: string) => Promise<RawImage>
  /** 拡大表示モーダル内でOCR結果を整形するための編集操作(OCR確認・修正ステップと共有)。 */
  onUpdateOcrLine: (pageId: string, lineId: string, text: string) => void
  onDeleteOcrLine: (pageId: string, lineId: string) => void
  onMoveOcrLine: (pageId: string, lineId: string, toIndex: number) => void
  tocSelection: TocSelection
  onTocSelectionChange: (selection: TocSelection) => void
}

export function ChaptersStep({
  pages,
  thumbnails,
  ocrResults,
  ocrRunning,
  onRunOcr,
  chapters,
  onChange,
  getPagePreview,
  onUpdateOcrLine,
  onDeleteOcrLine,
  onMoveOcrLine,
  tocSelection,
  onTocSelectionChange,
}: ChaptersStepProps) {
  const pageIds = useMemo(() => pages.map((p) => p.id), [pages])
  const { tocPageIds, bodyStart, bodyStartEdited } = tocSelection
  const [notice, setNotice] = useState<string | null>(null)
  // 解析での置き換え・章の削除の直前の章立て。手で直した内容が消える操作なので、
  // 直後に1回だけ取り消せるようにする。ほかの編集をしたら失効させる。
  const [undo, setUndo] = useState<{ label: string; message: string; chapters: Chapter[] } | null>(null)

  function commit(next: Chapter[]) {
    setUndo(null)
    onChange(next)
  }
  // サムネイルは小さく読みにくいので、クリックで拡大表示するモーダルを出す
  // (並べ替えページのZoomModal/AdjustedPreviewを流用)。サムネイルをそのまま
  // 引き延ばすと荒くなるため、開いたタイミングで原本から高精細プレビューを取得する。
  const [zoomPageId, setZoomPageId] = useState<string | null>(null)
  const [zoomImage, setZoomImage] = useState<RawImage | null>(null)
  const [zoomError, setZoomError] = useState<string | null>(null)

  useEffect(() => {
    setZoomImage(null)
    setZoomError(null)
    if (!zoomPageId) return
    let cancelled = false
    getPagePreview(zoomPageId)
      .then((image) => {
        if (!cancelled) setZoomImage(image)
      })
      .catch(() => {
        if (!cancelled) setZoomError('画像の読み込みに失敗しました')
      })
    return () => {
      cancelled = true
    }
  }, [zoomPageId, getPagePreview])

  const windowSize = tocScanWindow(pages.length)
  const detection = useMemo(() => detectTocPages(pageIds, ocrResults), [pageIds, ocrResults])

  function runDetection() {
    if (detection.pageIds.length > 0) {
      onTocSelectionChange({ ...tocSelection, tocPageIds: detection.pageIds, bodyStartEdited: false })
      setNotice(null)
    } else {
      setNotice('自動検出できませんでした。手動で選んでください')
    }
  }

  // 開いたとき、まだ目次ページが選ばれていなければ検出結果を事前選択する。
  useEffect(() => {
    if (tocPageIds.length === 0) runDetection()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 開いた時と、検出対象のOCR結果が届いた時だけ
  }, [detection])

  // 本文1ページ目の既定値は目次の次の画像。ユーザーが直したあとは動かさない。
  useEffect(() => {
    if (bodyStartEdited || tocPageIds.length === 0) return
    const next = defaultBodyStartIndex(pageIds, tocPageIds) + 1
    if (next !== bodyStart) onTocSelectionChange({ ...tocSelection, bodyStart: next })
  }, [tocSelection, tocPageIds, pageIds, bodyStart, bodyStartEdited, onTocSelectionChange])

  function toggleToc(id: string, checked: boolean) {
    onTocSelectionChange({
      ...tocSelection,
      tocPageIds: checked ? [...tocPageIds, id] : tocPageIds.filter((x) => x !== id),
    })
  }

  function handleParse() {
    const parsed = parseToc(tocPageIds, ocrResults, pageIds, bodyStart - 1)
    if (parsed.length === 0) {
      setNotice('目次から章を読み取れませんでした')
      return
    }
    setNotice(null)
    setUndo(
      chapters.length > 0
        ? { label: '目次の置き換え', message: '目次を解析結果で置き換えました', chapters }
        : null,
    )
    onChange(sortChapters(parsed, pageIds))
  }

  function updateChapter(id: string, patch: Partial<Chapter>, resort = false) {
    const next = chapters.map((c) => (c.id === id ? { ...c, ...patch } : c))
    commit(resort ? sortChapters(next, pageIds) : next)
  }

  function addChapter() {
    const last = chapters[chapters.length - 1]
    const pageId = last?.pageId ?? pageIds[0]
    if (!pageId) return
    commit([...chapters, { id: newChapterId(), title: '', pageId, level: 1 }])
  }

  const unscanned = detection.unscannedPageIds
  const zoomPage = pages.find((p) => p.id === zoomPageId) ?? null

  return (
    <div className="chapters-step">
      <div className="panel">
        <h2>目次ページ</h2>
        {unscanned.length > 0 && (
          <p>
            <span>{`先頭${windowSize}枚のうち${unscanned.length}枚が未OCRです`}</span>{' '}
            <button
              type="button"
              className="btn btn-ghost"
              disabled={ocrRunning}
              onClick={() => onRunOcr(unscanned)}
            >
              {`先頭${windowSize}枚をOCR`}
            </button>
          </p>
        )}
        <button type="button" className="btn btn-ghost" onClick={runDetection}>
          目次ページを自動検出
        </button>
        <div className="chapters-step__pages">
          {pages.map((p, i) => {
            const hasOcr = Boolean(ocrResults[p.id])
            return (
              <label key={p.id} className="chapters-step__page">
                {thumbnails[p.id] && (
                  <ZoomThumbButton
                    className="chapters-step__thumb-btn"
                    ariaLabel={`${i + 1}枚目を拡大表示`}
                    onClick={(event) => {
                      event.stopPropagation()
                      setZoomPageId(p.id)
                    }}
                  >
                    <img src={thumbnails[p.id]} alt="" />
                  </ZoomThumbButton>
                )}
                <input
                  type="checkbox"
                  aria-label={`${i + 1}枚目を目次ページにする`}
                  checked={tocPageIds.includes(p.id)}
                  disabled={!hasOcr}
                  onChange={(event) => toggleToc(p.id, event.target.checked)}
                />
                <span>{hasOcr ? `${i + 1}` : `${i + 1}(未OCR)`}</span>
              </label>
            )
          })}
        </div>
        <div className="chapters-step__parse">
          <label>
            本文1ページ目 = 画像
            <input
              type="number"
              min={1}
              max={Math.max(pages.length, 1)}
              aria-label="本文1ページ目は画像何枚目か"
              value={bodyStart}
              onChange={(event) => {
                onTocSelectionChange({
                  ...tocSelection,
                  bodyStart: Number(event.target.value) || 1,
                  bodyStartEdited: true,
                })
              }}
            />
            枚目
          </label>
          <button
            type="button"
            className="btn btn-primary"
            disabled={tocPageIds.length === 0}
            onClick={handleParse}
          >
            {chapters.length > 0 ? '目次を解析して置き換える' : '目次を解析'}
          </button>
        </div>
        {notice && <p role="status" className="chapters-step__notice">{notice}</p>}
      </div>

      <div className="panel">
        <h2>目次</h2>
        {undo && (
          <p className="chapters-step__undo" role="status">
            <span>{undo.message}</span>{' '}
            <button
              type="button"
              className="btn btn-ghost"
              aria-label={`「${undo.label}」を取り消す`}
              onClick={() => {
                setUndo(null)
                onChange(undo.chapters)
              }}
            >
              元に戻す
            </button>
          </p>
        )}
        {chapters.length === 0 && <p>目次はまだありません。目次を解析するか、手で追加してください。</p>}
        {chapters.map((chapter, i) => (
          <div key={chapter.id} className="chapters-step__row">
            {thumbnails[chapter.pageId] && (
              <ZoomThumbButton
                className="chapters-step__thumb-btn"
                ariaLabel={`章${i + 1}の開始ページを拡大表示`}
                onClick={() => setZoomPageId(chapter.pageId)}
              >
                <img src={thumbnails[chapter.pageId]} alt="" />
              </ZoomThumbButton>
            )}
            <input
              type="text"
              aria-label={`章${i + 1}のタイトル`}
              value={chapter.title}
              onChange={(event) => updateChapter(chapter.id, { title: event.target.value })}
            />
            <select
              aria-label={`章${i + 1}の開始ページ`}
              value={chapter.pageId}
              onChange={(event) => updateChapter(chapter.id, { pageId: event.target.value }, true)}
            >
              {pages.map((p, pageIndex) => (
                <option key={p.id} value={p.id}>
                  {`${pageIndex + 1}枚目`}
                </option>
              ))}
            </select>
            <select
              aria-label={`章${i + 1}の階層`}
              value={String(chapter.level >= 2 ? 2 : 1)}
              onChange={(event) => updateChapter(chapter.id, { level: Number(event.target.value) })}
            >
              <option value="1">章</option>
              <option value="2">節</option>
            </select>
            <button
              type="button"
              className="btn btn-ghost"
              aria-label={`章${i + 1}を削除`}
              onClick={() => {
                setUndo({
                  label: '章の削除',
                  message: `「${chapter.title || `章${i + 1}`}」を削除しました`,
                  chapters,
                })
                onChange(chapters.filter((c) => c.id !== chapter.id))
              }}
            >
              削除
            </button>
          </div>
        ))}
        <button type="button" className="btn btn-ghost" onClick={addChapter}>
          章を追加
        </button>
      </div>

      {zoomPage && (
        <ZoomModal
          label={zoomPage.fileName ?? `page ${zoomPage.order + 1}`}
          onClose={() => setZoomPageId(null)}
          sidePanel={
            <TocOcrPanel
              result={ocrResults[zoomPage.id]}
              onUpdateLine={(lineId, text) => onUpdateOcrLine(zoomPage.id, lineId, text)}
              onDeleteLine={(lineId) => onDeleteOcrLine(zoomPage.id, lineId)}
              onMoveLine={(lineId, toIndex) => onMoveOcrLine(zoomPage.id, lineId, toIndex)}
            />
          }
        >
          {zoomImage ? (
            <AdjustedPreview image={zoomImage} adjustment={zoomPage.adjustment} />
          ) : zoomError ? (
            <p>{zoomError}</p>
          ) : (
            <div className="thumb-modal__loading">loading...</div>
          )}
        </ZoomModal>
      )}
    </div>
  )
}
