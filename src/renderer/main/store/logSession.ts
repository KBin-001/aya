import { action, makeObservable, observable, runInAction } from 'mobx'

export type LogSource = 'logcat' | 'kernel' | 'mtklog'

export interface LogEntryLike {
  id?: string
  date?: Date | number | string
  priority?: number
  tag?: string
  message?: string
  pid?: number
  tid?: number
  package?: string
  [key: string]: unknown
}

const MAX_ENTRIES = 20000

export type ExportPhase = 'idle' | 'running' | 'success' | 'failed' | 'cancelled'

/** Progress of the real log export (runs in the Shell export panel). */
export interface IExportState {
  phase: ExportPhase
  message: string
  error: string
  outputDir: string
}

const IDLE_EXPORT: IExportState = { phase: 'idle', message: '', error: '', outputDir: '' }

function scheduleFrame(cb: () => void): number {
  if (typeof requestAnimationFrame === 'function') {
    return requestAnimationFrame(cb)
  }
  return setTimeout(cb, 16) as unknown as number
}

function cancelFrame(id: number) {
  if (typeof cancelAnimationFrame === 'function') {
    cancelAnimationFrame(id)
  } else {
    clearTimeout(id)
  }
}

/** Shared log session between Logs page and Shell dual-debug dock. */
class LogSessionStore {
  deviceId: string | null = null
  source: LogSource = 'kernel'
  keyword = ''
  priority = 2
  paused = false
  follow = true
  entries: LogEntryLike[] = []
  /** Increments when `entries` is republished, including when the array reference stays the same. */
  entriesVersion = 0
  logcatId: string | null = null
  /** Device id locked into the export drawer when it opens. */
  exportLockedDeviceId: string | null = null
  exportDrawerOpen = false
  exportState: IExportState = IDLE_EXPORT
  /** Bumped by the Logs drawer to ask a mounted Shell panel to run an export. */
  exportRunRequest = 0
  private exportEventsAttached = false
  /** Mutable ring backing store; published to `entries` once per frame. */
  private buffer: LogEntryLike[] = []
  private pending: LogEntryLike[] = []
  private rafId = 0

  constructor() {
    makeObservable(this, {
      deviceId: observable,
      source: observable,
      keyword: observable,
      priority: observable,
      paused: observable,
      follow: observable,
      entries: observable.shallow,
      entriesVersion: observable,
      logcatId: observable,
      exportLockedDeviceId: observable,
      exportDrawerOpen: observable,
      exportState: observable,
      exportRunRequest: observable,
      requestExportRun: action,
      setExportState: action,
      setSource: action,
      setKeyword: action,
      setPriority: action,
      setPaused: action,
      setFollow: action,
      bindDevice: action,
      clear: action,
      append: action,
      openExportDrawer: action,
      closeExportDrawer: action,
    })
  }

  setSource(source: LogSource) {
    this.source = source
  }

  setKeyword(keyword: string) {
    this.keyword = keyword
  }

  setPriority(priority: number) {
    this.priority = priority
  }

  setPaused(paused: boolean) {
    this.paused = paused
  }

  setFollow(follow: boolean) {
    this.follow = follow
  }

  bindDevice(deviceId: string | null) {
    if (this.deviceId === deviceId) return
    this.deviceId = deviceId
    this.clear()
  }

  clear() {
    this.cancelFlush()
    this.pending = []
    this.buffer = []
    this.entries = []
    this.entriesVersion++
  }

  /**
   * Queue a batch and publish at most once per animation frame.
   * Avoids concat+slice of the full table on every IPC message.
   */
  append(batch: LogEntryLike[]) {
    if (!batch.length) return
    for (let i = 0; i < batch.length; i++) {
      this.pending.push(batch[i])
    }
    this.scheduleFlush()
  }

  private scheduleFlush() {
    if (this.rafId) return
    this.rafId = scheduleFrame(() => {
      this.rafId = 0
      this.flush()
    })
  }

  private cancelFlush() {
    if (!this.rafId) return
    cancelFrame(this.rafId)
    this.rafId = 0
  }

  private flush() {
    if (!this.pending.length) return
    const pending = this.pending
    this.pending = []

    runInAction(() => {
      const buf = this.buffer
      for (let i = 0; i < pending.length; i++) {
        buf.push(pending[i])
      }
      if (buf.length > MAX_ENTRIES) {
        // Drop the oldest rows in place. One trim per frame, no full-table copy.
        buf.splice(0, buf.length - MAX_ENTRIES)
      }
      this.entries = buf
      this.entriesVersion++
    })
  }

  requestExportRun() {
    this.exportRunRequest++
  }

  setExportState(patch: Partial<IExportState>) {
    this.exportState = { ...this.exportState, ...patch }
  }

  /** Mirror main-process export progress so the Logs drawer sees it too. */
  attachExportEvents() {
    if (this.exportEventsAttached) return
    this.exportEventsAttached = true
    main.on('logExportProgress', (progress: { message: string }) => {
      if (this.exportState.phase === 'running') {
        this.setExportState({ message: progress.message })
      }
    })
  }

  openExportDrawer(deviceId: string) {
    this.exportLockedDeviceId = deviceId
    this.exportDrawerOpen = true
  }

  closeExportDrawer() {
    this.exportDrawerOpen = false
    // Keep locked id until explicitly cleared so in-flight export stays bound
  }

  clearExportLock() {
    runInAction(() => {
      this.exportLockedDeviceId = null
      this.exportDrawerOpen = false
    })
  }
}

export default new LogSessionStore()
