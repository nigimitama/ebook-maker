// 傾き推定Workerとメインスレッドの間で交わすメッセージ。
// ocrMessages.ts と同じく、DOM lib と WebWorker lib のどちらの前提も持ち込まないよう別ファイルにしている。

export interface SkewWorkerRequest {
  // 要求の識別子。Workerは応答にそのまま載せ返す。
  id: number
  blob: Blob
  // 原本の寸法。デコード時に縮小するために使う(原本をフル解像度で展開しない)。
  width: number
  height: number
}

export type SkewWorkerResponse =
  | { id: number; ok: true; angle: number; uncertain: boolean }
  | { id: number; ok: false; error: string }
