import { observer } from 'mobx-react-lite'
import LunaLogcat from 'luna-logcat/react'
import Logcat from 'luna-logcat'
import map from 'licia/map'
import rpad from 'licia/rpad'
import dateFormat from 'licia/dateFormat'
import toNum from 'licia/toNum'
import trim from 'licia/trim'
import { useEffect, useMemo, useRef, useState } from 'react'
import store from '../../store'
import logSession from '../../store/logSession'
import copy from 'licia/copy'
import download from 'licia/download'
import toStr from 'licia/toStr'
import { t } from 'common/util'
import { IMtkLogCaptureResult, IpcLogSource } from 'common/types'
import contextMenu from 'share/renderer/lib/contextMenu'
import { notify } from 'share/renderer/lib/util'
import LunaModal from 'luna-modal'
import Style from './Logcat.module.scss'
import LogSceneExportDrawer from './LogSceneExportDrawer'
import className from 'licia/className'
import { ArrowLeft, Crosshair, RotateCcw } from 'lucide-react'
import logJump, {
  closestLogEntry,
  entryTimestamp,
  LogFilterSnapshot,
  LogJumpTarget,
} from '../../store/logJump'

const KERNEL_FILTERS = [
  ['\u5145\u7535', 'charger|battery|typec|usb|sgm|mtk_pbm'],
  ['\u6444\u50cf\u5934', 'camera|sensor|imgsensor|cam_cal|isp|mipi'],
  ['TP', 'touch|tp|goodix|focaltech|fts|synaptics'],
  ['LCD', 'lcd|lcm|panel|display|dsi|drm|backlight'],
  ['\u97f3\u9891', 'audio|codec|speaker|headset|aw87'],
  ['\u4f11\u7720', 'suspend|resume|wakeup|sleep'],
  ['\u5f02\u5e38', 'panic|oops|watchdog|hang|fatal'],
] as const

const DEFAULT_MTK_LOG_OUTPUT_DIR = 'D:\\AYA_LOG'
const MTK_LOG_OUTPUT_DIR_STORAGE_KEY = 'aya.logcat.mtkLogOutputDir'

// Rows kept in the logcat widget (must match the maxNum passed to LunaLogcat).
const MAX_RENDER_ENTRIES = 10000
// Entries retained in memory for exporting and for rebuilding the filtered view.
// Kernel streams can produce thousands of lines per second, so this is a hard
// cap: past it the oldest entries are dropped (and reported to the user).
const MAX_BUFFERED_ENTRIES = 100000
// Upper bound of rows appended per animation frame, so a burst can never block
// the main thread for longer than a frame.
const DRAIN_PER_FRAME = 500
// Debounce for the kernel keyword box; rebuilding on every keystroke is O(N).
const KEYWORD_DEBOUNCE = 250

/**
 * Array-backed queue with an O(1) amortised dequeue and a hard capacity.
 * It replaces the previous unbounded `entriesRef` array, which grew without
 * limit and made every full rebuild slower the longer a capture ran.
 */
class BoundedQueue<T> {
  private items: T[] = []
  private head = 0
  private dropped = 0
  constructor(private cap: number) {}
  get length() {
    return this.items.length - this.head
  }
  get droppedCount() {
    return this.dropped
  }
  push(item: T) {
    this.items.push(item)
    const overflow = this.length - this.cap
    if (overflow > 0) {
      this.head += overflow
      this.dropped += overflow
      this.compact()
    }
  }
  take(n: number): T[] {
    const end = Math.min(this.items.length, this.head + n)
    if (end <= this.head) {
      return []
    }
    const out = this.items.slice(this.head, end)
    this.head = end
    this.compact()
    return out
  }
  /** Newest-first scan that stops once `n` matches are collected. */
  recent(n: number, predicate: (item: T) => boolean): T[] {
    const out: T[] = []
    for (let i = this.items.length - 1; i >= this.head && out.length < n; i--) {
      if (predicate(this.items[i])) {
        out.push(this.items[i])
      }
    }
    out.reverse()
    return out
  }
  toArray(): T[] {
    return this.items.slice(this.head)
  }
  clear() {
    this.items = []
    this.head = 0
    this.dropped = 0
  }
  private compact() {
    if (this.head >= 8192 && this.head * 2 >= this.items.length) {
      this.items = this.items.slice(this.head)
      this.head = 0
    }
  }
}

function parseKernelKeywords(keyword: string): string[] {
  return keyword
    .toLowerCase()
    .split(/[|,\s]+/)
    .filter(Boolean)
}

function matchKernelEntry(entry: any, keywords: string[]): boolean {
  if (!keywords.length) {
    return true
  }

  const message = `${entry.tag || ''} ${entry.message || ''}`.toLowerCase()
  return keywords.some((keyword) => message.includes(keyword))
}

/**
 * Append one entry and stamp the widget's internal entry object onto its DOM
 * node. Double-click copy then resolves the row by element identity instead of
 * a mirrored index, which used to drift as soon as the widget trimmed rows.
 */
function appendEntry(logcat: any, entry: any) {
  logcat.append(entry)
  const internal = logcat.entries?.[logcat.entries.length - 1]
  if (internal?.container) {
    internal.container.__ayaEntry = internal
  }
}

export default observer(function Logcat() {
  const [source, setSource] = useState<IpcLogSource>(
    (logSession.source as IpcLogSource) || 'logcat'
  )
  const [view, setView] = useState<'compact' | 'standard'>('standard')
  const [softWrap, setSoftWrap] = useState(false)
  const [paused, setPaused] = useState(false)
  const [kernelKeyword, setKernelKeyword] = useState('')
  const [filter, setFilter] = useState<{
    priority?: number
    package?: string
    tag?: string
  }>({})
  const [mtkRunning, setMtkRunning] = useState(false)
  const [mtkResult, setMtkResult] = useState<IMtkLogCaptureResult | null>(null)
  const [mtkStatus, setMtkStatus] = useState('')
  const [mtkOutputDir, setMtkOutputDir] = useState(loadMtkOutputDir)
  const [logcatId, setLogcatId] = useState('')
  const [jump, setJump] = useState<{
    target: LogJumpTarget
    status: 'pending' | 'found' | 'missing' | 'empty' | 'notVisible'
    nearest?: string
    from?: string
    to?: string
    filtersChanged?: boolean
  } | null>(null)
  const appliedJumpRef = useRef(0)
  const jumpRawRef = useRef<{ raw: any; token: number } | null>(null)
  const savedFilterRef = useRef<LogFilterSnapshot | null>(null)
  const highlightRef = useRef<HTMLElement | null>(null)
  const jumpTimersRef = useRef<number[]>([])
  const logcatRef = useRef<Logcat>(null)
  const logcatIdRef = useRef('')
  const filterRef = useRef(filter)
  // Retained history (export + keyword rebuild) and the render backlog.
  const historyRef = useRef(new BoundedQueue<any>(MAX_BUFFERED_ENTRIES))
  const pendingRef = useRef(new BoundedQueue<any>(MAX_RENDER_ENTRIES))
  const rafRef = useRef(0)
  const renderPausedRef = useRef(store.panel !== 'logcat')
  const kernelKeywordsRef = useRef<string[]>([])
  const kernelLikeRef = useRef(false)
  const viewUserSetRef = useRef(false)

    useEffect(() => {
    try {
      if (sessionStorage.getItem('aya.v2.capture.openExportDrawer') === '1') {
        sessionStorage.removeItem('aya.v2.capture.openExportDrawer')
        logSession.openExportDrawer(store.device?.id || 'unconnected')
      }
    } catch {
      /* ignore */
    }
  }, [])

useEffect(() => {
    logSession.setKeyword(kernelKeyword)
  }, [kernelKeyword])
  useEffect(() => {
    if (logSession.keyword && logSession.keyword !== kernelKeyword) {
      setKernelKeyword(logSession.keyword)
    }
  }, [logSession.keyword])
  const { device } = store
  const connectedDeviceId = store.connectedDeviceId
  // Kernel view semantics apply to both the 'kernel' and 'mtklog' sources
  // (mtklog = live kernel log capture with explicit start/stop/export).
  const kernelLike = source === 'kernel' || source === 'mtklog'
  kernelLikeRef.current = kernelLike

  // A fresh filter object on every render would make luna-logcat re-filter and
  // rebuild its whole virtual list on every render, so keep the identity stable.
  const logcatFilter = useMemo(
    () => (kernelLike ? { priority: filter.priority } : filter),
    [kernelLike, filter]
  )

  useEffect(() => {
    let cancelled = false
    let opening = false
    let retryTimer: number | null = null

    function onLogcatEntries(id: string, entries: any[]) {
      if (logcatIdRef.current !== id) {
        return
      }
      if (entries?.length) logSession.append(entries)
      ingest(entries)
    }

    function scheduleOpenRetry() {
      if (cancelled || retryTimer !== null) return
      if (!connectedDeviceId) return
      if (source !== 'logcat' && source !== 'kernel') return
      retryTimer = window.setTimeout(() => {
        retryTimer = null
        if (!cancelled) openLiveSession()
      }, 1000)
    }

    function openLiveSession() {
      if (opening) return
      if (!connectedDeviceId) return
      if (source !== 'logcat' && source !== 'kernel') return
      opening = true
      main
        .openLogcat(connectedDeviceId, source)
        .then((id) => {
          if (cancelled) {
            main.closeLogcat(id).catch(() => undefined)
            return
          }
          updateLogcatId(id)
        })
        .catch((err) => {
          console.error('Logcat openLogcat failed', err)
          scheduleOpenRetry()
        })
        .finally(() => {
          opening = false
        })
    }

    const offLogcatEntries = main.on('logcatEntries', onLogcatEntries)
    // 失效的实时会话只清理 id，历史缓存仍保留在页面中；设备恢复后重建会话。
    const offLogcatClosed = main.on('logcatClosed', (id: string) => {
      if (logcatIdRef.current !== id) return
      updateLogcatId('')
      scheduleOpenRetry()
    })
    // Auto-open only for logcat/kernel; 'mtklog' waits for an explicit start.
    openLiveSession()

    return () => {
      cancelled = true
      offLogcatEntries()
      offLogcatClosed()
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer)
        retryTimer = null
      }
      if (logcatIdRef.current) {
        main.closeLogcat(logcatIdRef.current).catch(() => undefined)
        updateLogcatId('')
      }
      pendingRef.current.clear()
      stopDrain()
    }
  }, [source, connectedDeviceId])

  useEffect(() => {
    const off = main.on('mtklogProgress', ({ message }) => {
      setMtkStatus(message)
    })
    return () => {
      off()
    }
  }, [])

  useEffect(() => {
    kernelKeywordsRef.current = parseKernelKeywords(kernelKeyword)
    if (!kernelLike) {
      return
    }
    // Rebuilding walks the retained history, so debounce it.
    const timer = setTimeout(() => rebuildVisibleEntries(), KEYWORD_DEBOUNCE)
    return () => clearTimeout(timer)
  }, [kernelKeyword, kernelLike])

  useEffect(() => {
    filterRef.current = filter
  }, [filter])

  // Hidden panels stay mounted (opacity 0), so the virtual list would keep
  // doing full layout work for a page the user is not looking at. Capture
  // semantics are unchanged (mtklog keeps running, others are paused by the
  // effect below); only the rendering is suspended, and it is rebuilt from
  // history when the panel comes back.
  useEffect(() => {
    const hidden = store.panel !== 'logcat'
    const wasHidden = renderPausedRef.current
    renderPausedRef.current = hidden
    if (hidden) {
      pendingRef.current.clear()
      stopDrain()
    } else if (wasHidden) {
      rebuildVisibleEntries()
    }
  }, [store.panel])

  // Pausing/resuming used to happen in the render body, i.e. an IPC round trip
  // on every render. Do it only when the relevant state actually changes.
  useEffect(() => {
    if (!logcatId || paused || source === 'mtklog') {
      return
    }
    if (store.panel === 'logcat') {
      main.resumeLogcat(logcatId)
    } else {
      main.pauseLogcat(logcatId)
    }
  }, [logcatId, paused, source, store.panel])

  function updateLogcatId(id: string) {
    logcatIdRef.current = id
    setLogcatId(id)
  }

  function stopDrain() {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
    }
  }

  function scheduleDrain() {
    if (rafRef.current) {
      return
    }
    rafRef.current = requestAnimationFrame(drain)
  }

  function drain() {
    rafRef.current = 0
    const logcat = logcatRef.current
    if (!logcat || renderPausedRef.current) {
      return
    }
    const batch = pendingRef.current.take(DRAIN_PER_FRAME)
    for (let i = 0, len = batch.length; i < len; i++) {
      appendEntry(logcat, batch[i])
    }
    if (pendingRef.current.length) {
      scheduleDrain()
    }
  }

  /** Buffer a batch from the main process; rendering is deferred and bounded. */
  function ingest(entries: any[]) {
    const history = historyRef.current
    const pending = pendingRef.current
    const filterKernel = kernelLikeRef.current
    const keywords = kernelKeywordsRef.current
    const hidden = renderPausedRef.current
    for (let i = 0, len = entries.length; i < len; i++) {
      const entry = entries[i]
      history.push(entry)
      if (hidden) {
        continue
      }
      if (filterKernel && !matchKernelEntry(entry, keywords)) {
        continue
      }
      pending.push(entry)
    }
    if (pending.length) {
      scheduleDrain()
    }
  }

  /**
   * Replace the visible rows with the newest matching entries from history.
   * Scanning newest-first keeps the work bounded by the row cap instead of
   * walking the entire (up to 100k) history.
   */
  function rebuildVisibleEntries() {
    const logcat = logcatRef.current
    // While the panel is hidden the pending effect rebuilds on the way back.
    if (!logcat || renderPausedRef.current) {
      return
    }
    pendingRef.current.clear()
    stopDrain()
    logcat.clear()
    // luna-logcat's clear() drops `entries` and its virtual list, but keeps
    // the stale `displayEntries` array; reset it so rows rebuilt afterwards
    // never point at detached DOM containers.
    if (Array.isArray((logcat as any).displayEntries)) {
      ;(logcat as any).displayEntries = []
    }
    const filterKernel = kernelLikeRef.current
    const keywords = kernelKeywordsRef.current
    const entries = historyRef.current.recent(MAX_RENDER_ENTRIES, (entry) =>
      filterKernel ? matchKernelEntry(entry, keywords) : true
    )
    for (let i = 0, len = entries.length; i < len; i++) {
      appendEntry(logcat, entries[i])
    }
    if (entries.length) {
      logcat.scrollToEnd()
    }
    const pendingJump = jumpRawRef.current
    if (pendingJump && store.panel === 'logcat') {
      // Re-apply the highlight after a rebuild (e.g. the debounced keyword
      // filter refresh triggered when a jump clears the keyword).
      jumpTimersRef.current.push(
        window.setTimeout(
          () => locateJumpEntry(pendingJump.raw, pendingJump.token),
          0,
        ),
      )
    }
  }

  function bufferedText() {
    return map(historyRef.current.toArray(), (entry) => {
      return formatEntry(entry)
    }).join('\n')
  }

  function save() {
    download(
      bufferedText(),
      `${store.device ? store.device.name : 'logcat'}.${dateFormat(
        'yyyymmddHH'
      )}.txt`,
      'text/plain'
    )
  }

  function clear() {
    pendingRef.current.clear()
    historyRef.current.clear()
    stopDrain()
    if (logcatRef.current) {
      logcatRef.current.clear()
      if (Array.isArray((logcatRef.current as any).displayEntries)) {
        ;(logcatRef.current as any).displayEntries = []
      }
    }
  }

  async function startMtkCapture() {
    if (!device || mtkRunning) {
      return
    }
    setMtkRunning(true)
    setMtkResult(null)
    setMtkStatus('\u6b63\u5728\u542f\u52a8\u91c7\u96c6...')
    try {
      // 1) adb root + (best effort) kick on-device MTKLogger
      const res = await main.startMtkLog(device.id)
      // 2) open the live kernel log stream shown in this panel
      clear()
      if (logcatIdRef.current) {
        await main.closeLogcat(logcatIdRef.current)
        updateLogcatId('')
      }
      const id = await main.openLogcat(device.id, 'kernel')
      updateLogcatId(id)
      setMtkStatus(
        res.hasMtkLogger
          ? '\u25cf \u91c7\u96c6\u4e2d\uff08\u8bbe\u5907\u7aef MobileLog \u5df2\u542f\u52a8\uff09'
          : '\u25cf \u91c7\u96c6\u4e2d\uff08\u76f4\u63a5\u5185\u6838\u6d41\uff09'
      )
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setMtkStatus(`\u542f\u52a8\u5931\u8d25: ${message}`)
      notify(`\u542f\u52a8\u5931\u8d25: ${message}`, { icon: 'error' })
      setMtkRunning(false)
    }
  }

  async function stopMtkExport() {
    if (!device || !mtkRunning) {
      return
    }
    setMtkStatus('\u6b63\u5728\u505c\u6b62\u5e76\u5bfc\u51fa...')
    try {
      if (logcatIdRef.current) {
        await main.closeLogcat(logcatIdRef.current)
        updateLogcatId('')
      }
      const dropped = historyRef.current.droppedCount
      const result = await main.stopMtkLog(
        device.id,
        mtkOutputDir,
        bufferedText()
      )
      setMtkResult(result)
      setMtkStatus(`\u25cb \u5df2\u5bfc\u51fa: ${result.outputDir}`)
      notify(
        dropped
          ? `\u5df2\u505c\u6b62\u5e76\u5bfc\u51fa\uff08\u65e9\u4e8e\u6700\u8fd1 ${MAX_BUFFERED_ENTRIES} \u6761\u7684 ${dropped} \u6761\u672a\u4fdd\u7559\uff09`
          : '\u5df2\u505c\u6b62\u5e76\u5bfc\u51fa',
        { icon: 'success' }
      )
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setMtkStatus(`\u5bfc\u51fa\u5931\u8d25: ${message}`)
      notify(`\u5bfc\u51fa\u5931\u8d25: ${message}`, { icon: 'error' })
    } finally {
      setMtkRunning(false)
    }
  }

  function openMtkDir() {
    if (mtkResult) {
      main.openPath(mtkResult.outputDir)
    }
  }

  const onContextMenu = (e: PointerEvent, entry: any) => {
    e.preventDefault()
    const logcat = logcatRef.current!
    const template: any[] = [
      {
        label: t('copy'),
        click: () => {
          if (logcat.hasSelection()) {
            copy(logcat.getSelection())
          } else if (entry) {
            copy(formatEntry(entry))
          }
        },
      },
      {
        type: 'separator',
      },
      {
        label: t('clear'),
        click: clear,
      },
    ]

    contextMenu(e, template)
  }

  function onSourceChange(val: IpcLogSource) {
    logSession.setSource(val)
    if (val !== source && mtkRunning) {
      setMtkRunning(false)
    }
    setSource(val)
    clear()
    if (logcatIdRef.current) {
      main.closeLogcat(logcatIdRef.current)
      updateLogcatId('')
    }
    // Kernel/MTK streams are far denser than logcat, so unless the user has
    // picked a view explicitly, default them to the lighter compact view.
    if (!viewUserSetRef.current) {
      setView(val === 'logcat' ? 'standard' : 'compact')
    }
  }

  // ---- performance event jump -----------------------------------------
  function pageCopy(key: string) {
    return t('performancePage.' + key)
  }

  function clockText(time: number) {
    return dateFormat(new Date(time), 'HH:MM:ss')
  }

  function filterSnapshot(): LogFilterSnapshot {
    return {
      source,
      kernelKeyword,
      priority: filter.priority ?? 2,
      package: filter.package,
      tag: filter.tag,
      paused,
      softWrap,
      follow: logSession.follow,
    }
  }

  function clearJumpTimers() {
    for (const id of jumpTimersRef.current) {
      window.clearTimeout(id)
    }
    jumpTimersRef.current = []
    if (highlightRef.current) {
      highlightRef.current.classList.remove(Style.logJumpHit)
      highlightRef.current = null
    }
  }

  function restoreSavedFilters(backToPerformance = false) {
    const snap = savedFilterRef.current
    savedFilterRef.current = null
    jumpRawRef.current = null
    clearJumpTimers()
    setJump(null)
    logJump.clear()
    if (snap) {
      if (snap.source !== source) {
        onSourceChange(snap.source)
      }
      kernelKeywordsRef.current = parseKernelKeywords(snap.kernelKeyword)
      setKernelKeyword(snap.kernelKeyword)
      logSession.setKeyword(snap.kernelKeyword)
      const nextFilter = {
        priority: snap.priority,
        package: snap.package,
        tag: snap.tag,
      }
      filterRef.current = nextFilter
      setFilter(nextFilter)
      setSoftWrap(snap.softWrap)
      logSession.setFollow(snap.follow)
      if (snap.paused !== paused) {
        setPaused(snap.paused)
        if (logcatIdRef.current) {
          if (snap.paused) {
            main.pauseLogcat(logcatIdRef.current).catch(() => undefined)
          } else {
            main.resumeLogcat(logcatIdRef.current).catch(() => undefined)
          }
        }
      }
      notify(pageCopy('logJumpRestored'), { icon: 'info' })
    }
    if (backToPerformance) store.selectPanel('performance')
  }

  /**
   * Scroll the virtualized log list to the buffered entry matching `raw` and
   * highlight it. Rows are only mounted around the current scroll offset, so
   * this is retried for a few frames while the list re-renders.
   */
  function locateJumpEntry(raw: any, token: number, tries = 0) {
    const logcat: any = logcatRef.current
    if (!logcat) return
    const virtualList: any = logcat.virtualList
    const rawTime = entryTimestamp(raw)
    const matches = (item: any) => {
      const itemTime = entryTimestamp(item)
      if (rawTime === null || itemTime === null) return false
      return (
        Math.abs(itemTime - rawTime) <= 1 &&
        item.message === raw.message &&
        item.tag === raw.tag
      )
    }
    // Prefer live virtual-list rows (stale copies can share timestamp/message).
    const items: any[] = virtualList?.items || []
    let matchedIndex = -1
    let targetItem: any = null
    for (let i = items.length - 1; i >= 0; i--) {
      const candidate = items[i]?.el?.__ayaEntry
      if (candidate && matches(candidate)) {
        targetItem = candidate
        matchedIndex = i
        break
      }
    }
    if (!targetItem) {
      const display: any[] = logcat.displayEntries || []
      for (let i = display.length - 1; i >= 0; i--) {
        if (matches(display[i])) {
          targetItem = display[i]
          break
        }
      }
      if (targetItem) {
        matchedIndex = items.findIndex(
          (entry) => entry?.el === targetItem.container,
        )
      }
    }
    if (!targetItem || matchedIndex < 0) {
      if (tries >= 12) {
        setJump((previous) =>
          previous && previous.target.token === token
            ? { ...previous, status: 'notVisible' }
            : previous,
        )
        return
      }
      jumpTimersRef.current.push(
        window.setTimeout(() => {
          virtualList?.render?.()
          locateJumpEntry(raw, token, tries + 1)
        }, 70),
      )
      return
    }
    const element = targetItem.container as HTMLElement | undefined
    if (element?.isConnected) {
      if (highlightRef.current && highlightRef.current !== element) {
        highlightRef.current.classList.remove(Style.logJumpHit)
      }
      highlightRef.current = element
      element.classList.add(Style.logJumpHit)
      const time = entryTimestamp(targetItem)
      setJump((previous) =>
        previous && previous.target.token === token
          ? {
              ...previous,
              status: 'found',
              nearest: time !== null ? clockText(time) : undefined,
            }
          : previous,
      )
      return
    }
    const scroller: HTMLElement | undefined = virtualList?.container
    if (scroller) {
      let offset = 0
      for (let i = 0; i < matchedIndex; i++) {
        offset += items[i]?.height || 24
      }
      const rowHeight = targetItem.container?.virtualListItem?.height || 24
      const nextTop = Math.max(
        0,
        offset - scroller.clientHeight / 2 + rowHeight / 2,
      )
      if (Math.abs(scroller.scrollTop - nextTop) > 2) {
        scroller.scrollTop = nextTop
        scroller.dispatchEvent(new Event('scroll'))
      }
    }
    if (tries >= 14) {
      setJump((previous) =>
        previous && previous.target.token === token
          ? { ...previous, status: 'notVisible' }
          : previous,
      )
      return
    }
    jumpTimersRef.current.push(
      window.setTimeout(() => {
        virtualList?.render?.()
        locateJumpEntry(raw, token, tries + 1)
      }, 70),
    )
  }

  /** Clear only the filters that would hide the matched row. */
  function beginJumpLocate(
    target: LogJumpTarget,
    raw: any,
    from: string,
    to: string,
  ) {
    let filtersChanged = false
    let needsRebuild = false
    if (kernelLikeRef.current && kernelKeywordsRef.current.length > 0) {
      kernelKeywordsRef.current = []
      setKernelKeyword('')
      logSession.setKeyword('')
      filtersChanged = true
      needsRebuild = true
    } else if (!kernelLikeRef.current) {
      const currentFilter = filterRef.current
      if (
        !!currentFilter.tag ||
        (currentFilter.priority ?? 2) > 2 ||
        !!currentFilter.package
      ) {
        const relaxed = { priority: 2 }
        filterRef.current = relaxed
        setFilter(relaxed)
        filtersChanged = true
      }
    }
    logSession.setFollow(false)
    jumpRawRef.current = { raw, token: target.token }
    setJump({ target, status: 'pending', from, to, filtersChanged })
    jumpTimersRef.current.push(
      window.setTimeout(() => {
        if (store.panel !== 'logcat' || appliedJumpRef.current !== target.token) {
          return
        }
        if (needsRebuild) {
          // rebuildVisibleEntries re-runs locateJumpEntry after rebuilding.
          rebuildVisibleEntries()
          return
        }
        locateJumpEntry(raw, target.token)
      }, 0),
    )
  }

  /**
   * Search the buffered log history for the event time. On a fresh mount the
   * stream needs a moment to deliver its first batch, so an empty history is
   * retried briefly before reporting that the buffer does not cover the time.
   */
  function searchJumpTarget(target: LogJumpTarget, attempt = 0) {
    if (
      store.panel !== 'logcat' ||
      logJump.target?.token !== target.token ||
      appliedJumpRef.current !== target.token
    ) {
      return
    }
    const history = historyRef.current.toArray()
    const closest = closestLogEntry(history, target.time, 15_000)
    const times = history
      .map((entry) => entryTimestamp(entry))
      .filter((value): value is number => value !== null)
    const from = times.length ? clockText(Math.min(...times)) : ''
    const to = times.length ? clockText(Math.max(...times)) : ''
    if (closest) {
      beginJumpLocate(target, closest.entry, from, to)
      return
    }
    if (history.length === 0 && attempt < 10) {
      setJump((previous) =>
        previous && previous.target.token === target.token
          ? { ...previous, status: 'pending', from, to }
          : previous,
      )
      jumpTimersRef.current.push(
        window.setTimeout(() => searchJumpTarget(target, attempt + 1), 250),
      )
      return
    }
    jumpRawRef.current = null
    setJump({
      target,
      status: history.length ? 'missing' : 'empty',
      from,
      to,
      filtersChanged: false,
    })
  }

  useEffect(() => {
    const target = logJump.target
    if (!target || store.panel !== 'logcat' || target.deviceId !== device?.id) {
      return
    }
    if (target.token === appliedJumpRef.current) return
    appliedJumpRef.current = target.token
    jumpRawRef.current = null
    clearJumpTimers()
    savedFilterRef.current = filterSnapshot()
    setJump({ target, status: 'pending', from: '', to: '', filtersChanged: false })
    searchJumpTarget(target, 0)
  }, [logJump.target, store.panel, device?.id])

  useEffect(() => {
    return () => {
      clearJumpTimers()
    }
  }, [])

  const jumpStatusText = jump
    ? jump.status === 'found'
      ? pageCopy('logJumpStatusFound').replace(
          '{{time}}',
          jump.nearest ?? clockText(jump.target.time),
        )
      : jump.status === 'missing'
        ? pageCopy('logJumpStatusMissing')
            .replace('{{from}}', jump.from || '—')
            .replace('{{to}}', jump.to || '—')
        : jump.status === 'empty'
          ? pageCopy('logJumpStatusEmpty')
          : jump.status === 'notVisible'
            ? pageCopy('logJumpStatusNotFoundVisible')
            : pageCopy('logJumpStatusPending')
    : ''

  return (
    <div className={className(Style.v2LogPage, 'aya-v2-logcat')} data-testid="logcat-page">
      <div className={Style.v2LogChrome}>
        <div className={Style.v2LogTabs} role="tablist">
          <button
            type="button"
            role="tab"
            className={className(Style.v2LogTab, {
              [Style.v2LogTabActive]: source === 'logcat',
            })}
            aria-selected={source === 'logcat'}
            disabled={!device}
            onClick={() => onSourceChange('logcat')}
          >
            Logcat
          </button>
          <button
            type="button"
            role="tab"
            className={className(Style.v2LogTab, {
              [Style.v2LogTabActive]: source === 'kernel' || source === 'mtklog',
            })}
            aria-selected={source === 'kernel' || source === 'mtklog'}
            disabled={!device}
            onClick={() => onSourceChange('kernel')}
          >
            {t('shellChrome.kernelLog')}
          </button>
        </div>
        <input
          className={Style.v2LogSearch}
          placeholder={t('shellChrome.search')}
          value={kernelLike ? kernelKeyword : filter.tag || ''}
          disabled={!device}
          onChange={(e) => {
            const val = e.target.value
            if (kernelLike) {
              setKernelKeyword(val)
            } else {
              setFilter({ ...filterRef.current, tag: val })
            }
          }}
        />
        <div className={Style.v2LogActions}>
          <select
            className={Style.v2LogBtn}
            disabled={!device || kernelLike}
            value={toStr(filter.priority || 2)}
            onChange={(e) =>
              setFilter({
                ...filterRef.current,
                priority: toNum(e.target.value),
              })
            }
            title="Priority"
          >
            <option value="2">VERBOSE</option>
            <option value="3">DEBUG</option>
            <option value="4">INFO</option>
            <option value="5">WARNING</option>
            <option value="6">ERROR</option>
          </select>
          <button
            type="button"
            className={Style.v2LogBtn}
            disabled={!device}
            onClick={() => setSoftWrap(!softWrap)}
          >
            {t('softWrap')}
          </button>
          <button
            type="button"
            className={Style.v2LogBtn}
            disabled={!device}
            onClick={() => {
              if (paused) main.resumeLogcat(logcatIdRef.current)
              else main.pauseLogcat(logcatIdRef.current)
              setPaused(!paused)
            }}
          >
            {t(paused ? 'resume' : 'pause')}
          </button>
          <button
            type="button"
            className={Style.v2LogBtn}
            disabled={!device}
            onClick={() => {
              if (logcatIdRef.current) {
                main.closeLogcat(logcatIdRef.current).catch(() => undefined)
                updateLogcatId('')
                clear()
              }
              if (connectedDeviceId) {
                main
                  .openLogcat(connectedDeviceId, source)
                  .then((id) => updateLogcatId(id))
                  .catch((err) => console.error('Logcat restart failed', err))
              }
            }}
          >
            {t('restart')}
          </button>
          <button
            type="button"
            className={Style.v2LogExportBtn}
            disabled={false}
            onClick={() => {
              logSession.openExportDrawer(device?.id || 'unconnected')
            }}
          >
            {t('exportScene')}
          </button>
        </div>
      </div>

      {jump && (
        <div
          className={Style.logJumpBar}
          data-testid="log-jump-bar"
          data-status={jump.status}
          role="status"
        >
          <span className={Style.logJumpIcon} aria-hidden="true">
            <Crosshair size={15} />
          </span>
          <span className={Style.logJumpTitle}>{pageCopy('logJumpTitle')}</span>
          <strong className={Style.logJumpEvent}>
            {clockText(jump.target.time)} · {jump.target.label}
          </strong>
          <span className={Style.logJumpStatus} data-status={jump.status}>
            {jumpStatusText}
          </span>
          {jump.filtersChanged && (
            <span className={Style.logJumpNote}>
              {pageCopy('logJumpStatusFiltered')}
            </span>
          )}
          <span className={Style.logJumpActions}>
            <button
              type="button"
              className={Style.logJumpBtn}
              data-testid="log-jump-restore"
              onClick={() => restoreSavedFilters(false)}
            >
              <RotateCcw size={13} aria-hidden="true" />
              {pageCopy('logJumpRestore')}
            </button>
            <button
              type="button"
              className={Style.logJumpBtn}
              data-testid="log-jump-back"
              onClick={() => restoreSavedFilters(true)}
            >
              <ArrowLeft size={13} aria-hidden="true" />
              {pageCopy('logJumpBack')}
            </button>
          </span>
        </div>
      )}

      {source === 'mtklog' && (
        <div className={Style.mtkBar}>
          <button
            className={Style.mtkButton}
            disabled={!device || mtkRunning}
            onClick={startMtkCapture}
          >
            开始采集
          </button>
          <button
            className={Style.mtkButton}
            disabled={!device || !mtkRunning}
            onClick={stopMtkExport}
          >
            停止并导出
          </button>
          <span style={{ flex: 1 }} />
          <span
            className={className(
              Style.mtkDot,
              mtkRunning ? Style.running : Style.stopped
            )}
          />
          <span className={Style.mtkBarStatus}>
            {mtkRunning
              ? mtkStatus || '采集中...'
              : mtkResult
                ? '已导出: ' + mtkResult.outputDir
                : mtkStatus || '未开始'}
          </span>
        </div>
      )}


      {kernelLike && (
        <div className={Style.v2LogFilterBar} role="toolbar" aria-label="快速筛选">
          <span className={Style.v2LogFilterLabel}>快速筛选</span>
          <div className={Style.v2LogFilterChips}>
            {map(KERNEL_FILTERS, ([title, keyword]) => (
              <button
                key={title}
                type="button"
                className={kernelKeyword === keyword ? Style.active : ''}
                onClick={() =>
                  setKernelKeyword(kernelKeyword === keyword ? '' : keyword)
                }
              >
                {title}
              </button>
            ))}
            <button
              type="button"
              className={!kernelKeyword ? Style.active : ''}
              onClick={() => setKernelKeyword('')}
            >
              全部
            </button>
          </div>
        </div>
      )}
      <div className={Style.v2LogBodyWrap}>
        <div className={Style.v2LogMain}>
          <div className={Style.v2LogTableHead} aria-hidden>
            <span>时间</span>
            <span>级别</span>
            <span>来源</span>
            <span>消息</span>
          </div>
          <div
            className={className('panel-body', Style.logcatBody)}
            tabIndex={0}
            onKeyDown={onLogcatKeyDown}
            onDoubleClick={onLogcatDoubleClick}
          >
            <LunaLogcat
              className={Style.logcat}
              maxNum={10000}
              filter={logcatFilter}
              wrapLongLines={softWrap}
              onContextMenu={onContextMenu}
              view={view}
              onCreate={(logcat) => (logcatRef.current = logcat)}
            />
          </div>
          <div className={Style.v2LogFooter}>
            <label>
              <input
                type="checkbox"
                checked={logSession.follow}
                onChange={(e) => logSession.setFollow(e.target.checked)}
              />{' '}
              自动跟随
            </label>
            <button
              type="button"
              className={Style.v2LogBtn}
              onClick={() => {
                store.setShellDualDebug(true)
                store.selectPanel('shell')
              }}
            >
              在终端中查看
            </button>
            <span style={{ marginLeft: 'auto' }}>
              {device ? device.name : t('deviceNotConnected')}
            </span>
          </div>
        </div>
        <LogSceneExportDrawer />
      </div>
    </div>
  )

  function onLogcatKeyDown(e: React.KeyboardEvent) {
    if (!isCopyShortcut(e)) {
      return
    }
    const copied = copyLogcatSelection()
    if (copied) {
      e.preventDefault()
    }
  }

  function onLogcatDoubleClick(e: React.MouseEvent) {
    const entry = getEntryFromTarget(e.target)
    if (entry) {
      copy(formatEntry(entry))
    }
  }

  function copyLogcatSelection() {
    const logcat = logcatRef.current
    if (logcat?.hasSelection()) {
      copy(logcat.getSelection())
      return true
    }
    const selection = window.getSelection()
    if (selection && selection.toString()) {
      copy(selection.toString())
      return true
    }
    return false
  }

  function getEntryFromTarget(target: EventTarget | null) {
    const el = target instanceof Element ? target : null
    const entryEl = el?.closest('.luna-logcat-entry')
    return (entryEl as any)?.__ayaEntry || null
  }
})

function loadMtkOutputDir() {
  const dir = localStorage.getItem(MTK_LOG_OUTPUT_DIR_STORAGE_KEY)
  return dir || DEFAULT_MTK_LOG_OUTPUT_DIR
}

function FilterInput(props: {
  placeholder: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <div className={Style.filterInputItem}>
      <input
        value={props.value}
        placeholder={props.placeholder}
        spellCheck={false}
        onChange={(e) => props.onChange(e.target.value)}
        onKeyDown={(e) => e.stopPropagation()}
        onPaste={(e) => e.stopPropagation()}
        onCopy={(e) => e.stopPropagation()}
        onCut={(e) => e.stopPropagation()}
      />
    </div>
  )
}

function toLetter(priority: number) {
  return ['?', '?', 'V', 'D', 'I', 'W', 'E'][priority]
}

function formatEntry(entry: any) {
  return trim(
    `${dateFormat(entry.date, 'mm-dd HH:MM:ss.l')} ${rpad(
      entry.pid,
      5,
      ' '
    )} ${rpad(entry.tid, 5, ' ')} ${toLetter(entry.priority)} ${
      entry.tag
    }: ${entry.message}`
  )
}

function isCopyShortcut(e: React.KeyboardEvent) {
  return (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c'
}
