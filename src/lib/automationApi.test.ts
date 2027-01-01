import { describe, it, expect, afterEach, vi } from 'vitest'
import { installAutomationApi, type AutomationApi } from './automationApi'

function fakeApi(overrides: Partial<Omit<AutomationApi, 'describe'>> = {}): Omit<AutomationApi, 'describe'> {
  return {
    getState: vi.fn(() => ({
      step: 0,
      maxStep: 0,
      pages: [],
      selectedPageId: null,
      metadata: { title: '', author: '' },
      error: null,
      importProgress: null,
      canUndoClearAll: false,
      lastBulkAdjust: null,
      skewProgress: null,
      ocr: { running: false, progress: null, concurrency: 2, maxConcurrency: 7 },
      chapters: [],
    })),
    goToStep: vi.fn(),
    getChapters: () => [],
    setChapters: async () => {},
    detectTocPages: () => ({ pageIds: [], unscannedPageIds: [] }),
    parseToc: () => [],
    runOcr: vi.fn(),
    runOcrAll: vi.fn(),
    getOcr: vi.fn(),
    getOcrConcurrency: vi.fn(() => ({ value: 2, max: 7 })),
    setOcrConcurrency: vi.fn((n: number) => n),
    setOcrLineText: vi.fn(),
    importFiles: vi.fn(),
    selectPage: vi.fn(),
    updateAdjustment: vi.fn(),
    applyResizeToAllPages: vi.fn(),
    applyQualityToAllPages: vi.fn(),
    applyToneToAllPages: vi.fn(),
    autoAdjustAllPages: vi.fn(),
    estimateSkewAllPages: vi.fn(),
    undoBulkAdjust: vi.fn(),
    reorderPages: vi.fn(),
    deletePage: vi.fn(),
    clearAllPages: vi.fn(),
    undoClearAll: vi.fn(),
    confirmMerge: vi.fn(),
    setMetadata: vi.fn(),
    exportBook: vi.fn(),
    clearError: vi.fn(),
    ...overrides,
  }
}

afterEach(() => {
  delete window.EbookMaker
})

describe('installAutomationApi', () => {
  it('exposes OCR concurrency getters/setters and documents them', () => {
    const api = fakeApi({ setOcrConcurrency: vi.fn(() => 3) })
    installAutomationApi(api)
    expect(window.EbookMaker?.getOcrConcurrency()).toEqual({ value: 2, max: 7 })
    expect(window.EbookMaker?.setOcrConcurrency(9)).toBe(3)
    expect(api.setOcrConcurrency).toHaveBeenCalledWith(9)
    const methods = window.EbookMaker?.describe().methods
    expect(methods?.getOcrConcurrency).toMatch(/同時処理数/)
    expect(methods?.setOcrConcurrency).toMatch(/同時処理数/)
  })

  it('exposes undoBulkAdjust and documents it', () => {
    const api = fakeApi()
    installAutomationApi(api)
    void window.EbookMaker?.undoBulkAdjust()
    expect(api.undoBulkAdjust).toHaveBeenCalled()
    expect(window.EbookMaker?.describe().methods.undoBulkAdjust).toMatch(/取り消す/)
  })

  it('exposes the given operations on window.EbookMaker', () => {
    const api = fakeApi()

    installAutomationApi(api)

    expect(window.EbookMaker?.getState()).toEqual(api.getState())
    window.EbookMaker?.selectPage('p1')
    expect(api.selectPage).toHaveBeenCalledWith('p1')
  })

  it('describes every operation it exposes, keeping documentation in sync with the API', () => {
    installAutomationApi(fakeApi())

    const description = window.EbookMaker?.describe()
    const documentedMethods = Object.keys(description?.methods ?? {}).sort()
    const exposedMethods = Object.keys(fakeApi()).sort()

    expect(documentedMethods).toEqual(exposedMethods)
  })

  // 外部エージェントは describe() だけを見て操作するので、工程番号がずれたままだと
  // 書き出し工程に行けない。補正の3工程とOCR工程を含む0〜8を説明に載せる。
  it('documents every step in goToStep and the OCR operations', () => {
    installAutomationApi(fakeApi())

    const methods = window.EbookMaker!.describe().methods
    expect(methods.goToStep).toContain('1:並べ替え')
    expect(methods.goToStep).toContain('2:明るさ・コントラスト補正')
    expect(methods.goToStep).toContain('3:傾き補正')
    expect(methods.goToStep).toContain('4:リサイズ・圧縮')
    expect(methods.goToStep).toContain('5:OCR確認・修正')
    expect(methods.goToStep).toContain('6:タイトルの設定')
    expect(methods.goToStep).toContain('7:目次の作成')
    expect(methods.goToStep).toContain('8:詳細＆書き出し')
    for (const name of ['runOcr', 'runOcrAll', 'getOcr', 'setOcrLineText'] as const) {
      expect(methods[name]).toBeTruthy()
    }
  })

  it('describes the chapter methods', () => {
    installAutomationApi(fakeApi())
    const methods = window.EbookMaker!.describe().methods
    for (const name of ['getChapters', 'setChapters', 'detectTocPages', 'parseToc']) {
      expect(methods).toHaveProperty(name)
    }
  })
})
