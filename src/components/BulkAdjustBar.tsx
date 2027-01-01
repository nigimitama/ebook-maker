import type { ReactNode } from 'react'
import type { AdjustmentSection } from './AdjustmentEditor'

interface BulkAdjustBarProps {
  /** どの工程の一括操作を出すか。tone と rotation だけが全ページの自動補正を持つ。 */
  section: AdjustmentSection
  /** ページが1枚もなければ押せないようにする。 */
  disabled?: boolean
  onAutoAdjustAllPages: () => void
  onEstimateSkewAllPages: () => void
  /** 傾き推定の進み具合(推定中でなければ null)。 */
  skewProgress?: { done: number; total: number } | null
  /** 傾きが「要確認」のページの枚数。 */
  uncertainRotationCount?: number
  /** 次の「要確認」ページを選ぶ。 */
  onSelectNextUncertainPage?: () => void
  /** この工程で取り消せる直前の一括調整の名前(なければ null)。 */
  lastBulkAdjust?: string | null
  onUndoBulkAdjust?: () => void
}

/**
 * 全ページにかかる操作(自動補正と、直前の一括調整の取り消し)。1ページ分の調整
 * (AdjustmentEditor)ではなく工程全体にかかる操作なので、工程の見出しとページ一覧の間に置く。
 */
export function BulkAdjustBar({
  section,
  disabled = false,
  onAutoAdjustAllPages,
  onEstimateSkewAllPages,
  skewProgress = null,
  uncertainRotationCount = 0,
  onSelectNextUncertainPage,
  lastBulkAdjust = null,
  onUndoBulkAdjust,
}: BulkAdjustBarProps) {
  // 一括操作は全ページを上書きするので、その操作の隣で取り消せるようにする。
  const undo = lastBulkAdjust && onUndoBulkAdjust && (
    <div className="bulk-adjust-bar__undo" role="status">
      <span>{lastBulkAdjust}しました</span>
      <button
        type="button"
        className="btn-ghost"
        aria-label={`「${lastBulkAdjust}」を取り消す`}
        onClick={onUndoBulkAdjust}
      >
        元に戻す
      </button>
    </div>
  )

  let actions: ReactNode = null
  if (section === 'tone') {
    actions = (
      <button type="button" data-testid="auto-adjust-all" disabled={disabled} onClick={onAutoAdjustAllPages}>
        全ページを自動補正
      </button>
    )
  } else if (section === 'rotation') {
    actions = (
      <>
        <button
          type="button"
          data-testid="estimate-skew-all"
          disabled={disabled || skewProgress !== null}
          onClick={onEstimateSkewAllPages}
        >
          {skewProgress
            ? `傾きを推定中 ${skewProgress.done}/${skewProgress.total}`
            : '全ページの傾きを自動補正'}
        </button>
        {uncertainRotationCount > 0 && (
          <>
            <span className="bulk-adjust-bar__status" data-testid="uncertain-rotation-count">
              要確認のページが {uncertainRotationCount} 枚
            </span>
            {onSelectNextUncertainPage && (
              <button
                type="button"
                className="btn-ghost"
                data-testid="next-uncertain-page"
                onClick={onSelectNextUncertainPage}
              >
                次の要確認ページへ
              </button>
            )}
          </>
        )}
      </>
    )
  }

  // リサイズ・圧縮の工程は自動補正を持たないので、取り消せるものがあるときだけ出す。
  if (!actions && !undo) return null
  return (
    <div className="bulk-adjust-bar" data-testid="bulk-adjust-bar">
      {actions}
      {undo}
    </div>
  )
}
