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
}

/**
 * 全ページをまとめて自動補正する操作。1ページ分の調整(AdjustmentEditor)ではなく
 * 工程全体にかかる操作なので、工程の見出しとページ一覧の間に置く。
 */
export function BulkAdjustBar({
  section,
  disabled = false,
  onAutoAdjustAllPages,
  onEstimateSkewAllPages,
  skewProgress = null,
  uncertainRotationCount = 0,
  onSelectNextUncertainPage,
}: BulkAdjustBarProps) {
  if (section === 'tone') {
    return (
      <div className="bulk-adjust-bar" data-testid="bulk-adjust-bar">
        <button type="button" data-testid="auto-adjust-all" disabled={disabled} onClick={onAutoAdjustAllPages}>
          全ページを自動補正
        </button>
      </div>
    )
  }
  if (section === 'rotation') {
    return (
      <div className="bulk-adjust-bar" data-testid="bulk-adjust-bar">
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
      </div>
    )
  }
  return null
}
