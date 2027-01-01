/**
 * 傾きを確かめやすいよう、画像の上に等間隔の補助線(罫線)を重ねる。
 * 親要素を position: relative にして、画像と同じ大きさの枠の中に置く。
 * 傾き補正のプレビューと、拡大表示(補正前後の見比べ)の両方で使う。
 */
export function GuideOverlay({ testId = 'rotation-guides' }: { testId?: string }) {
  return <div className="guide-overlay" data-testid={testId} aria-hidden="true" />
}
