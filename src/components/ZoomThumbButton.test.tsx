import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ZoomThumbButton, ZOOM_HINT_TEXT } from './ZoomThumbButton'

describe('ZoomThumbButton', () => {
  it('is a button named by ariaLabel, with a hover tooltip and a visible zoom hint', () => {
    const onClick = vi.fn()
    render(
      <ZoomThumbButton ariaLabel="3枚目を拡大表示" className="chapters-step__thumb-btn" onClick={onClick}>
        <img src="data:," alt="" />
      </ZoomThumbButton>,
    )
    // 重ねたヒントの文字は読み上げ名に混ざらない(aria-labelが優先)。
    const button = screen.getByRole('button', { name: '3枚目を拡大表示' })
    expect(button).toHaveAttribute('title', ZOOM_HINT_TEXT)
    expect(button).toHaveClass('chapters-step__thumb-btn', 'zoom-thumb')
    expect(screen.getByTestId('zoom-thumb-hint')).toHaveAttribute('aria-hidden', 'true')
    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })
})
