import type { MouseEvent, ReactNode } from 'react'

export const ZOOM_HINT_TEXT = 'クリックで拡大'

interface ZoomThumbButtonProps {
  /** 読み上げ用の名前(例: 「3枚目を拡大表示」)。表示上のヒントより優先される。 */
  ariaLabel: string
  onClick: (event: MouseEvent<HTMLButtonElement>) => void
  /** 既存の見た目(枠・サイズ)を決めるクラス。 */
  className: string
  children: ReactNode
}

/**
 * クリックで拡大表示モーダルを開くサムネイル。
 * 右下に虫眼鏡を常に出し(タッチ端末でもわかるように)、ホバー/フォーカス時は
 * 暗幕と「拡大」の文字を重ねて、押すと大きく見られることを示す。
 */
export function ZoomThumbButton({ ariaLabel, onClick, className, children }: ZoomThumbButtonProps) {
  return (
    <button
      type="button"
      className={`${className} zoom-thumb`}
      aria-label={ariaLabel}
      title={ZOOM_HINT_TEXT}
      onClick={onClick}
    >
      {children}
      <span className="zoom-thumb__overlay" aria-hidden="true" data-testid="zoom-thumb-hint">
        <span className="zoom-thumb__label">拡大</span>
        <svg className="zoom-thumb__badge" viewBox="0 0 24 24">
          <circle cx="10.5" cy="10.5" r="6" />
          <path d="M15 15l5 5M10.5 8v5M8 10.5h5" />
        </svg>
      </span>
    </button>
  )
}
