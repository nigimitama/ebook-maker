import { useEffect, useMemo, useState } from 'react'
import { BULK_ADJUST_LABELS, useBook } from './hooks/useBook'
import { useOcr } from './hooks/useOcr'
import { ImportPanel } from './components/ImportPanel'
import { PageList } from './components/PageList'
import { PageZoomModal } from './components/PageZoomModal'
import { AdjustmentEditor } from './components/AdjustmentEditor'
import type { AdjustmentSection } from './components/AdjustmentEditor'
import { BulkAdjustBar } from './components/BulkAdjustBar'
import { OcrReview } from './components/OcrReview'
import { useChapters } from './hooks/useChapters'
import { ChaptersStep } from './components/ChaptersStep'
import { TitleStep } from './components/TitleStep'
import { MetadataForm } from './components/MetadataForm'
import { detectTocPages } from './lib/toc/detectTocPages'
import { defaultBodyStartIndex, parseToc } from './lib/toc/parseToc'
import { ExportPanel } from './components/ExportPanel'
import { DEFAULT_ADJUSTMENT, EMPTY_TITLE_SELECTION, EMPTY_TOC_SELECTION } from './types'
import type { AdjustmentParams, TitleSelection, TocSelection } from './types'
import { installAutomationApi, toAutomationPageSummary } from './lib/automationApi'

const STEPS = [
  '読み込み',
  '並べ替え',
  '明るさ・コントラスト補正',
  '傾き補正',
  'リサイズ・圧縮',
  'OCR確認・修正',
  'タイトルの設定',
  '目次の作成',
  '詳細＆書き出し',
] as const

// 工程の番号。STEPS の並びと一致させる。
const STEP_IMPORT = 0
const STEP_ARRANGE = 1
const STEP_TONE = 2
const STEP_ROTATION = 3
const STEP_OUTPUT = 4
const STEP_OCR = 5
const STEP_TITLE = 6
const STEP_TOC = 7
const EXPORT_STEP = STEPS.length - 1

// 本文の見出しの下に出す、その工程で何をするかの一言。
const STEP_DESCRIPTIONS: Record<number, string> = {
  [STEP_IMPORT]: 'スキャンした画像を追加します。画像はこの端末のブラウザ内だけで処理され、外部には送信されません。',
  [STEP_ARRANGE]: 'ページの順番を整え、不要なページを削除します。見開きページはここで1枚に結合できます。',
  [STEP_TONE]:
    'ページの明るさ・コントラストを調整します。サムネイルをクリックすると、補正前と補正後を並べて見比べられます。',
  [STEP_ROTATION]:
    'スキャンしたときの小さな傾きを直します。サムネイルをクリックすると、補正前と補正後を並べて見比べられます。',
  [STEP_OUTPUT]: '書き出す画像の大きさ(リサイズ)と画質(JPEG品質)を決めます。小さくするほどファイルが軽くなります。',
  [STEP_OCR]: '文字認識(OCR)を実行し、読み取り結果を確認・修正します。結果はタイトル・目次の入力やテキスト保存に使えます。',
  [STEP_TITLE]: '本のタイトルと著者を入力します。表紙をOCRすると、読み取った文字から選んで入力できます。',
  [STEP_TOC]: '目次ページのOCR結果から章立てを作ります。書き出し時にPDFのしおり・EPUBの目次になります。',
  [EXPORT_STEP]: '形式を選んで、PDFまたはEPUBとして書き出します。',
}

// 補正の各工程で出す調整項目。
const ADJUST_SECTION_BY_STEP: Record<number, AdjustmentSection> = {
  [STEP_TONE]: 'tone',
  [STEP_ROTATION]: 'rotation',
  [STEP_OUTPUT]: 'output',
}

// 拡大表示の「補正前」は、その工程の調整だけを外したもの。ほかの工程の調整は
// 両方に入るので、その工程で何が変わったかだけを見比べられる。
// リサイズ・圧縮は画素の見た目がほぼ変わらない(画質はJPEG化の時にしか効かない)ので比べない。
const COMPARE_BEFORE_BY_STEP: Record<number, (adjustment: AdjustmentParams) => AdjustmentParams> = {
  [STEP_TONE]: (adjustment) => ({ ...adjustment, brightness: 0, contrast: 0 }),
  [STEP_ROTATION]: (adjustment) => ({ ...adjustment, rotation: 0 }),
}

// 取り消せる一括調整を、それを行った工程でだけ見せる。
const BULK_ADJUST_SECTION: Record<string, AdjustmentSection> = {
  [BULK_ADJUST_LABELS.tone]: 'tone',
  [BULK_ADJUST_LABELS.autoTone]: 'tone',
  [BULK_ADJUST_LABELS.skew]: 'rotation',
  [BULK_ADJUST_LABELS.resize]: 'output',
  [BULK_ADJUST_LABELS.quality]: 'output',
}

export function App() {
  const book = useBook()
  const selectedPage = book.pages.find((p) => p.id === book.selectedPageId)
  const [step, setStep] = useState(0)
  // 傾き補正の補助線。プレビューと拡大表示(補正前後)で同じ状態を使う。
  const [showRotationGuides, setShowRotationGuides] = useState(false)
  // 右側のプレビューから開いた拡大表示の工程(閉じていれば null)。工程を移ったら
  // 持ち越さない(一覧側は key で作り直して閉じるのに合わせる)。
  const [previewZoomStep, setPreviewZoomStep] = useState<number | null>(null)
  if (previewZoomStep !== null && previewZoomStep !== step) setPreviewZoomStep(null)
  const [maxStep, setMaxStep] = useState(0)
  // 実際に開いた工程。スキップで飛び越えた工程は、選べても「済」には見せない。
  const [visited, setVisited] = useState<ReadonlySet<number>>(() => new Set([0]))
  // 書き出し工程の「戻る」の行き先。スキップで来たなら、飛ばした工程ではなく来た工程へ戻す。
  const [exportBackStep, setExportBackStep] = useState(STEP_TOC)
  // ページが削除・結合・取り消しされたら保存済みのOCR結果を読み直させる。
  // 配列そのものを渡すと毎描画で別参照になるため、IDの並びで memo する。
  const pageIds = useMemo(() => book.pages.map((p) => p.id), [book.pages])
  const ocr = useOcr(book.getStore, { pageIds })
  const chapters = useChapters(book.getStore, { pageIds })

  // タイトル候補・目次ページの選択は、工程を離れて戻っても消えないようここで持つ。
  const [titleSelection, setTitleSelection] = useState<TitleSelection>(EMPTY_TITLE_SELECTION)
  const [tocSelectionState, setTocSelection] = useState<TocSelection>(EMPTY_TOC_SELECTION)
  // 削除・結合で消えたページは目次ページの選択から外す。
  const tocSelection = useMemo(
    () => ({
      ...tocSelectionState,
      tocPageIds: tocSelectionState.tocPageIds.filter((id) => pageIds.includes(id)),
    }),
    [tocSelectionState, pageIds],
  )

  const error = book.error ?? chapters.error
  // 補正の工程(明るさ・コントラスト/傾き/リサイズ・圧縮)なら、その工程で出す調整項目。
  const adjustSection: AdjustmentSection | undefined = ADJUST_SECTION_BY_STEP[step]

  function goTo(next: number) {
    if (next === EXPORT_STEP && step !== EXPORT_STEP) setExportBackStep(step)
    setStep(next)
    setMaxStep((current) => Math.max(current, next))
    setVisited((current) => (current.has(next) ? current : new Set(current).add(next)))
  }

  // 並べ替え〜OCR確認・修正の工程に入ったとき、まだ何も選ばれていなければ
  // 1ページ目を選ぶ。補正とOCRの画面は選択中ページの画素(selectedImage)を描画する。
  useEffect(() => {
    if (step < STEP_ARRANGE || step > STEP_OCR) return
    if (selectedPage) return
    const first = book.pages[0]
    if (first) void book.selectPage(first.id)
  }, [step, selectedPage, book.pages, book.selectPage])

  // 傾きの自動推定で「要確認」になったページ。一覧の並び順。
  const uncertainRotationPageIds = book.pages
    .filter((page) => page.adjustment?.rotationUncertain)
    .map((page) => page.id)

  // 選択中のページより後ろにある次の「要確認」ページへ移る(末尾まで来たら先頭に戻る)。
  function selectNextUncertainPage() {
    if (uncertainRotationPageIds.length === 0) return
    const order = book.pages.map((page) => page.id)
    const current = book.selectedPageId ? order.indexOf(book.selectedPageId) : -1
    const next =
      uncertainRotationPageIds.find((id) => order.indexOf(id) > current) ?? uncertainRotationPageIds[0]
    void book.selectPage(next)
  }

  // Claude Code等の外部エージェントがブラウザ越しにアプリを操作できるよう、
  // window.EbookMaker としてAPIを公開する(詳細: window.EbookMaker.describe())。
  useEffect(() => {
    installAutomationApi({
      getState: () => ({
        step,
        maxStep,
        pages: book.pages.map(toAutomationPageSummary),
        selectedPageId: book.selectedPageId,
        metadata: book.metadata,
        error: book.error,
        importProgress: book.importProgress,
        canUndoClearAll: book.canUndoClearAll,
        lastBulkAdjust: book.lastBulkAdjust,
        skewProgress: book.skewProgress,
        ocr: {
          running: ocr.running,
          progress: ocr.progress,
          concurrency: ocr.concurrency,
          maxConcurrency: ocr.maxConcurrency,
        },
        chapters: chapters.chapters,
      }),
      goToStep: goTo,
      getChapters: () => chapters.chapters,
      setChapters: chapters.setChapters,
      detectTocPages: () => detectTocPages(pageIds, ocr.results),
      parseToc: (tocPageIds, bodyStartPageId) => {
        if (bodyStartPageId && !pageIds.includes(bodyStartPageId)) {
          throw new Error(`bodyStartPageId が見つかりません: ${bodyStartPageId}`)
        }
        const bodyStart = bodyStartPageId
          ? pageIds.indexOf(bodyStartPageId)
          : defaultBodyStartIndex(pageIds, tocPageIds)
        return parseToc(tocPageIds, ocr.results, pageIds, bodyStart)
      },
      runOcr: ocr.runOne,
      runOcrAll: (opts) => ocr.runAll(pageIds, opts),
      getOcr: (pageId) => ocr.results[pageId],
      getOcrConcurrency: () => ({ value: ocr.concurrency, max: ocr.maxConcurrency }),
      setOcrConcurrency: ocr.setConcurrency,
      setOcrLineText: ocr.updateLine,
      importFiles: book.importFiles,
      selectPage: book.selectPage,
      updateAdjustment: book.updateAdjustment,
      applyResizeToAllPages: book.applyResizeToAllPages,
      applyQualityToAllPages: book.applyQualityToAllPages,
      applyToneToAllPages: book.applyToneToAllPages,
      autoAdjustAllPages: book.autoAdjustAllPages,
      estimateSkewAllPages: book.estimateSkewAllPages,
      undoBulkAdjust: book.undoBulkAdjust,
      reorderPages: book.reorderPages,
      deletePage: book.deletePage,
      clearAllPages: book.clearAllPages,
      undoClearAll: book.undoClearAll,
      confirmMerge: book.confirmMerge,
      setMetadata: book.setMetadata,
      exportBook: book.exportBook,
      clearError: book.clearError,
    })
  })

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header__brand">
          <span className="app-header__mark" aria-hidden="true" />
          <h1>ebook-maker</h1>
        </div>
        <p className="app-header__tagline">スキャン画像からPDF・EPUBを作る — 画像はブラウザの外に出ません</p>
      </header>
      {error && (
        <div role="alert" data-testid="error-banner" className="error-banner">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              book.clearError()
              chapters.clearError()
            }}
          >
            閉じる
          </button>
        </div>
      )}

      <div className="wizard">
        <nav className="rail">
          <div className="rail__title">新規ブック</div>
          <div className="rail__steps">
            {STEPS.map((label, index) => {
              const isActive = index === step
              const isReachable = index <= maxStep
              return (
                <div
                  key={label}
                  className={
                    isActive
                      ? 'step step--active'
                      : !isReachable
                        ? 'step step--disabled'
                        : visited.has(index)
                          ? 'step step--done'
                          : 'step step--skipped'
                  }
                  role="button"
                  tabIndex={isReachable && !isActive ? 0 : -1}
                  aria-current={isActive ? 'step' : undefined}
                  aria-disabled={!isReachable || undefined}
                  onClick={() => isReachable && goTo(index)}
                  onKeyDown={(event) => {
                    if ((event.key === 'Enter' || event.key === ' ') && isReachable) {
                      event.preventDefault()
                      goTo(index)
                    }
                  }}
                >
                  <span className="stepnum">{index + 1}</span>
                  <span className="step__label">{label}</span>
                </div>
              )
            })}
          </div>
          <div className="rail__nav">
            {step === STEP_IMPORT && (
              <button
                type="button"
                className="btn btn-primary"
                disabled={book.pages.length === 0}
                onClick={() => goTo(STEP_ARRANGE)}
              >
                次へ
              </button>
            )}
            {step >= STEP_ARRANGE && step <= STEP_OUTPUT && (
              <>
                <button type="button" className="btn btn-primary" onClick={() => goTo(step + 1)}>
                  {step === STEP_OUTPUT ? 'OCRへ進む' : `${STEPS[step + 1]}へ進む`}
                </button>
                {/* 補正とOCRは任意工程。使わない人がここで詰まらないよう、書き出しへ直行できる。 */}
                <button type="button" className="btn btn-ghost" onClick={() => goTo(EXPORT_STEP)}>
                  OCRをスキップして書き出しへ
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => goTo(step - 1)}>
                  戻る
                </button>
              </>
            )}
            {step === STEP_OCR && (
              <>
                <button type="button" className="btn btn-primary" onClick={() => goTo(STEP_TITLE)}>
                  タイトルの設定へ進む
                </button>
                {/* タイトル・目次の設定も任意工程(タイトルは書き出し工程でも入力できる)。
                    既存の章立ては消さずに書き出しへ進む。 */}
                <button type="button" className="btn btn-ghost" onClick={() => goTo(EXPORT_STEP)}>
                  タイトル・目次の設定をスキップして書き出しへ
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => goTo(STEP_OUTPUT)}>
                  戻る
                </button>
              </>
            )}
            {step === STEP_TITLE && (
              <>
                <button type="button" className="btn btn-primary" onClick={() => goTo(STEP_TOC)}>
                  目次の作成へ進む
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => goTo(STEP_OCR)}>
                  戻る
                </button>
              </>
            )}
            {step === STEP_TOC && (
              <>
                <button type="button" className="btn btn-primary" onClick={() => goTo(EXPORT_STEP)}>
                  詳細情報へ進む
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => goTo(STEP_TITLE)}>
                  戻る
                </button>
              </>
            )}
            {step === EXPORT_STEP && (
              <button type="button" className="btn btn-ghost" onClick={() => goTo(exportBackStep)}>
                {STEPS[exportBackStep]}へ戻る
              </button>
            )}
          </div>
        </nav>

        <div className="step-content">
          <header className="step-header">
            <p className="step-header__eyebrow">
              STEP {step + 1} / {STEPS.length}
            </p>
            <h2 className="step-header__title">{STEPS[step]}</h2>
            <p className="step-header__desc">{STEP_DESCRIPTIONS[step]}</p>
          </header>
          {adjustSection && (
            <BulkAdjustBar
              section={adjustSection}
              disabled={book.pages.length === 0}
              onAutoAdjustAllPages={() => void book.autoAdjustAllPages()}
              onEstimateSkewAllPages={() => void book.estimateSkewAllPages()}
              skewProgress={book.skewProgress}
              uncertainRotationCount={uncertainRotationPageIds.length}
              onSelectNextUncertainPage={selectNextUncertainPage}
              // 取り消しは、その一括調整をした工程でだけ出す(何を取り消すのか紛らわしいため)
              lastBulkAdjust={
                book.lastBulkAdjust && BULK_ADJUST_SECTION[book.lastBulkAdjust] === adjustSection
                  ? book.lastBulkAdjust
                  : null
              }
              onUndoBulkAdjust={() => void book.undoBulkAdjust()}
            />
          )}
          {step === STEP_IMPORT && (
            <>
              <ImportPanel
                onImport={book.importFiles}
                pageCount={book.pages.length}
                onClearAll={book.clearAllPages}
                canUndoClearAll={book.canUndoClearAll}
                onUndoClearAll={book.undoClearAll}
                importProgress={book.importProgress}
              />
            </>
          )}

          {step === STEP_ARRANGE && (
            <div className="page-adjust-layout">
              <div className="page-adjust-layout__list">
                <PageList
                  pages={book.pages}
                  thumbnails={book.thumbnails}
                  selectedPageId={book.selectedPageId}
                  selectedImage={book.selectedImage}
                  onSelect={book.selectPage}
                  onReorder={book.reorderPages}
                  onDelete={book.deletePage}
                  onConfirmMerge={book.confirmMerge}
                />
              </div>
            </div>
          )}

          {adjustSection && (
            <div className="page-adjust-layout">
              <div className="page-adjust-layout__list">
                <PageList
                  // 工程ごとに一覧を作り直し、開いていた拡大表示を持ち越さない。
                  key={adjustSection}
                  mode="select"
                  pages={book.pages}
                  thumbnails={book.thumbnails}
                  selectedPageId={book.selectedPageId}
                  selectedImage={book.selectedImage}
                  onSelect={book.selectPage}
                  compareBefore={COMPARE_BEFORE_BY_STEP[step]}
                  // 補助線は傾き補正工程でだけ拡大表示にも出す
                  showGuides={adjustSection === 'rotation' ? showRotationGuides : undefined}
                  onShowGuidesChange={adjustSection === 'rotation' ? setShowRotationGuides : undefined}
                  // 画質はリサイズ・圧縮の工程で決めるので、その工程でだけ出す
                  showQualityBadge={adjustSection === 'output'}
                />
              </div>
              <div className="page-adjust-layout__preview">
                {selectedPage &&
                  (book.selectedImage ? (
                    <AdjustmentEditor
                      image={book.selectedImage}
                      section={adjustSection}
                      adjustment={selectedPage.adjustment ?? DEFAULT_ADJUSTMENT}
                      onAdjustmentChange={(params) => book.updateAdjustment(selectedPage.id, params)}
                      onApplyResizeToAllPages={() => book.applyResizeToAllPages(selectedPage.id)}
                      onApplyQualityToAllPages={() => book.applyQualityToAllPages(selectedPage.id)}
                      onApplyToneToAllPages={() => book.applyToneToAllPages(selectedPage.id)}
                      showGuides={showRotationGuides}
                      onShowGuidesChange={setShowRotationGuides}
                      onZoom={() => setPreviewZoomStep(step)}
                    />
                  ) : (
                    // 画素の準備が整うまでの繋ぎ。ここでエディタごと消すと、ページを
                    // 切り替えるたびにパネルが一瞬消えて壊れて見える。
                    <div className="panel" data-testid="preview-loading">
                      プレビューを準備中...
                    </div>
                  ))}
                {selectedPage && previewZoomStep === step && (
                  <PageZoomModal
                    page={selectedPage}
                    selectedPageId={book.selectedPageId}
                    selectedImage={book.selectedImage}
                    onClose={() => setPreviewZoomStep(null)}
                    compareBefore={COMPARE_BEFORE_BY_STEP[step]}
                    showGuides={adjustSection === 'rotation' ? showRotationGuides : undefined}
                    onShowGuidesChange={adjustSection === 'rotation' ? setShowRotationGuides : undefined}
                  />
                )}
              </div>
            </div>
          )}

          {step === STEP_OCR && (
            <OcrReview
              pages={book.pages}
              thumbnails={book.thumbnails}
              selectedPageId={book.selectedPageId}
              selectedImage={book.selectedImage}
              onSelect={book.selectPage}
              ocr={ocr}
              title={book.metadata.title}
            />
          )}

          {step === STEP_TITLE && (
            <TitleStep
              coverPage={book.pages[0]}
              thumbnail={book.pages[0] ? book.thumbnails[book.pages[0].id] : undefined}
              ocrResult={book.pages[0] ? ocr.results[book.pages[0].id] : undefined}
              ocrRunning={ocr.running}
              onRunOcr={() => {
                const cover = book.pages[0]
                if (cover) void ocr.runOne(cover.id)
              }}
              metadata={book.metadata}
              onChange={book.setMetadata}
              getPagePreview={book.getPagePreview}
              selection={titleSelection}
              onSelectionChange={setTitleSelection}
            />
          )}

          {step === STEP_TOC && (
            <ChaptersStep
              pages={book.pages}
              thumbnails={book.thumbnails}
              ocrResults={ocr.results}
              ocrRunning={ocr.running}
              onRunOcr={(ids) => void ocr.runAll(ids, { skipDone: true })}
              chapters={chapters.chapters}
              onChange={(next) => chapters.setChapters(next).catch(() => {})}
              getPagePreview={book.getPagePreview}
              onUpdateOcrLine={(pageId, lineId, text) => void ocr.updateLine(pageId, lineId, text)}
              onDeleteOcrLine={(pageId, lineId) => void ocr.deleteLine(pageId, lineId)}
              onMoveOcrLine={(pageId, lineId, toIndex) => void ocr.moveLine(pageId, lineId, toIndex)}
              tocSelection={tocSelection}
              onTocSelectionChange={setTocSelection}
            />
          )}

          {step === EXPORT_STEP && (
            <>
              <MetadataForm metadata={book.metadata} onChange={book.setMetadata} />
              <ExportPanel
                onExport={book.exportBook}
                title={book.metadata.title}
                chapterCount={chapters.chapters.length}
              />
            </>
          )}
        </div>
      </div>
    </div>
  )
}
