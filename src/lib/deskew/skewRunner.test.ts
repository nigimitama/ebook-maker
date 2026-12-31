import { describe, expect, it, vi } from 'vitest'
import { defaultSkewConcurrency, estimateSkewInWorkers, type SkewJob } from './skewRunner'
import type { SkewWorkerRequest, SkewWorkerResponse } from './deskewMessages'

// 要求を受けると非同期に応答する偽のWorker。answer で応答内容を決める。
class FakeWorker extends EventTarget {
  terminated = false
  private answer: (req: SkewWorkerRequest) => Omit<SkewWorkerResponse, 'id'> | 'crash'
  constructor(answer: (req: SkewWorkerRequest) => Omit<SkewWorkerResponse, 'id'> | 'crash') {
    super()
    this.answer = answer
  }
  postMessage(req: SkewWorkerRequest) {
    setTimeout(() => {
      const res = this.answer(req)
      if (res === 'crash') {
        this.dispatchEvent(new Event('error'))
        return
      }
      this.dispatchEvent(new MessageEvent('message', { data: { ...res, id: req.id } }))
    }, 0)
  }
  terminate() {
    this.terminated = true
  }
}

function job(id: string, width = 100): SkewJob {
  return { id, blob: new Blob([id]), width, height: 200 }
}

describe('estimateSkewInWorkers', () => {
  it('各ページの推定結果を集め、進捗を知らせる', async () => {
    const workers: FakeWorker[] = []
    const onProgress = vi.fn()
    const result = await estimateSkewInWorkers([job('a', 10), job('b', 20), job('c', 30)], {
      concurrency: 2,
      onProgress,
      createWorker: () => {
        const w = new FakeWorker((req) => ({ ok: true, angle: req.width / 10, uncertain: req.width === 20 }))
        workers.push(w)
        return w as unknown as Worker
      },
    })
    expect(result.estimates.get('a')).toEqual({ angle: 1, uncertain: false })
    expect(result.estimates.get('b')).toEqual({ angle: 2, uncertain: true })
    expect(result.estimates.get('c')).toEqual({ angle: 3, uncertain: false })
    expect(result.failed).toEqual([])
    expect(workers).toHaveLength(2)
    expect(workers.every((w) => w.terminated)).toBe(true)
    expect(onProgress).toHaveBeenLastCalledWith(3, 3)
  })

  it('失敗したページは飛ばして続け、壊れたWorkerは作り直す', async () => {
    let created = 0
    const result = await estimateSkewInWorkers([job('a'), job('b'), job('c')], {
      concurrency: 1,
      createWorker: () => {
        created += 1
        return new FakeWorker((req) => {
          if (req.id === 2) return 'crash' // 2件目(ページb)でWorkerが落ちる
          return { ok: true, angle: 0.5, uncertain: false }
        }) as unknown as Worker
      },
    })
    expect(result.failed).toEqual(['b'])
    expect([...result.estimates.keys()].sort()).toEqual(['a', 'c'])
    expect(created).toBe(2)
  })

  it('Workerが失敗を返したページも失敗として数える', async () => {
    const result = await estimateSkewInWorkers([job('a')], {
      createWorker: () => new FakeWorker(() => ({ ok: false, error: 'decode failed' })) as unknown as Worker,
    })
    expect(result.failed).toEqual(['a'])
  })

  it('ページがなければWorkerを作らない', async () => {
    const createWorker = vi.fn()
    const result = await estimateSkewInWorkers([], { createWorker })
    expect(result.estimates.size).toBe(0)
    expect(createWorker).not.toHaveBeenCalled()
  })
})

describe('defaultSkewConcurrency', () => {
  it('論理コア数−1を1〜4に収める', () => {
    expect(defaultSkewConcurrency(undefined)).toBe(1)
    expect(defaultSkewConcurrency(1)).toBe(1)
    expect(defaultSkewConcurrency(4)).toBe(3)
    expect(defaultSkewConcurrency(16)).toBe(4)
  })
})
