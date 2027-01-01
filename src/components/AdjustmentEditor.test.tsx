import { describe, it, expect, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import { AdjustmentEditor } from './AdjustmentEditor'
import type { RawImage } from '../types'

function image(): RawImage {
  return { data: new Uint8ClampedArray(16).fill(100), width: 2, height: 2 }
}

describe('AdjustmentEditor', () => {
  it('renders sliders reflecting the current adjustment values', () => {
    render(
      <AdjustmentEditor
        image={image()}
        adjustment={{ brightness: 15, contrast: -20 }}
        onAdjustmentChange={vi.fn()}
        onApplyResizeToAllPages={vi.fn()}
        onApplyQualityToAllPages={vi.fn()}
        onApplyToneToAllPages={vi.fn()}
        onAutoAdjustAllPages={vi.fn()}
      />,
    )
    expect(screen.getByTestId('brightness-slider')).toHaveValue('15')
    expect(screen.getByTestId('contrast-slider')).toHaveValue('-20')
  })

  it('calls onAdjustmentChange with an updated brightness, keeping contrast unchanged', () => {
    const onAdjustmentChange = vi.fn()
    render(
      <AdjustmentEditor
        image={image()}
        adjustment={{ brightness: 0, contrast: 5 }}
        onAdjustmentChange={onAdjustmentChange}
        onApplyResizeToAllPages={vi.fn()}
        onApplyQualityToAllPages={vi.fn()}
        onApplyToneToAllPages={vi.fn()}
        onAutoAdjustAllPages={vi.fn()}
      />,
    )
    fireEvent.change(screen.getByTestId('brightness-slider'), { target: { value: '30' } })
    expect(onAdjustmentChange).toHaveBeenCalledWith({ brightness: 30, contrast: 5 })
  })

  it('calls onAdjustmentChange with an updated contrast, keeping brightness unchanged', () => {
    const onAdjustmentChange = vi.fn()
    render(
      <AdjustmentEditor
        image={image()}
        adjustment={{ brightness: 10, contrast: 0 }}
        onAdjustmentChange={onAdjustmentChange}
        onApplyResizeToAllPages={vi.fn()}
        onApplyQualityToAllPages={vi.fn()}
        onApplyToneToAllPages={vi.fn()}
        onAutoAdjustAllPages={vi.fn()}
      />,
    )
    fireEvent.change(screen.getByTestId('contrast-slider'), { target: { value: '-40' } })
    expect(onAdjustmentChange).toHaveBeenCalledWith({ brightness: 10, contrast: -40 })
  })

  it('calls onApplyResizeToAllPages when the resize apply-to-all button is clicked', () => {
    const onApplyResizeToAllPages = vi.fn()
    render(
      <AdjustmentEditor
        image={image()}
        adjustment={{ brightness: 0, contrast: 0 }}
        onAdjustmentChange={vi.fn()}
        onApplyResizeToAllPages={onApplyResizeToAllPages}
        onApplyQualityToAllPages={vi.fn()}
        onApplyToneToAllPages={vi.fn()}
        onAutoAdjustAllPages={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByText('リサイズを他のページにも適用'))
    expect(onApplyResizeToAllPages).toHaveBeenCalled()
  })

  it('calls onApplyQualityToAllPages when the quality apply-to-all button is clicked', () => {
    const onApplyQualityToAllPages = vi.fn()
    render(
      <AdjustmentEditor
        image={image()}
        adjustment={{ brightness: 0, contrast: 0 }}
        onAdjustmentChange={vi.fn()}
        onApplyResizeToAllPages={vi.fn()}
        onApplyQualityToAllPages={onApplyQualityToAllPages}
        onApplyToneToAllPages={vi.fn()}
        onAutoAdjustAllPages={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByText('画質を他のページにも適用'))
    expect(onApplyQualityToAllPages).toHaveBeenCalled()
  })

  it('calls onApplyToneToAllPages when the tone apply-to-all button is clicked', () => {
    const onApplyToneToAllPages = vi.fn()
    render(
      <AdjustmentEditor
        image={image()}
        adjustment={{ brightness: 0, contrast: 0 }}
        onAdjustmentChange={vi.fn()}
        onApplyResizeToAllPages={vi.fn()}
        onApplyQualityToAllPages={vi.fn()}
        onApplyToneToAllPages={onApplyToneToAllPages}
        onAutoAdjustAllPages={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByText('他のページにも適用'))
    expect(onApplyToneToAllPages).toHaveBeenCalled()
  })

  it('calls onAutoAdjustAllPages when the all-pages auto-adjust button is clicked', () => {
    const onAutoAdjustAllPages = vi.fn()
    render(
      <AdjustmentEditor
        image={image()}
        adjustment={{ brightness: 0, contrast: 0 }}
        onAdjustmentChange={vi.fn()}
        onApplyResizeToAllPages={vi.fn()}
        onApplyQualityToAllPages={vi.fn()}
        onApplyToneToAllPages={vi.fn()}
        onAutoAdjustAllPages={onAutoAdjustAllPages}
      />,
    )
    fireEvent.click(screen.getByTestId('auto-adjust-all'))
    expect(onAutoAdjustAllPages).toHaveBeenCalled()
  })

  it('defaults to no resize and a JPEG quality of 75 when unset', () => {
    render(
      <AdjustmentEditor
        image={image()}
        adjustment={{ brightness: 0, contrast: 0 }}
        onAdjustmentChange={vi.fn()}
        onApplyResizeToAllPages={vi.fn()}
        onApplyQualityToAllPages={vi.fn()}
        onApplyToneToAllPages={vi.fn()}
        onAutoAdjustAllPages={vi.fn()}
      />,
    )
    expect(screen.getByTestId('resize-mode-none')).toBeChecked()
    expect(screen.getByTestId('resize-width-input')).toBeDisabled()
    expect(screen.getByTestId('resize-height-input')).toBeDisabled()
    expect(screen.getByTestId('quality-slider')).toHaveValue('75')
  })

  it('enables the width input and reports width mode when its radio is selected', () => {
    const onAdjustmentChange = vi.fn()
    render(
      <AdjustmentEditor
        image={image()}
        adjustment={{ brightness: 0, contrast: 0 }}
        onAdjustmentChange={onAdjustmentChange}
        onApplyResizeToAllPages={vi.fn()}
        onApplyQualityToAllPages={vi.fn()}
        onApplyToneToAllPages={vi.fn()}
        onAutoAdjustAllPages={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByTestId('resize-mode-width'))
    expect(onAdjustmentChange).toHaveBeenCalledWith(
      expect.objectContaining({ resizeMode: 'width', resizeWidth: 1080, resizeHeight: 1920 }),
    )
  })

  it('updates resizeHeight when the height mode is active and its input changes', () => {
    const onAdjustmentChange = vi.fn()
    render(
      <AdjustmentEditor
        image={image()}
        adjustment={{ brightness: 0, contrast: 0, resizeMode: 'height', resizeHeight: 1920 }}
        onAdjustmentChange={onAdjustmentChange}
        onApplyResizeToAllPages={vi.fn()}
        onApplyQualityToAllPages={vi.fn()}
        onApplyToneToAllPages={vi.fn()}
        onAutoAdjustAllPages={vi.fn()}
      />,
    )
    expect(screen.getByTestId('resize-mode-height')).toBeChecked()
    fireEvent.change(screen.getByTestId('resize-height-input'), { target: { value: '2000' } })
    expect(onAdjustmentChange).toHaveBeenCalledWith(
      expect.objectContaining({ resizeMode: 'height', resizeHeight: 2000 }),
    )
  })

  it('calls onAdjustmentChange with an updated quality', () => {
    const onAdjustmentChange = vi.fn()
    render(
      <AdjustmentEditor
        image={image()}
        adjustment={{ brightness: 0, contrast: 0 }}
        onAdjustmentChange={onAdjustmentChange}
        onApplyResizeToAllPages={vi.fn()}
        onApplyQualityToAllPages={vi.fn()}
        onApplyToneToAllPages={vi.fn()}
        onAutoAdjustAllPages={vi.fn()}
      />,
    )
    fireEvent.change(screen.getByTestId('quality-slider'), { target: { value: '40' } })
    expect(onAdjustmentChange).toHaveBeenCalledWith(
      expect.objectContaining({ brightness: 0, contrast: 0, quality: 40 }),
    )
  })

  // 一括操作は全ページを上書きするので、直後にその場で取り消せるようにする。
  it('offers to undo the last bulk adjustment by name', () => {
    const onUndoBulkAdjust = vi.fn()
    const props = {
      image: image(),
      adjustment: { brightness: 0, contrast: 0 },
      onAdjustmentChange: vi.fn(),
      onApplyResizeToAllPages: vi.fn(),
      onApplyQualityToAllPages: vi.fn(),
      onApplyToneToAllPages: vi.fn(),
      onAutoAdjustAllPages: vi.fn(),
      onUndoBulkAdjust,
    }
    const { rerender } = render(<AdjustmentEditor {...props} lastBulkAdjust={null} />)
    expect(screen.queryByRole('button', { name: /を取り消す/ })).not.toBeInTheDocument()

    rerender(<AdjustmentEditor {...props} lastBulkAdjust="全ページを自動補正" />)
    expect(screen.getByRole('status')).toHaveTextContent('全ページを自動補正しました')
    fireEvent.click(screen.getByRole('button', { name: '「全ページを自動補正」を取り消す' }))
    expect(onUndoBulkAdjust).toHaveBeenCalled()
  })

  describe('傾き補正', () => {
    function renderEditor(props: Partial<ComponentProps<typeof AdjustmentEditor>> = {}) {
      const onAdjustmentChange = vi.fn()
      render(
        <AdjustmentEditor
          image={image()}
          adjustment={{ brightness: 0, contrast: 0 }}
          onAdjustmentChange={onAdjustmentChange}
          onApplyResizeToAllPages={vi.fn()}
          onApplyQualityToAllPages={vi.fn()}
          onApplyToneToAllPages={vi.fn()}
          onAutoAdjustAllPages={vi.fn()}
          {...props}
        />,
      )
      return { onAdjustmentChange }
    }

    it('sets the rotation from the number input and clears the uncertain flag', () => {
      const { onAdjustmentChange } = renderEditor({
        adjustment: { brightness: 3, contrast: 0, rotation: 1.2, rotationUncertain: true },
      })
      expect(screen.getByTestId('rotation-input')).toHaveValue(1.2)
      fireEvent.change(screen.getByTestId('rotation-input'), { target: { value: '-0.75' } })
      expect(onAdjustmentChange).toHaveBeenCalledWith({
        brightness: 3,
        contrast: 0,
        rotation: -0.75,
        rotationUncertain: false,
      })
    })

    it('shows a warning for an uncertain angle that can be accepted as is', () => {
      const { onAdjustmentChange } = renderEditor({
        adjustment: { brightness: 0, contrast: 0, rotation: 0.4, rotationUncertain: true },
      })
      expect(screen.getByTestId('rotation-uncertain')).toBeInTheDocument()
      fireEvent.click(screen.getByTestId('rotation-confirm'))
      expect(onAdjustmentChange).toHaveBeenCalledWith({
        brightness: 0,
        contrast: 0,
        rotation: 0.4,
        rotationUncertain: false,
      })
    })

    it('resets the rotation to 0', () => {
      const { onAdjustmentChange } = renderEditor({
        adjustment: { brightness: 0, contrast: 0, rotation: 2 },
      })
      fireEvent.click(screen.getByTestId('rotation-reset'))
      expect(onAdjustmentChange).toHaveBeenCalledWith(
        expect.objectContaining({ rotation: 0, rotationUncertain: false }),
      )
    })

    it('toggles the guide lines over the preview', () => {
      renderEditor()
      expect(screen.queryByTestId('rotation-guides')).not.toBeInTheDocument()
      fireEvent.click(screen.getByTestId('rotation-guides-toggle'))
      expect(screen.getByTestId('rotation-guides')).toBeInTheDocument()
    })

    it('follows the guide state given by the parent and reports toggles', () => {
      const onShowGuidesChange = vi.fn()
      renderEditor({ showGuides: true, onShowGuidesChange })
      expect(screen.getByTestId('rotation-guides')).toBeInTheDocument()
      expect(screen.getByTestId('rotation-guides-toggle')).toBeChecked()
      fireEvent.click(screen.getByTestId('rotation-guides-toggle'))
      expect(onShowGuidesChange).toHaveBeenCalledWith(false)
    })

    it('runs the bulk estimate and shows its progress', () => {
      const onEstimateSkewAllPages = vi.fn()
      renderEditor({ onEstimateSkewAllPages })
      fireEvent.click(screen.getByTestId('estimate-skew-all'))
      expect(onEstimateSkewAllPages).toHaveBeenCalled()
    })

    it('disables the bulk estimate while it runs', () => {
      renderEditor({ onEstimateSkewAllPages: vi.fn(), skewProgress: { done: 3, total: 10 } })
      expect(screen.getByTestId('estimate-skew-all')).toBeDisabled()
      expect(screen.getByTestId('estimate-skew-all')).toHaveTextContent('3/10')
    })

    it('counts uncertain pages and moves to the next one', () => {
      const onSelectNextUncertainPage = vi.fn()
      renderEditor({
        onEstimateSkewAllPages: vi.fn(),
        uncertainRotationCount: 4,
        onSelectNextUncertainPage,
      })
      expect(screen.getByTestId('uncertain-rotation-count')).toHaveTextContent('4 枚')
      fireEvent.click(screen.getByTestId('next-uncertain-page'))
      expect(onSelectNextUncertainPage).toHaveBeenCalled()
    })
  })

  // 工程ごとに、その工程の調整項目だけを出す。
  describe('section', () => {
    function renderSection(section: 'tone' | 'rotation' | 'output') {
      render(
        <AdjustmentEditor
          image={image()}
          section={section}
          adjustment={{ brightness: 0, contrast: 0, rotation: 1 }}
          onAdjustmentChange={vi.fn()}
          onApplyResizeToAllPages={vi.fn()}
          onApplyQualityToAllPages={vi.fn()}
          onApplyToneToAllPages={vi.fn()}
          onAutoAdjustAllPages={vi.fn()}
          onEstimateSkewAllPages={vi.fn()}
        />,
      )
    }

    it('shows only brightness and contrast for tone', () => {
      renderSection('tone')
      expect(screen.getByTestId('brightness-slider')).toBeInTheDocument()
      expect(screen.getByTestId('auto-adjust-all')).toBeInTheDocument()
      expect(screen.queryByTestId('rotation-slider')).not.toBeInTheDocument()
      expect(screen.queryByTestId('quality-slider')).not.toBeInTheDocument()
      expect(screen.queryByTestId('resize-mode-none')).not.toBeInTheDocument()
    })

    it('shows only the rotation controls for rotation', () => {
      renderSection('rotation')
      expect(screen.getByTestId('rotation-slider')).toBeInTheDocument()
      expect(screen.getByTestId('estimate-skew-all')).toBeInTheDocument()
      expect(screen.queryByTestId('brightness-slider')).not.toBeInTheDocument()
      expect(screen.queryByTestId('quality-slider')).not.toBeInTheDocument()
    })

    it('shows quality and resize for output', () => {
      renderSection('output')
      expect(screen.getByTestId('quality-slider')).toBeInTheDocument()
      expect(screen.getByTestId('resize-mode-none')).toBeInTheDocument()
      expect(screen.queryByTestId('brightness-slider')).not.toBeInTheDocument()
      expect(screen.queryByTestId('rotation-slider')).not.toBeInTheDocument()
      expect(screen.queryByTestId('rotation-guides-toggle')).not.toBeInTheDocument()
    })
  })
})
