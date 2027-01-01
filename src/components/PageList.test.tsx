import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, act, within } from '@testing-library/react'
import { PageList } from './PageList'
import type { AdjustmentParams, PageEntry } from '../types'

function page(id: string, order: number, fileName?: string): PageEntry {
  return {
    id,
    order,
    blobId: `blob-${id}`,
    fileName,
    width: 10,
    height: 10,
    adjustment: { brightness: 0, contrast: 0 },
  }
}

const pages = [page('a', 0, 'scan-01.png'), page('b', 1, 'scan-02.png'), page('c', 2)]
const thumbnails = { a: 'blob:a', b: 'blob:b', c: 'blob:c' }

function baseProps() {
  return {
    pages,
    thumbnails,
    selectedPageId: null as string | null,
    selectedImage: null,
    onSelect: vi.fn(),
    onReorder: vi.fn(),
    onDelete: vi.fn(),
    onConfirmMerge: vi.fn(),
  }
}

describe('PageList', () => {
  it('renders one row per page in order, showing the file name', () => {
    render(<PageList {...baseProps()} />)
    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(screen.getByText('scan-01.png')).toBeInTheDocument()
    expect(screen.getByText('scan-02.png')).toBeInTheDocument()
    // ファイル名を持たない古いページはページ番号にフォールバックする。
    expect(screen.getByText('ページ 3')).toBeInTheDocument()
  })

  it('selects the page and opens an enlarged preview when its thumbnail is clicked', () => {
    const props = baseProps()
    render(<PageList {...props} />)
    fireEvent.click(screen.getByAltText('page 2'))
    expect(props.onSelect).toHaveBeenCalledWith('b')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('closes the preview modal on Escape', () => {
    render(<PageList {...baseProps()} />)
    fireEvent.click(screen.getByAltText('page 1'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows an undo option instead of calling onDelete immediately', () => {
    vi.useFakeTimers()
    const props = baseProps()
    render(<PageList {...props} />)
    fireEvent.click(screen.getByTestId('delete-a'))
    expect(props.onDelete).not.toHaveBeenCalled()
    expect(screen.getByText('元に戻す')).toBeInTheDocument()
    act(() => {
      vi.runAllTimers()
    })
    expect(props.onDelete).toHaveBeenCalledWith('a')
    vi.useRealTimers()
  })

  it('cancels the deletion when 元に戻す is clicked', () => {
    vi.useFakeTimers()
    const props = baseProps()
    render(<PageList {...props} />)
    fireEvent.click(screen.getByTestId('delete-a'))
    fireEvent.click(screen.getByText('元に戻す'))
    act(() => {
      vi.runAllTimers()
    })
    expect(props.onDelete).not.toHaveBeenCalled()
    expect(screen.getByText('scan-01.png')).toBeInTheDocument()
    vi.useRealTimers()
  })

  it('reorders via drag and drop and calls onReorder with the new id order', () => {
    const props = baseProps()
    render(<PageList {...props} />)
    const dragged = screen.getByTestId('page-item-a')
    const target = screen.getByTestId('page-item-c')
    fireEvent.dragStart(dragged)
    fireEvent.dragOver(target)
    fireEvent.drop(target)
    expect(props.onReorder).toHaveBeenCalledWith(['b', 'c', 'a'])
  })

  it('reorders to the front when dragging a later page onto the first page', () => {
    const props = baseProps()
    render(<PageList {...props} />)
    const dragged = screen.getByTestId('page-item-c')
    const target = screen.getByTestId('page-item-a')
    fireEvent.dragStart(dragged)
    fireEvent.dragOver(target)
    fireEvent.drop(target)
    expect(props.onReorder).toHaveBeenCalledWith(['c', 'a', 'b'])
  })

  it('selects two pages for merge via their 見開き結合 buttons, previews, and confirms', () => {
    const props = baseProps()
    render(<PageList {...props} />)
    const mergeButtons = screen.getAllByText('見開き結合')
    fireEvent.click(mergeButtons[0])
    fireEvent.click(mergeButtons[1])
    expect(screen.getByTestId('merge-preview')).toBeInTheDocument()
    fireEvent.click(screen.getByText('結合を確定'))
    expect(props.onConfirmMerge).toHaveBeenCalledWith('a', 'b')
  })

  it('replaces the oldest merge selection when a third page is picked', () => {
    const props = baseProps()
    render(<PageList {...props} />)
    const mergeButtons = screen.getAllByText('見開き結合')
    fireEvent.click(mergeButtons[0])
    fireEvent.click(mergeButtons[1])
    fireEvent.click(mergeButtons[2])
    fireEvent.click(screen.getByText('結合を確定'))
    expect(props.onConfirmMerge).toHaveBeenCalledWith('b', 'c')
  })

  it('defaults to file-name ascending order, shown in the sort status', () => {
    const props = baseProps()
    render(<PageList {...props} />)
    expect(screen.getByTestId('sort-status')).toHaveTextContent('ファイル名(昇順)')
    // 与えられたページは既にファイル名昇順なので、初期化のための並べ替えは走らない。
    expect(props.onReorder).not.toHaveBeenCalled()
  })

  it('sorts by file name ascending/descending when the buttons are clicked', () => {
    const props = baseProps()
    const view = render(<PageList {...props} />)
    fireEvent.click(screen.getByText('ファイル名降順'))
    expect(props.onReorder).toHaveBeenCalledWith(['c', 'b', 'a'])
    // 並び順の表示は、親が反映した並びから決まる。
    view.rerender(<PageList {...props} pages={[pages[2], pages[1], pages[0]]} />)
    expect(screen.getByTestId('sort-status')).toHaveTextContent('ファイル名(降順)')
    fireEvent.click(screen.getByText('ファイル名昇順'))
    expect(props.onReorder).toHaveBeenCalledWith(['a', 'b', 'c'])
    view.rerender(<PageList {...props} />)
    expect(screen.getByTestId('sort-status')).toHaveTextContent('ファイル名(昇順)')
  })

  it('sorts numeric parts of file names naturally, like Windows Explorer', () => {
    const numberedPages = [
      page('x', 0, 'page10.png'),
      page('y', 1, 'page2.png'),
      page('z', 2, 'page1.png'),
    ]
    const props = { ...baseProps(), pages: numberedPages }
    render(<PageList {...props} />)
    fireEvent.click(screen.getByText('ファイル名昇順'))
    expect(props.onReorder).toHaveBeenCalledWith(['z', 'y', 'x'])
  })

  it('sorts a base name before its numbered suffix variants (ascending), like Windows Explorer', () => {
    const scanPages = [
      page('p2', 1, '20260907083639_002.jpg'),
      page('p0', 0, '20260907083639.jpg'),
      page('p1', 2, '20260907083639_001.jpg'),
    ]
    const props = { ...baseProps(), pages: scanPages }
    render(<PageList {...props} />)
    fireEvent.click(screen.getByText('ファイル名昇順'))
    expect(props.onReorder).toHaveBeenCalledWith(['p0', 'p1', 'p2'])
  })

  it('reverses that same order when sorted descending', () => {
    const scanPages = [
      page('p0', 0, '20260907083639.jpg'),
      page('p1', 1, '20260907083639_001.jpg'),
      page('p2', 2, '20260907083639_002.jpg'),
    ]
    const props = { ...baseProps(), pages: scanPages }
    render(<PageList {...props} />)
    fireEvent.click(screen.getByText('ファイル名降順'))
    expect(props.onReorder).toHaveBeenCalledWith(['p2', 'p1', 'p0'])
  })

  it('marks the sort status as manual after a drag-and-drop reorder', () => {
    const props = baseProps()
    const view = render(<PageList {...props} />)
    fireEvent.dragStart(screen.getByTestId('page-item-a'))
    fireEvent.dragOver(screen.getByTestId('page-item-c'))
    fireEvent.drop(screen.getByTestId('page-item-c'))
    expect(props.onReorder).toHaveBeenCalledWith(['b', 'c', 'a'])
    view.rerender(<PageList {...props} pages={[pages[1], pages[2], pages[0]]} />)
    expect(screen.getByTestId('sort-status')).toHaveTextContent('手動')
  })

  // 手で並べ替えたあと、ほかの工程へ行って戻ってきても(=作り直されても)並び順を崩さない。
  it('keeps a manual order when it is shown again, without sorting by name on its own', () => {
    const props = baseProps()
    const manual = [pages[2], pages[0], pages[1]]
    const first = render(<PageList {...props} pages={manual} />)
    expect(screen.getByTestId('sort-status')).toHaveTextContent('手動')
    first.unmount()
    render(<PageList {...props} pages={manual} />)
    expect(screen.getByTestId('sort-status')).toHaveTextContent('手動')
    expect(props.onReorder).not.toHaveBeenCalled()
  })

  it('shows the rotation badge, marks uncertain angles and rotates the thumbnail', () => {
    const rotated: PageEntry[] = [
      { ...page('a', 0, 'scan-01.png'), adjustment: { brightness: 0, contrast: 0, rotation: 1.25 } },
      {
        ...page('b', 1, 'scan-02.png'),
        adjustment: { brightness: 0, contrast: 0, rotation: -0.4, rotationUncertain: true },
      },
      page('c', 2),
    ]
    render(<PageList {...baseProps()} pages={rotated} />)
    expect(screen.getByTestId('rotation-badge-a')).toHaveTextContent('傾き 1.25°')
    expect(screen.getByTestId('rotation-badge-a')).not.toHaveClass('page-row__rotation-badge--uncertain')
    expect(screen.getByTestId('rotation-badge-b')).toHaveTextContent('傾き要確認')
    expect(screen.getByTestId('rotation-badge-b')).toHaveClass('page-row__rotation-badge--uncertain')
    expect(screen.queryByTestId('rotation-badge-c')).not.toBeInTheDocument()
    expect(screen.getByAltText('page 1').style.transform).toBe('rotate(1.25deg)')
    expect(screen.getByAltText('page 3').style.transform).toBe('')
  })

  // 画質はリサイズ・圧縮の工程で決めるので、それより前の工程では目印を出さない。
  it('hides the quality badge unless asked to show it', () => {
    const { rerender } = render(<PageList {...baseProps()} />)
    expect(screen.queryByTestId('quality-badge-a')).not.toBeInTheDocument()
    expect(screen.queryByText('画質 75')).not.toBeInTheDocument()

    rerender(<PageList {...baseProps()} showQualityBadge />)
    expect(screen.getByTestId('quality-badge-a')).toHaveTextContent('画質 75')
  })

  // 補正の工程では、選んで拡大表示するだけの一覧にする。
  describe('select mode', () => {
    const image = { data: new Uint8ClampedArray(16).fill(100), width: 2, height: 2 }

    it('hides sorting, merging and deleting, and never reorders on its own', () => {
      const props = baseProps()
      // ファイル名昇順でない並び。
      render(<PageList {...props} pages={[pages[1], pages[0]]} mode="select" />)
      expect(screen.queryByTestId('sort-controls')).not.toBeInTheDocument()
      expect(screen.queryByText('見開き結合')).not.toBeInTheDocument()
      expect(screen.queryByTestId('delete-a')).not.toBeInTheDocument()
      expect(screen.getByTestId('page-item-a')).not.toHaveAttribute('draggable', 'true')
      expect(props.onReorder).not.toHaveBeenCalled()
      fireEvent.click(screen.getByText('scan-01.png'))
      expect(props.onSelect).toHaveBeenCalledWith('a')
    })

    it('shows before and after side by side in the enlarged view when compareBefore is given', () => {
      const compareBefore = vi.fn((adjustment: AdjustmentParams) => ({ ...adjustment, brightness: 0 }))
      const tuned: PageEntry[] = [{ ...pages[0], adjustment: { brightness: 30, contrast: 0 } }]
      render(
        <PageList
          {...baseProps()}
          pages={tuned}
          mode="select"
          selectedPageId="a"
          selectedImage={image}
          compareBefore={compareBefore}
        />,
      )
      // サムネイルが拡大表示できることを虫眼鏡とツールチップで示す。
      const thumbButton = screen.getByRole('button', { name: 'scan-01.pngを拡大表示' })
      expect(thumbButton).toHaveAttribute('title', 'クリックで拡大')
      expect(within(thumbButton).getByTestId('zoom-thumb-hint')).toBeInTheDocument()
      fireEvent.click(thumbButton)
      expect(screen.getByTestId('before-after')).toBeInTheDocument()
      expect(screen.getByText('補正前')).toBeInTheDocument()
      expect(screen.getByText('補正後')).toBeInTheDocument()
      expect(screen.getByTestId('thumb-modal-canvas-before')).toBeInTheDocument()
      expect(screen.getByTestId('thumb-modal-canvas')).toBeInTheDocument()
      expect(compareBefore).toHaveBeenCalledWith({ brightness: 30, contrast: 0 })
    })

    it('toggles guide lines over both before and after in the enlarged view', () => {
      const onShowGuidesChange = vi.fn()
      const props = {
        ...baseProps(),
        mode: 'select' as const,
        selectedPageId: 'a',
        selectedImage: image,
        compareBefore: (adjustment: AdjustmentParams) => ({ ...adjustment, rotation: 0 }),
        onShowGuidesChange,
      }
      const { rerender } = render(<PageList {...props} showGuides={false} />)
      fireEvent.click(screen.getByAltText('page 1'))
      const toggle = screen.getByTestId('zoom-guides-toggle')
      expect(toggle).not.toBeChecked()
      expect(screen.queryByTestId('thumb-modal-canvas-before-guides')).not.toBeInTheDocument()
      expect(screen.queryByTestId('thumb-modal-canvas-guides')).not.toBeInTheDocument()

      fireEvent.click(toggle)
      expect(onShowGuidesChange).toHaveBeenCalledWith(true)

      rerender(<PageList {...props} showGuides={true} />)
      expect(screen.getByTestId('zoom-guides-toggle')).toBeChecked()
      expect(screen.getByTestId('thumb-modal-canvas-before-guides')).toBeInTheDocument()
      expect(screen.getByTestId('thumb-modal-canvas-guides')).toBeInTheDocument()
    })

    it('does not offer the guide toggle in the enlarged view without showGuides', () => {
      render(<PageList {...baseProps()} selectedPageId="a" selectedImage={image} />)
      fireEvent.click(screen.getByAltText('page 1'))
      expect(screen.queryByTestId('zoom-guides-toggle')).not.toBeInTheDocument()
    })

    it('shows only the adjusted page in the enlarged view without compareBefore', () => {
      render(<PageList {...baseProps()} selectedPageId="a" selectedImage={image} />)
      fireEvent.click(screen.getByAltText('page 1'))
      expect(screen.queryByTestId('before-after')).not.toBeInTheDocument()
      expect(screen.getByTestId('thumb-modal-canvas')).toBeInTheDocument()
    })
  })
})
