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

/** Shared log session between Logs page and Shell dual-debug dock. */
class LogSessionStore {
  deviceId: string | null = null
  source: LogSource = 'kernel'
  keyword = ''
  priority = 2
  paused = false
  follow = true
  entries: LogEntryLike[] = []
  logcatId: string | null = null
  /** Device id locked into the export drawer when it opens. */
  exportLockedDeviceId: string | null = null
  exportDrawerOpen = false

  constructor() {
    makeObservable(this, {
      deviceId: observable,
      source: observable,
      keyword: observable,
      priority: observable,
      paused: observable,
      follow: observable,
      entries: observable.shallow,
      logcatId: observable,
      exportLockedDeviceId: observable,
      exportDrawerOpen: observable,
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
    this.entries = []
  }

  append(batch: LogEntryLike[]) {
    if (!batch.length) return
    const next = this.entries.concat(batch)
    this.entries =
      next.length > MAX_ENTRIES ? next.slice(next.length - MAX_ENTRIES) : next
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
