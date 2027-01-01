import { describe, it, expect } from 'vitest'
import { compareNatural, isNameAscending, pageSortState, sortIdsByName } from './pageOrder'
import type { PageEntry } from '../types'

function page(id: string, order: number, fileName?: string): PageEntry {
  return {
    id,
    order,
    blobId: `blob-${id}`,
    fileName,
    width: 10,
    height: 10,
    adjustment: { brightness: 0, contrast: 0 },
  }
}

describe('pageOrder', () => {
  it('compares numeric parts as numbers', () => {
    expect(compareNatural('page2.png', 'page10.png')).toBeLessThan(0)
    expect(compareNatural('scan.jpg', 'scan_001.jpg')).toBeLessThan(0)
  })

  it('sorts ids by file name in either direction', () => {
    const pages = [page('x', 0, 'p10.png'), page('y', 1, 'p2.png'), page('z', 2, 'p1.png')]
    expect(sortIdsByName(pages, 'asc')).toEqual(['z', 'y', 'x'])
    expect(sortIdsByName(pages, 'desc')).toEqual(['x', 'y', 'z'])
  })

  it('tells ascending, descending and manual orders apart', () => {
    const a = page('a', 0, 'a.png')
    const b = page('b', 1, 'b.png')
    const c = page('c', 2, 'c.png')
    expect(pageSortState([a, b, c])).toBe('name-asc')
    expect(pageSortState([c, b, a])).toBe('name-desc')
    expect(pageSortState([b, a, c])).toBe('custom')
    expect(isNameAscending([])).toBe(true)
    expect(isNameAscending([b, a])).toBe(false)
  })
})
