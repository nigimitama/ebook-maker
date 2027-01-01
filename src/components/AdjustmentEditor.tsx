import { useEffect, useRef, useState } from 'react'
import { applyAdjustment } from '../lib/applyAdjustment'
import { DEFAULT_JPEG_QUALITY, DEFAULT_RESIZE_HEIGHT, DEFAULT_RESIZE_WIDTH } from '../types'
import type { AdjustmentParams, RawImage, ResizeMode } from '../types'
import { GuideOverlay } from './GuideOverlay'

/**
 * どの調整項目を出すか。工程ごとに分けて見せる。
 * - tone: 明るさ・コントラスト
 * - rotation: 傾き補正
 * - output: 画質(JPEG品質)・リサイズ
 * 未指定なら全部を出す。
 */
export type AdjustmentSection = 'tone' | 'rotation' | 'output'

interface AdjustmentEditorProps {
  image: RawImage
  /** 出す調整項目。未指定なら全部。 */
  section?: AdjustmentSection
  adjustment: AdjustmentParams
  onAdjustmentChange: (params: AdjustmentParams) => void
  onApplyResizeToAllPages: () => void
  onApplyQualityToAllPages: () => void
  onApplyToneToAllPages: () => void
  onAutoAdjustAllPages: () => void
  /** 取り消せる直前の一括調整の名前(なければ null)。 */
  lastBulkAdjust?: string | null
  onUndoBulkAdjust?: () => void
  /** 全ページの傾きを推定して補正角度を入れる。未指定ならボタンを出さない。 */
  onEstimateSkewAllPages?: () => void
  /** 傾き推定の進み具合(推定中でなければ null)。 */
  skewProgress?: { done: number; total: number } | null
  /** 傾きが「要確認」のページの枚数。 */
  uncertainRotationCount?: number
  /** 次の「要確認」ページを選ぶ。 */
  onSelectNextUncertainPage?: () => void
  /**
   * 傾き補正の補助線を出すか。拡大表示の切り替えと状態をそろえるため親が持てる。
   * 未指定なら部品の中で持つ。
   */
  showGuides?: boolean
  onShowGuidesChange?: (show: boolean) => void
}

/** スライダーで動かせる範囲(度)。スキャンの傾きは小さいので狭くして細かく動かせるようにする。 */
const ROTATION_SLIDER_LIMIT = 5
/** 数値入力で受け付ける範囲(度)。 */
const ROTATION_INPUT_LIMIT = 45

function clampRotation(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(ROTATION_INPUT_LIMIT, Math.max(-ROTATION_INPUT_LIMIT, value))
}

export function AdjustmentEditor({
  image,
  section,
  adjustment,
  onAdjustmentChange,
  onApplyResizeToAllPages,
  onApplyQualityToAllPages,
  onApplyToneToAllPages,
  onAutoAdjustAllPages,
  lastBulkAdjust = null,
  onUndoBulkAdjust,
  onEstimateSkewAllPages,
  skewProgress = null,
  uncertainRotationCount = 0,
  onSelectNextUncertainPage,
  showGuides: showGuidesProp,
  onShowGuidesChange,
}: AdjustmentEditorProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [localShowGuides, setLocalShowGuides] = useState(false)
  const showGuides = showGuidesProp ?? localShowGuides
  function setShowGuides(show: boolean) {
    setLocalShowGuides(show)
    onShowGuidesChange?.(show)
  }
  const rotation = adjustment.rotation ?? 0
  const resizeMode = adjustment.resizeMode ?? 'none'
  const resizeWidth = adjustment.resizeWidth ?? DEFAULT_RESIZE_WIDTH
  const resizeHeight = adjustment.resizeHeight ?? DEFAULT_RESIZE_HEIGHT
  const quality = adjustment.quality ?? DEFAULT_JPEG_QUALITY
  const showTone = section === undefined || section === 'tone'
  const showRotation = section === undefined || section === 'rotation'
  const showOutput = section === undefined || section === 'output'

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const preview = applyAdjustment(image, adjustment)
    canvas.width = preview.width
    canvas.height = preview.height
    const imageData = new ImageData(new Uint8ClampedArray(preview.data), preview.width, preview.height)
    ctx.putImageData(imageData, 0, 0)
  }, [image, adjustment])

  function setRotation(value: number) {
    // 手で角度を決めたら、自動推定の「要確認」は解消したものとして扱う
    onAdjustmentChange({
      ...adjustment,
      rotation: Math.round(clampRotation(value) * 100) / 100,
      rotationUncertain: false,
    })
  }

  function setResizeMode(mode: ResizeMode) {
    onAdjustmentChange({ ...adjustment, resizeMode: mode, resizeWidth, resizeHeight })
  }

  return (
    <div className="panel">
      <div className="adjustment-editor__canvas-wrap">
        <canvas
          ref={canvasRef}
          data-testid="adjustment-canvas"
          className="adjustment-editor__canvas"
        />
        {showRotation && showGuides && (
          <GuideOverlay />
        )}
      </div>
      {lastBulkAdjust && onUndoBulkAdjust && (
        <div className="adjustment-editor__undo" role="status">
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
      )}
      <div className="adjustment-editor__controls">
        {showTone && (
          <fieldset className="adjustment-editor__tone">
            <legend>明るさ・コントラスト</legend>
            <label>
              明るさ
              <input
                type="range"
                min={-100}
                max={100}
                value={adjustment.brightness}
                data-testid="brightness-slider"
                onChange={(event) =>
                  onAdjustmentChange({ ...adjustment, brightness: Number(event.target.value) })
                }
              />
              <span data-testid="brightness-value">{adjustment.brightness}</span>
            </label>
            <label>
              コントラスト
              <input
                type="range"
                min={-100}
                max={100}
                value={adjustment.contrast}
                data-testid="contrast-slider"
                onChange={(event) =>
                  onAdjustmentChange({ ...adjustment, contrast: Number(event.target.value) })
                }
              />
              <span data-testid="contrast-value">{adjustment.contrast}</span>
            </label>
            <div className="adjustment-editor__auto">
              <button type="button" onClick={onApplyToneToAllPages}>
                他のページにも適用
              </button>
              <button type="button" data-testid="auto-adjust-all" onClick={onAutoAdjustAllPages}>
                全ページを自動補正
              </button>
            </div>
          </fieldset>
        )}
        {showRotation && (
          <fieldset className="adjustment-editor__rotation">
            <legend>傾き補正</legend>
            {adjustment.rotationUncertain && (
              <div className="adjustment-editor__rotation-warning" role="status" data-testid="rotation-uncertain">
                <span>自動推定の結果が割れました。プレビューで角度を確かめてください。</span>
                <button
                  type="button"
                  className="btn-ghost"
                  data-testid="rotation-confirm"
                  onClick={() => onAdjustmentChange({ ...adjustment, rotationUncertain: false })}
                >
                  この角度でよい
                </button>
              </div>
            )}
            <label className="adjustment-editor__slider">
              角度(度)
              <input
                type="range"
                min={-ROTATION_SLIDER_LIMIT}
                max={ROTATION_SLIDER_LIMIT}
                step={0.05}
                value={Math.min(ROTATION_SLIDER_LIMIT, Math.max(-ROTATION_SLIDER_LIMIT, rotation))}
                aria-label="傾き補正の角度"
                data-testid="rotation-slider"
                onChange={(event) => setRotation(Number(event.target.value))}
              />
              <input
                type="number"
                min={-ROTATION_INPUT_LIMIT}
                max={ROTATION_INPUT_LIMIT}
                step={0.05}
                value={rotation}
                aria-label="傾き補正の角度(数値)"
                data-testid="rotation-input"
                onChange={(event) => setRotation(Number(event.target.value))}
              />
            </label>
            <div className="adjustment-editor__rotation-row">
              <span className="adjustment-editor__rotation-hint">+ で時計回りに回します</span>
              <button
                type="button"
                className="btn-ghost"
                data-testid="rotation-reset"
                disabled={rotation === 0}
                onClick={() => setRotation(0)}
              >
                0°に戻す
              </button>
              <label>
                <input
                  type="checkbox"
                  checked={showGuides}
                  data-testid="rotation-guides-toggle"
                  onChange={(event) => setShowGuides(event.target.checked)}
                />
                補助線を表示
              </label>
            </div>
            {onEstimateSkewAllPages && (
              <div className="adjustment-editor__rotation-row">
                <button
                  type="button"
                  data-testid="estimate-skew-all"
                  disabled={skewProgress !== null}
                  onClick={onEstimateSkewAllPages}
                >
                  {skewProgress
                    ? `傾きを推定中 ${skewProgress.done}/${skewProgress.total}`
                    : '全ページの傾きを自動補正'}
                </button>
                {uncertainRotationCount > 0 && (
                  <>
                    <span data-testid="uncertain-rotation-count">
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
            )}
          </fieldset>
        )}
        {showOutput && (
          <>
            <fieldset className="adjustment-editor__quality">
              <legend>画質(JPEG品質)</legend>
              <label>
                <input
                  type="range"
                  min={1}
                  max={100}
                  value={quality}
                  data-testid="quality-slider"
                  onChange={(event) =>
                    onAdjustmentChange({ ...adjustment, quality: Number(event.target.value) })
                  }
                />
                <span data-testid="quality-value">{quality}</span>
              </label>
              <button type="button" onClick={onApplyQualityToAllPages}>
                画質を他のページにも適用
              </button>
            </fieldset>

            <fieldset className="adjustment-editor__resize">
              <legend>リサイズ</legend>
              <label>
                <input
                  type="radio"
                  name="resize-mode"
                  checked={resizeMode === 'none'}
                  data-testid="resize-mode-none"
                  onChange={() => setResizeMode('none')}
                />
                リサイズしない
              </label>
              <label>
                <input
                  type="radio"
                  name="resize-mode"
                  checked={resizeMode === 'width'}
                  data-testid="resize-mode-width"
                  onChange={() => setResizeMode('width')}
                />
                横幅を揃える
                <input
                  type="number"
                  min={1}
                  value={resizeWidth}
                  disabled={resizeMode !== 'width'}
                  data-testid="resize-width-input"
                  onChange={(event) =>
                    onAdjustmentChange({ ...adjustment, resizeWidth: Number(event.target.value) })
                  }
                />
                px
              </label>
              <label>
                <input
                  type="radio"
                  name="resize-mode"
                  checked={resizeMode === 'height'}
                  data-testid="resize-mode-height"
                  onChange={() => setResizeMode('height')}
                />
                縦幅を揃える
                <input
                  type="number"
                  min={1}
                  value={resizeHeight}
                  disabled={resizeMode !== 'height'}
                  data-testid="resize-height-input"
                  onChange={(event) =>
                    onAdjustmentChange({ ...adjustment, resizeHeight: Number(event.target.value) })
                  }
                />
                px
              </label>
              <button type="button" onClick={onApplyResizeToAllPages}>
                リサイズを他のページにも適用
              </button>
            </fieldset>
          </>
        )}
      </div>
    </div>
  )
}
