import { describe, it, expect, vi } from 'vitest'
import { act, render, screen, fireEvent, within } from '@testing-library/react'
import { App } from './App'
import * as useBookModule from './hooks/useBook'
import * as useChaptersModule from './hooks/useChapters'
import type { UseBookResult } from './hooks/useBook'

function mockBook(overrides: Partial<UseBookResult> = {}): UseBookResult {
  return {
    pages: [],
    getStore: vi.fn(async () => null),
    thumbnails: {},
    metadata: { title: '', author: '' },
    selectedPageId: null,
    selectedImage: null,
    getPagePreview: vi.fn(),
    importFiles: vi.fn(),
    selectPage: vi.fn(),
    updateAdjustment: vi.fn(),
    applyResizeToAllPages: vi.fn(),
    applyQualityToAllPages: vi.fn(),
    applyToneToAllPages: vi.fn(),
    autoAdjustAllPages: vi.fn(),
    estimateSkewAllPages: vi.fn(),
    skewProgress: null,
    lastBulkAdjust: null,
    undoBulkAdjust: vi.fn(),
    reorderPages: vi.fn(),
    deletePage: vi.fn(),
    confirmMerge: vi.fn(),
    clearAllPages: vi.fn(),
    canUndoClearAll: false,
    undoClearAll: vi.fn(),
    setMetadata: vi.fn(),
    exportBook: vi.fn(),
    importProgress: null,
    error: null,
    clearError: vi.fn(),
    ...overrides,
  }
}

// 読み込み → 並べ替え → 補正3工程 → OCR確認・修正 と「進む」で進める。
function advanceToOcr() {
  fireEvent.click(screen.getByText('次へ'))
  fireEvent.click(screen.getByText('明るさ・コントラスト補正へ進む'))
  fireEvent.click(screen.getByText('傾き補正へ進む'))
  fireEvent.click(screen.getByText('リサイズ・圧縮へ進む'))
  fireEvent.click(screen.getByText('OCRへ進む'))
}

const selectedImage = { data: new Uint8ClampedArray(16), width: 2, height: 2 }

const page = {
  id: 'a',
  order: 0,
  blobId: 'blob-a',
  width: 10,
  height: 10,
  adjustment: { brightness: 0, contrast: 0 },
}

describe('App', () => {
  it('shows only the import step when there are no pages yet, with 次へ disabled', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(mockBook())
    render(<App />)
    expect(screen.getByText('ファイルを選択')).toBeInTheDocument()
    expect(screen.queryByText('書き出し')).not.toBeInTheDocument()
    expect(screen.getByText('次へ')).toBeDisabled()
  })

  it('advances to the 並べ替え step and shows the page list and merge action, without adjustment controls', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({ pages: [page], thumbnails: { a: 'blob:a' } }),
    )
    render(<App />)
    fireEvent.click(screen.getByText('次へ'))
    expect(screen.getByText('見開き結合')).toBeInTheDocument()
    expect(screen.queryByTestId('brightness-slider')).not.toBeInTheDocument()
  })

  it('shows the nine steps of the flow', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(mockBook())
    render(<App />)
    for (const label of [
      '読み込み',
      '並べ替え',
      '明るさ・コントラスト補正',
      '傾き補正',
      'リサイズ・圧縮',
      'OCR確認・修正',
      'タイトルの設定',
      '目次の作成',
      '詳細＆書き出し',
    ]) {
      expect(within(screen.getByRole('navigation')).getByText(label)).toBeInTheDocument()
    }
  })

  it('advances from 並べ替え through the three adjustment steps to the OCR確認・修正 step', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({ pages: [page], thumbnails: { a: 'blob:a' } }),
    )
    render(<App />)
    advanceToOcr()
    expect(screen.getByText('このページをOCR')).toBeInTheDocument()
  })

  // 補正の各工程は、その工程の調整項目だけを出す。並べ替えの操作も出さない。
  it('shows only the controls of each adjustment step', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({ pages: [page], thumbnails: { a: 'blob:a' }, selectedPageId: 'a', selectedImage }),
    )
    render(<App />)
    fireEvent.click(screen.getByText('次へ'))

    fireEvent.click(screen.getByText('明るさ・コントラスト補正へ進む'))
    expect(screen.getByTestId('brightness-slider')).toBeInTheDocument()
    expect(screen.queryByTestId('rotation-slider')).not.toBeInTheDocument()
    expect(screen.queryByTestId('quality-slider')).not.toBeInTheDocument()
    expect(screen.queryByText('見開き結合')).not.toBeInTheDocument()

    fireEvent.click(screen.getByText('傾き補正へ進む'))
    expect(screen.getByTestId('rotation-slider')).toBeInTheDocument()
    expect(screen.getByTestId('estimate-skew-all')).toBeInTheDocument()
    expect(screen.queryByTestId('brightness-slider')).not.toBeInTheDocument()
    expect(screen.queryByTestId('quality-slider')).not.toBeInTheDocument()

    fireEvent.click(screen.getByText('リサイズ・圧縮へ進む'))
    expect(screen.getByTestId('quality-slider')).toBeInTheDocument()
    expect(screen.getByTestId('resize-mode-none')).toBeInTheDocument()
    expect(screen.queryByTestId('brightness-slider')).not.toBeInTheDocument()
    expect(screen.queryByTestId('rotation-slider')).not.toBeInTheDocument()

    fireEvent.click(screen.getByText('戻る'))
    expect(screen.getByTestId('rotation-slider')).toBeInTheDocument()
  })

  // 全ページの一括補正は、工程の見出しとページ一覧の間に置く。
  it('places the all-pages auto adjust buttons between the step header and the page list', () => {
    const autoAdjustAllPages = vi.fn(async () => {})
    const estimateSkewAllPages = vi.fn(async () => {})
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({
        pages: [page],
        thumbnails: { a: 'blob:a' },
        selectedPageId: 'a',
        selectedImage,
        autoAdjustAllPages,
        estimateSkewAllPages,
      }),
    )
    const { container } = render(<App />)
    fireEvent.click(screen.getByText('次へ'))

    function expectBetweenHeaderAndList(button: HTMLElement) {
      const header = container.querySelector('.step-header')!
      const layout = container.querySelector('.page-adjust-layout')!
      expect(layout.contains(button)).toBe(false)
      expect(header.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(button.compareDocumentPosition(layout) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }

    fireEvent.click(screen.getByText('明るさ・コントラスト補正へ進む'))
    expectBetweenHeaderAndList(screen.getByTestId('auto-adjust-all'))
    fireEvent.click(screen.getByTestId('auto-adjust-all'))
    expect(autoAdjustAllPages).toHaveBeenCalled()

    fireEvent.click(screen.getByText('傾き補正へ進む'))
    expect(screen.queryByTestId('auto-adjust-all')).not.toBeInTheDocument()
    expectBetweenHeaderAndList(screen.getByTestId('estimate-skew-all'))
    fireEvent.click(screen.getByTestId('estimate-skew-all'))
    expect(estimateSkewAllPages).toHaveBeenCalled()

    fireEvent.click(screen.getByText('リサイズ・圧縮へ進む'))
    expect(screen.queryByTestId('bulk-adjust-bar')).not.toBeInTheDocument()
  })

  // 画質の目印はリサイズ・圧縮の工程からだけ出す。
  it('shows the quality badge only on the リサイズ・圧縮 step', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({ pages: [page], thumbnails: { a: 'blob:a' }, selectedPageId: 'a', selectedImage }),
    )
    render(<App />)
    fireEvent.click(screen.getByText('次へ'))
    expect(screen.queryByTestId('quality-badge-a')).not.toBeInTheDocument()
    for (const next of ['明るさ・コントラスト補正へ進む', '傾き補正へ進む']) {
      fireEvent.click(screen.getByText(next))
      expect(screen.queryByTestId('quality-badge-a')).not.toBeInTheDocument()
    }
    fireEvent.click(screen.getByText('リサイズ・圧縮へ進む'))
    expect(screen.getByTestId('quality-badge-a')).toHaveTextContent('画質 75')
  })

  // サムネイルの拡大表示で、補正の工程では補正前と補正後を並べる。
  it('compares before and after in the enlarged view on the 明るさ・コントラスト補正 and 傾き補正 steps', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({ pages: [page], thumbnails: { a: 'blob:a' }, selectedPageId: 'a', selectedImage }),
    )
    render(<App />)
    fireEvent.click(screen.getByText('次へ'))
    fireEvent.click(screen.getByRole('button', { name: 'ページ 1を拡大表示' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByTestId('before-after')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('閉じる'))

    for (const next of ['明るさ・コントラスト補正へ進む', '傾き補正へ進む']) {
      fireEvent.click(screen.getByText(next))
      fireEvent.click(screen.getByRole('button', { name: 'ページ 1を拡大表示' }))
      expect(screen.getByTestId('before-after')).toBeInTheDocument()
      fireEvent.click(screen.getByText('閉じる'))
    }

    fireEvent.click(screen.getByText('リサイズ・圧縮へ進む'))
    fireEvent.click(screen.getByRole('button', { name: 'ページ 1を拡大表示' }))
    expect(screen.queryByTestId('before-after')).not.toBeInTheDocument()
  })

  // 右側のプレビューをクリックしても、その工程のサムネイルと同じ拡大表示が開く。
  it('opens the same enlarged view from the right-side preview as from the thumbnail on each adjustment step', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({ pages: [page], thumbnails: { a: 'blob:a' }, selectedPageId: 'a', selectedImage }),
    )
    render(<App />)
    fireEvent.click(screen.getByText('次へ'))

    fireEvent.click(screen.getByText('明るさ・コントラスト補正へ進む'))
    fireEvent.click(screen.getByRole('button', { name: 'プレビューを拡大表示' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByTestId('before-after')).toBeInTheDocument()
    expect(screen.queryByTestId('zoom-guides-toggle')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('閉じる'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click(screen.getByText('傾き補正へ進む'))
    fireEvent.click(screen.getByRole('button', { name: 'プレビューを拡大表示' }))
    expect(screen.getByTestId('before-after')).toBeInTheDocument()
    // 補助線の切り替えはプレビュー側と同じ状態を使う
    fireEvent.click(screen.getByTestId('zoom-guides-toggle'))
    expect(screen.getByTestId('thumb-modal-canvas-before-guides')).toBeInTheDocument()
    fireEvent.click(screen.getByText('閉じる'))
    expect(screen.getByTestId('rotation-guides')).toBeInTheDocument()

    fireEvent.click(screen.getByText('リサイズ・圧縮へ進む'))
    fireEvent.click(screen.getByRole('button', { name: 'プレビューを拡大表示' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByTestId('before-after')).not.toBeInTheDocument()
  })

  it('advances from the OCR確認・修正 step to タイトルの設定, then 目次の作成, then to 詳細＆書き出し', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({ pages: [page], thumbnails: { a: 'blob:a' } }),
    )
    render(<App />)
    advanceToOcr()
    fireEvent.click(screen.getByText('タイトルの設定へ進む'))
    fireEvent.click(screen.getByText('目次の作成へ進む'))
    expect(screen.getByText('章を追加')).toBeInTheDocument()
    fireEvent.click(screen.getByText('詳細情報へ進む'))
    expect(screen.getByText('書き出し')).toBeInTheDocument()
  })

  // タイトル・目次の設定も任意工程。OCR確認から直接書き出しへ進める。
  // (タイトルは書き出し工程でも入力できる。文言は飛ばす工程を正しく名指しする)
  it('lets the user skip the タイトル・目次 steps', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({ pages: [page], thumbnails: { a: 'blob:a' } }),
    )
    render(<App />)
    advanceToOcr()
    fireEvent.click(screen.getByText('タイトル・目次の設定をスキップして書き出しへ'))
    expect(screen.getByText('書き出し')).toBeInTheDocument()
    expect(screen.queryByText('章を追加')).not.toBeInTheDocument()
  })

  // OCRは任意工程。飛ばしても書き出しに進める。
  it('lets the user skip the OCR step and export directly', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({ pages: [page], thumbnails: { a: 'blob:a' } }),
    )
    render(<App />)
    fireEvent.click(screen.getByText('次へ'))
    fireEvent.click(screen.getByText('OCRをスキップして書き出しへ'))
    expect(screen.getByText('書き出し')).toBeInTheDocument()
    expect(screen.queryByText('このページをOCR')).not.toBeInTheDocument()
  })

  it('returns from the 書き出し step to the 目次の作成 step', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({ pages: [page], thumbnails: { a: 'blob:a' } }),
    )
    render(<App />)
    advanceToOcr()
    fireEvent.click(screen.getByText('タイトルの設定へ進む'))
    fireEvent.click(screen.getByText('目次の作成へ進む'))
    fireEvent.click(screen.getByText('詳細情報へ進む'))
    fireEvent.click(screen.getByText('目次の作成へ戻る'))
    expect(screen.getByText('章を追加')).toBeInTheDocument()
  })

  // 書き出しの「戻る」は、飛ばしてきた工程ではなく来た工程へ戻す。
  it('returns from 書き出し to 並べ替え when OCR was skipped', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({ pages: [page], thumbnails: { a: 'blob:a' } }),
    )
    render(<App />)
    fireEvent.click(screen.getByText('次へ'))
    fireEvent.click(screen.getByText('OCRをスキップして書き出しへ'))
    expect(screen.queryByText('目次の作成へ戻る')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('並べ替えへ戻る'))
    expect(screen.getByText('見開き結合')).toBeInTheDocument()
  })

  it('returns from 書き出し to OCR確認・修正 when the タイトル・目次 steps were skipped', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({ pages: [page], thumbnails: { a: 'blob:a' } }),
    )
    render(<App />)
    advanceToOcr()
    fireEvent.click(screen.getByText('タイトル・目次の設定をスキップして書き出しへ'))
    fireEvent.click(screen.getByText('OCR確認・修正へ戻る'))
    expect(screen.getByText('このページをOCR')).toBeInTheDocument()
  })

  // 飛ばした工程は「済」に見せない。ただし後から戻って作業できるよう、選べるままにする。
  it('marks skipped steps as skipped, not done, while keeping them reachable', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({ pages: [page], thumbnails: { a: 'blob:a' } }),
    )
    render(<App />)
    fireEvent.click(screen.getByText('次へ'))
    fireEvent.click(screen.getByText('OCRをスキップして書き出しへ'))
    const railStep = (label: string) => screen.getByText(label, { selector: '.rail span' }).closest('.step')!
    expect(railStep('並べ替え')).toHaveClass('step--done')
    for (const label of [
      '明るさ・コントラスト補正',
      '傾き補正',
      'リサイズ・圧縮',
      'OCR確認・修正',
      'タイトルの設定',
      '目次の作成',
    ]) {
      expect(railStep(label)).toHaveClass('step--skipped')
      expect(railStep(label)).not.toHaveClass('step--done')
    }
    fireEvent.click(railStep('目次の作成'))
    expect(screen.getByText('章を追加')).toBeInTheDocument()
  })

  it('shows the AdjustmentEditor on the 明るさ・コントラスト補正 step once a page is selected and its image is loaded', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({
        pages: [{ ...page, adjustment: { brightness: 5, contrast: 0 } }],
        thumbnails: { a: 'blob:a' },
        selectedPageId: 'a',
        selectedImage,
      }),
    )
    render(<App />)
    fireEvent.click(screen.getByText('次へ'))
    fireEvent.click(screen.getByText('明るさ・コントラスト補正へ進む'))
    expect(screen.getByTestId('brightness-slider')).toHaveValue('5')
  })

  it('lets the user undo the last bulk adjustment from the step it was made on', () => {
    const props = mockBook({
      pages: [page],
      thumbnails: { a: 'blob:a' },
      selectedPageId: 'a',
      selectedImage,
      lastBulkAdjust: '全ページを自動補正',
    })
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(props)
    render(<App />)
    fireEvent.click(screen.getByText('次へ'))
    fireEvent.click(screen.getByText('明るさ・コントラスト補正へ進む'))
    // プレビューの下ではなく、自動補正ボタンと同じ上部のバーに出す
    const undo = screen.getByRole('button', { name: '「全ページを自動補正」を取り消す' })
    expect(within(screen.getByTestId('bulk-adjust-bar')).getByTestId('auto-adjust-all')).toBeInTheDocument()
    expect(screen.getByTestId('bulk-adjust-bar')).toContainElement(undo)
    fireEvent.click(undo)
    expect(props.undoBulkAdjust).toHaveBeenCalled()
  })

  // 明るさの一括調整の取り消しは、傾き補正の工程には出さない(何を取り消すのか紛らわしいため)。
  it('shows the bulk undo only on the step of that adjustment', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({
        pages: [page],
        thumbnails: { a: 'blob:a' },
        selectedPageId: 'a',
        selectedImage,
        lastBulkAdjust: '全ページの傾きを自動補正',
      }),
    )
    render(<App />)
    fireEvent.click(screen.getByText('次へ'))
    fireEvent.click(screen.getByText('明るさ・コントラスト補正へ進む'))
    expect(screen.queryByRole('button', { name: /を取り消す/ })).not.toBeInTheDocument()
    fireEvent.click(screen.getByText('傾き補正へ進む'))
    expect(
      within(screen.getByTestId('bulk-adjust-bar')).getByRole('button', {
        name: '「全ページの傾きを自動補正」を取り消す',
      }),
    ).toBeInTheDocument()
  })

  it('shows a placeholder, not another page’s image, while the preview decodes', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({
        pages: [{ ...page, adjustment: { brightness: 5, contrast: 0 } }],
        thumbnails: { a: 'blob:a' },
        selectedPageId: 'a',
        // 選択は済んでいるが画素がまだ届いていない状態。
        selectedImage: null,
      }),
    )
    render(<App />)
    fireEvent.click(screen.getByText('次へ'))
    fireEvent.click(screen.getByText('明るさ・コントラスト補正へ進む'))
    expect(screen.getByTestId('preview-loading')).toBeInTheDocument()
    expect(screen.queryByTestId('adjustment-canvas')).not.toBeInTheDocument()
  })

  it('selects the first page automatically on entering the 並べ替え step', () => {
    const props = mockBook({ pages: [page], thumbnails: { a: 'blob:a' } })
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(props)
    render(<App />)
    fireEvent.click(screen.getByText('次へ'))
    expect(props.selectPage).toHaveBeenCalledWith('a')
  })

  // OCR画面も選択中ページの画素(selectedImage)に頼るため、自動選択が要る。
  it('selects the first page automatically on entering the OCR確認・修正 step', () => {
    const props = mockBook({ pages: [page], thumbnails: { a: 'blob:a' } })
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(props)
    render(<App />)
    fireEvent.click(screen.getByText('次へ'))
    fireEvent.click(screen.getByText('OCRをスキップして書き出しへ'))
    ;(props.selectPage as ReturnType<typeof vi.fn>).mockClear()
    fireEvent.click(screen.getByText('OCR確認・修正'))
    expect(props.selectPage).toHaveBeenCalledWith('a')
  })

  it('shows an error banner when the hook reports an error', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({ error: '読み込みに失敗しました: a.heic' }),
    )
    render(<App />)
    expect(screen.getByTestId('error-banner')).toHaveTextContent('読み込みに失敗しました: a.heic')
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('shows the chapter save error in the banner and clears it with 閉じる', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(mockBook())
    const clearError = vi.fn()
    vi.spyOn(useChaptersModule, 'useChapters').mockReturnValue({
      chapters: [],
      setChapters: vi.fn(),
      error: '目次の保存に失敗しました: x',
      clearError,
    })
    render(<App />)
    expect(screen.getByTestId('error-banner')).toHaveTextContent('目次の保存に失敗しました: x')
    fireEvent.click(screen.getByText('閉じる'))
    expect(clearError).toHaveBeenCalled()
  })

  it('parseToc throws for an unknown bodyStartPageId', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(mockBook())
    render(<App />)
    expect(() => window.EbookMaker?.parseToc([], 'no-such-id')).toThrow('no-such-id')
  })

  it('does not allow jumping to a step ahead of the furthest one reached via the rail', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({ pages: [page], thumbnails: { a: 'blob:a' } }),
    )
    render(<App />)
    fireEvent.click(screen.getByText('並べ替え'))
    expect(screen.queryByText('見開き結合')).not.toBeInTheDocument()
    expect(screen.getByText('ファイルを選択')).toBeInTheDocument()
  })

  it('exposes an automation API on window.EbookMaker that reflects the current step and pages', () => {
    vi.spyOn(useBookModule, 'useBook').mockReturnValue(
      mockBook({ pages: [page], thumbnails: { a: 'blob:a' }, selectedPageId: 'a' }),
    )
    render(<App />)

    const state = window.EbookMaker?.getState()

    expect(state?.step).toBe(0)
    expect(state?.pages).toEqual([
      { id: 'a', order: 0, fileName: undefined, width: 10, height: 10, adjustment: page.adjustment },
    ])
    expect(state?.selectedPageId).toBe('a')
    expect(state?.chapters).toEqual([])
    expect(window.EbookMaker?.getChapters()).toEqual([])

    act(() => window.EbookMaker?.goToStep(1))
    expect(screen.getByText('見開き結合')).toBeInTheDocument()
  })
})
