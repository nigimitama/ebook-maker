import type { SkewWorkerRequest, SkewWorkerResponse } from './deskewMessages'

export interface SkewJob {
  id: string
  blob: Blob
  width: number
  height: number
}

export interface SkewEstimate {
  /** 打ち消す傾き(度)。正 = 中身が反時計回りに傾いている。 */
  angle: number
  /** 2つの推定法が食い違った(要確認)。 */
  uncertain: boolean
}

export interface SkewRunResult {
  estimates: Map<string, SkewEstimate>
  /** 推定に失敗したページのID(入力順)。 */
  failed: string[]
}

export interface SkewRunOptions {
  /** 同時に動かすWorker数。既定は論理コア数−1(最大4)。 */
  concurrency?: number
  onProgress?: (done: number, total: number) => void
  /** テストで偽のWorkerを差し込むための注入口。 */
  createWorker?: () => Worker
}

const MAX_SKEW_WORKERS = 4

function spawnSkewWorker(): Worker {
  return new Worker(new URL('../../workers/deskewWorker.ts', import.meta.url), { type: 'module' })
}

export function defaultSkewConcurrency(cores: number | undefined): number {
  return Math.max(1, Math.min(MAX_SKEW_WORKERS, (cores ?? 2) - 1))
}

// 1ページの推定は約0.6秒かかるので、ページを複数のWorkerに振り分けて並列に回す。
// 各Workerは共有の対象リストから次のページを取っていき、終わったら破棄する。
export async function estimateSkewInWorkers(
  jobs: SkewJob[],
  options: SkewRunOptions = {},
): Promise<SkewRunResult> {
  const createWorker = options.createWorker ?? spawnSkewWorker
  const cores = typeof navigator === 'undefined' ? undefined : navigator.hardwareConcurrency
  const lanes = Math.max(1, Math.min(options.concurrency ?? defaultSkewConcurrency(cores), jobs.length))
  const estimates = new Map<string, SkewEstimate>()
  const failedIndexes: number[] = []
  let next = 0
  let done = 0
  let nextRequestId = 0
  options.onProgress?.(0, jobs.length)

  const ask = (worker: Worker, job: SkewJob): Promise<SkewEstimate> =>
    new Promise((resolve, reject) => {
      const id = (nextRequestId += 1)
      const cleanup = () => {
        worker.removeEventListener('message', onMessage)
        worker.removeEventListener('error', onFailure)
        worker.removeEventListener('messageerror', onFailure)
      }
      const onMessage = (event: MessageEvent<SkewWorkerResponse>) => {
        const data = event.data
        if (data.id !== id) return
        cleanup()
        if (data.ok) resolve({ angle: data.angle, uncertain: data.uncertain })
        else reject(new Error(data.error))
      }
      const onFailure = (event: Event) => {
        cleanup()
        reject(new Error(event instanceof ErrorEvent && event.message ? event.message : '傾き推定Workerとの通信に失敗しました'))
      }
      worker.addEventListener('message', onMessage)
      worker.addEventListener('error', onFailure)
      worker.addEventListener('messageerror', onFailure)
      const request: SkewWorkerRequest = { id, blob: job.blob, width: job.width, height: job.height }
      worker.postMessage(request)
    })

  const runLane = async () => {
    let worker: Worker | undefined
    try {
      while (next < jobs.length) {
        const index = next
        next += 1
        const job = jobs[index]
        try {
          worker ??= createWorker()
          estimates.set(job.id, await ask(worker, job))
        } catch (error) {
          failedIndexes.push(index)
          console.error(`傾きの推定に失敗しました: ${job.id}`, error)
          // 壊れている可能性があるので捨て、次のページで作り直す。
          worker?.terminate()
          worker = undefined
        }
        done += 1
        options.onProgress?.(done, jobs.length)
      }
    } finally {
      worker?.terminate()
    }
  }

  await Promise.all(Array.from({ length: lanes }, () => runLane()))
  return { estimates, failed: failedIndexes.sort((a, b) => a - b).map((i) => jobs[i].id) }
}
