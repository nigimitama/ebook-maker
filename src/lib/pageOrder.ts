import type { PageEntry } from '../types'

/** 一覧に出すページ名。ファイル名を持たない古いページはページ番号で呼ぶ。 */
export function pageDisplayName(page: PageEntry): string {
  return page.fileName ?? `ページ ${page.order + 1}`
}

// localeCompare の numeric オプションは "." を "_" より後ろとして扱う(ICUの
// デフォルト照合順序による、コードポイント順46<95とは逆の結果)ため、
// "scan.jpg" が "scan_001.jpg" より後ろに来てしまう。Windowsエクスプローラーの
// 自然順ソートに合わせるため、数字の並びだけを数値として比較する独自実装を使う。
export function compareNatural(a: string, b: string): number {
  const chunksA = a.match(/\d+|\D+/g) ?? []
  const chunksB = b.match(/\d+|\D+/g) ?? []
  const len = Math.min(chunksA.length, chunksB.length)
  for (let i = 0; i < len; i++) {
    const chunkA = chunksA[i]
    const chunkB = chunksB[i]
    if (/^\d+$/.test(chunkA) && /^\d+$/.test(chunkB)) {
      const diff = Number(chunkA) - Number(chunkB)
      if (diff !== 0) return diff
    } else if (chunkA !== chunkB) {
      return chunkA < chunkB ? -1 : 1
    }
  }
  return chunksA.length - chunksB.length
}

/** ページをファイル名の自然順に並べたIDの並び。 */
export function sortIdsByName(pages: PageEntry[], direction: 'asc' | 'desc'): string[] {
  const sorted = [...pages].sort((a, b) => compareNatural(pageDisplayName(a), pageDisplayName(b)))
  if (direction === 'desc') sorted.reverse()
  return sorted.map((p) => p.id)
}

export function sameOrder(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index])
}

/** いまの並びがファイル名の昇順になっているか(0〜1ページなら昇順とみなす)。 */
export function isNameAscending(pages: PageEntry[]): boolean {
  return sameOrder(
    sortIdsByName(pages, 'asc'),
    pages.map((p) => p.id),
  )
}

export type PageSortState = 'name-asc' | 'name-desc' | 'custom'

/** いまの並びがファイル名の昇順・降順・それ以外(手動)のどれか。 */
export function pageSortState(pages: PageEntry[]): PageSortState {
  const ids = pages.map((p) => p.id)
  if (sameOrder(sortIdsByName(pages, 'asc'), ids)) return 'name-asc'
  if (sameOrder(sortIdsByName(pages, 'desc'), ids)) return 'name-desc'
  return 'custom'
}
