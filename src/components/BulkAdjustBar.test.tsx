import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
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
})
