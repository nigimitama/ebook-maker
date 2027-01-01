import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { BulkAdjustBar } from './BulkAdjustBar'

function renderBar(props: Partial<ComponentProps<typeof BulkAdjustBar>> = {}) {
  render(
    <BulkAdjustBar
      section="tone"
      onAutoAdjustAllPages={vi.fn()}
      onEstimateSkewAllPages={vi.fn()}
      {...props}
    />,
  )
}

describe('BulkAdjustBar', () => {
  describe('明るさ・コントラスト補正', () => {
    it('auto-adjusts all pages', () => {
      const onAutoAdjustAllPages = vi.fn()
      renderBar({ onAutoAdjustAllPages })
      fireEvent.click(screen.getByTestId('auto-adjust-all'))
      expect(onAutoAdjustAllPages).toHaveBeenCalled()
      expect(screen.queryByTestId('estimate-skew-all')).not.toBeInTheDocument()
    })

    it('is disabled when there are no pages', () => {
      renderBar({ disabled: true })
      expect(screen.getByTestId('auto-adjust-all')).toBeDisabled()
    })
  })

  describe('傾き補正', () => {
    it('runs the bulk estimate', () => {
      const onEstimateSkewAllPages = vi.fn()
      renderBar({ section: 'rotation', onEstimateSkewAllPages })
      fireEvent.click(screen.getByTestId('estimate-skew-all'))
      expect(onEstimateSkewAllPages).toHaveBeenCalled()
      expect(screen.queryByTestId('auto-adjust-all')).not.toBeInTheDocument()
    })

    it('disables the bulk estimate while it runs and shows its progress', () => {
      renderBar({ section: 'rotation', skewProgress: { done: 3, total: 10 } })
      expect(screen.getByTestId('estimate-skew-all')).toBeDisabled()
      expect(screen.getByTestId('estimate-skew-all')).toHaveTextContent('3/10')
    })

    it('counts uncertain pages and moves to the next one', () => {
      const onSelectNextUncertainPage = vi.fn()
      renderBar({ section: 'rotation', uncertainRotationCount: 4, onSelectNextUncertainPage })
      expect(screen.getByTestId('uncertain-rotation-count')).toHaveTextContent('4 枚')
      fireEvent.click(screen.getByTestId('next-uncertain-page'))
      expect(onSelectNextUncertainPage).toHaveBeenCalled()
    })
  })

  it('shows nothing on the リサイズ・圧縮 step', () => {
    renderBar({ section: 'output' })
    expect(screen.queryByTestId('bulk-adjust-bar')).not.toBeInTheDocument()
  })

  // 一括操作は全ページを上書きするので、その操作の隣で取り消せるようにする。
  describe('直前の一括調整の取り消し', () => {
    it('offers to undo the last bulk adjustment by name next to the bulk action', () => {
      const onUndoBulkAdjust = vi.fn()
      renderBar({ lastBulkAdjust: '全ページを自動補正', onUndoBulkAdjust })
      const bar = screen.getByTestId('bulk-adjust-bar')
      expect(within(bar).getByRole('status')).toHaveTextContent('全ページを自動補正しました')
      fireEvent.click(within(bar).getByRole('button', { name: '「全ページを自動補正」を取り消す' }))
      expect(onUndoBulkAdjust).toHaveBeenCalled()
    })

    it('shows no undo when there is nothing to undo', () => {
      renderBar({ section: 'rotation', lastBulkAdjust: null, onUndoBulkAdjust: vi.fn() })
      expect(screen.queryByRole('button', { name: /を取り消す/ })).not.toBeInTheDocument()
    })

    it('shows the undo on the リサイズ・圧縮 step too', () => {
      renderBar({ section: 'output', lastBulkAdjust: '画質を他のページに適用', onUndoBulkAdjust: vi.fn() })
      expect(
        within(screen.getByTestId('bulk-adjust-bar')).getByRole('button', {
          name: '「画質を他のページに適用」を取り消す',
        }),
      ).toBeInTheDocument()
    })
  })
})
