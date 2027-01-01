import type { AdjustmentParams, PageEntry, RawImage } from '../types'
import { AdjustedPreview, BeforeAfterPreview, ZoomModal } from './ZoomModal'

interface PageZoomModalProps {
  page: PageEntry
  selectedPageId: string | null
  // 選択中ページの画素。まだ届いていなければ null(読み込み中を出す)。
  selectedImage: RawImage | null
  onClose: () => void
  /** 補正前後を並べるとき、「補正前」として見せる調整を返す。未指定なら補正後だけ。 */
  compareBefore?: (adjustment: AdjustmentParams) => AdjustmentParams
  /** 補助線を重ねるか。切り替えも渡したときだけ「補助線を表示」を出す。 */
  showGuides?: boolean
  onShowGuidesChange?: (show: boolean) => void
}

/**
 * 1ページの拡大表示。ページ一覧のサムネイルと、補正工程の右側のプレビューの
 * どちらから開いても同じ中身になるよう、ここにまとめる。
 */
export function PageZoomModal({
  page,
  selectedPageId,
  selectedImage,
  onClose,
  compareBefore,
  showGuides,
  onShowGuidesChange,
}: PageZoomModalProps) {
  return (
    <ZoomModal
      label={page.fileName ?? `page ${page.order + 1}`}
      onClose={onClose}
      wide={compareBefore !== undefined}
      extraControls={
        showGuides !== undefined && onShowGuidesChange ? (
          <label className="zoom-pane__guides-toggle">
            <input
              type="checkbox"
              checked={showGuides}
              data-testid="zoom-guides-toggle"
              onChange={(event) => onShowGuidesChange(event.target.checked)}
            />
            補助線を表示
          </label>
        ) : undefined
      }
    >
      {page.id === selectedPageId && selectedImage ? (
        compareBefore ? (
          <BeforeAfterPreview
            image={selectedImage}
            before={compareBefore(page.adjustment)}
            after={page.adjustment}
            showGuides={showGuides}
          />
        ) : (
          <AdjustedPreview image={selectedImage} adjustment={page.adjustment} showGuides={showGuides} />
        )
      ) : (
        <div className="thumb-modal__loading">loading...</div>
      )}
    </ZoomModal>
  )
}
