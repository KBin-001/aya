import { observer } from 'mobx-react-lite'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import className from 'licia/className'
import { t } from 'common/util'
import store from '../../store'
import logSession, { type LogEntryLike } from '../../store/logSession'
import Style from './Shell.module.scss'

const ROW_HEIGHT = 24
const OVERSCAN = 16
const EMPTY_ENTRIES: LogEntryLike[] = []

function matchKeyword(message: string, keyword: string) {
  const q = keyword.trim()
  if (!q) return true
  try {
    return new RegExp(q, 'i').test(message)
  } catch {
    return message.toLowerCase().includes(q.toLowerCase())
  }
}

function formatTime(value: unknown) {
  if (!value) return ''
  const d = value instanceof Date ? value : new Date(value as string | number)
  if (Number.isNaN(d.getTime())) return String(value)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  const ms = String(d.getMilliseconds()).padStart(3, '0')
  return hh + ':' + mm + ':' + ss + '.' + ms
}

function priorityLabel(p?: number) {
  if (p == null) return ''
  if (p >= 6) return 'E'
  if (p >= 5) return 'W'
  if (p >= 4) return 'I'
  if (p >= 3) return 'D'
  return 'V'
}

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function highlight(text: string, keyword: string): ReactNode {
  const q = keyword.trim()
  if (!q) return text
  try {
    const re = new RegExp('(' + escapeRegExp(q) + ')', 'ig')
    const parts = text.split(re)
    return parts.map((part, i) =>
      i % 2 === 1 ? <mark key={i}>{part}</mark> : <span key={i}>{part}</span>
    )
  } catch {
    return text
  }
}

export default observer(function ShellLogDock() {
  const device = store.device
  // History is keyed by the selected device id so a brief disconnect keeps the
  // cached rows; only a connected device is allowed to open a live log session.
  const boundId = device?.id || null
  const connectedId = store.connectedDeviceId || null
  const connected = !!connectedId
  // Panel stays mounted at opacity 0; skip filter/redraw work while away.
  const panelActive = store.panel === 'shell'
  const [height, setHeight] = useState(260)
  const [localKeyword, setLocalKeyword] = useState(logSession.keyword)
  const [scrollTop, setScrollTop] = useState(0)
  const [bodyHeight, setBodyHeight] = useState(200)
  const dragging = useRef(false)
  const listRef = useRef<HTMLDivElement>(null)
  const logcatIdRef = useRef<string | null>(null)
  const logcatDeviceRef = useRef<string | null>(null)
  const connectedIdRef = useRef<string | null>(connectedId)
  const retryTimerRef = useRef<number | null>(null)
  const cachedEntriesRef = useRef<LogEntryLike[]>(EMPTY_ENTRIES)
  const cachedVisibleRef = useRef<LogEntryLike[]>(EMPTY_ENTRIES)
  connectedIdRef.current = connectedId

  // Only subscribe to the high-churn entries observable while the terminal is
  // visible, so hidden docks do not re-render on every log flush.
  const entries = panelActive ? logSession.entries : cachedEntriesRef.current
  const entriesVersion = panelActive ? logSession.entriesVersion : 0
  if (panelActive) {
    cachedEntriesRef.current = entries
  }

  useEffect(() => {
    logSession.bindDevice(boundId)
  }, [boundId])

  useEffect(() => {
    setLocalKeyword(logSession.keyword)
  }, [logSession.keyword])

  useEffect(() => {
    let cancelled = false
    let opening = false

    function clearCurrentSession() {
      const id = logcatIdRef.current
      logcatIdRef.current = null
      logcatDeviceRef.current = null
      if (id && logSession.logcatId === id) {
        logSession.logcatId = null
      }
      if (id) {
        main.closeLogcat(id).catch(() => undefined)
      }
    }

    function scheduleRetry() {
      if (cancelled || retryTimerRef.current !== null) return
      retryTimerRef.current = window.setTimeout(() => {
        retryTimerRef.current = null
        if (!cancelled && connectedIdRef.current === connectedId) {
          void open()
        }
      }, 1000)
    }

    async function open() {
      if (!connectedId || opening) return
      opening = true
      try {
        const previous = logcatIdRef.current
        logcatIdRef.current = null
        logcatDeviceRef.current = null
        if (previous) {
          if (logSession.logcatId === previous) {
            logSession.logcatId = null
          }
          try {
            await main.closeLogcat(previous)
          } catch {
            /* ignore */
          }
        }
        if (cancelled || connectedIdRef.current !== connectedId) return
        try {
          const id = await main.openLogcat(connectedId, logSession.source)
          if (cancelled || connectedIdRef.current !== connectedId) {
            await main.closeLogcat(id).catch(() => undefined)
            return
          }
          logcatIdRef.current = id
          logcatDeviceRef.current = connectedId
          logSession.logcatId = id
          if (logSession.paused) {
            await main.pauseLogcat(id)
          }
        } catch (err) {
          console.error('ShellLogDock openLogcat failed', err)
          scheduleRetry()
        }
      } finally {
        opening = false
      }
    }

    // 设备断开/切换时立即关闭旧 ADB 日志会话，只保留已缓存的日志历史；
    // 设备重新上线后再创建新的实时会话。
    const offClosed = main.on('logcatClosed', (id: string) => {
      if (logcatIdRef.current !== id) return
      logcatIdRef.current = null
      logcatDeviceRef.current = null
      if (logSession.logcatId === id) {
        logSession.logcatId = null
      }
      if (!cancelled && connectedIdRef.current === connectedId) {
        scheduleRetry()
      }
    })

    if (connectedId) {
      void open()
    }
    return () => {
      cancelled = true
      offClosed()
      if (retryTimerRef.current !== null) {
        window.clearTimeout(retryTimerRef.current)
        retryTimerRef.current = null
      }
      clearCurrentSession()
    }
  }, [connectedId, logSession.source])

  useEffect(() => {
    function onEntry(id: string, entriesBatch: any[]) {
      // Ignore stale batches after the device went offline or the session was
      // replaced; historical rows already in logSession stay untouched.
      if (!connectedIdRef.current) return
      if (logcatDeviceRef.current !== connectedIdRef.current) return
      if (!logcatIdRef.current || id !== logcatIdRef.current) return
      if (logSession.paused) return
      logSession.append(entriesBatch)
    }
    const off = main.on('logcatEntries', onEntry)
    return off
  }, [])

  useEffect(() => {
    const el = listRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      setBodyHeight(el.clientHeight)
    })
    ro.observe(el)
    setBodyHeight(el.clientHeight)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (!panelActive || !logSession.follow || !listRef.current) return
    listRef.current.scrollTop = listRef.current.scrollHeight
  }, [entries.length, entriesVersion, logSession.follow, panelActive])

  useEffect(() => {
    function onMove(e: MouseEvent) {
      if (!dragging.current) return
      const next = Math.min(
        Math.max(window.innerHeight - e.clientY - 28, 120),
        Math.floor(window.innerHeight * 0.7)
      )
      setHeight(next)
    }
    function onUp() {
      dragging.current = false
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [])

  const visible = useMemo(() => {
    if (!panelActive) return cachedVisibleRef.current
    const kw = logSession.keyword
    const pri = logSession.priority
    const next = entries.filter((e) => {
      if ((e.priority || 0) < pri) return false
      const msg = String(e.message || '')
      const tag = String(e.tag || '')
      return matchKeyword(msg + ' ' + tag, kw)
    })
    cachedVisibleRef.current = next
    return next
  }, [panelActive, entries, entriesVersion, logSession.keyword, logSession.priority])

  const start = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN)
  const end = Math.min(
    visible.length,
    Math.ceil((scrollTop + bodyHeight) / ROW_HEIGHT) + OVERSCAN
  )
  const windowed = panelActive ? visible.slice(start, end) : []

  return (
    <div
      className={Style.logDock}
      style={{ height }}
      data-testid="shell-log-dock"
      data-live={connected ? 'true' : 'false'}
    >
      <div
        className={Style.logDockResize}
        onMouseDown={() => {
          dragging.current = true
        }}
      />
      <div className={Style.logDockHeader}>
        <div className={Style.dockLeft}>
          <button
            type="button"
            className={className(Style.dockTab, {
              [Style.dockTabActive]: logSession.source === 'logcat',
            })}
            onClick={() => logSession.setSource('logcat')}
          >
            Logcat
          </button>
          <button
            type="button"
            className={className(Style.dockTab, {
              [Style.dockTabActive]: logSession.source === 'kernel',
            })}
            onClick={() => logSession.setSource('kernel')}
          >
            {t('shellChrome.kernelLog')}
          </button>
        </div>
        <div className={Style.dockCenter}>
          <input
            className={Style.dockSearch}
            value={localKeyword}
            placeholder={t('shellChrome.search')}
            onChange={(e) => setLocalKeyword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') logSession.setKeyword(localKeyword)
            }}
            onBlur={() => logSession.setKeyword(localKeyword)}
          />
        </div>
        <div className={Style.dockRight}>
          <label className={Style.dockCheck}>
            <input
              type="checkbox"
              checked={logSession.follow}
              onChange={(e) => logSession.setFollow(e.target.checked)}
            />
            {t('scrollToEnd')}
          </label>
          <button
            type="button"
            className={Style.toolButton}
            onClick={() => logSession.setPaused(!logSession.paused)}
          >
            {logSession.paused ? t('resume') : t('pause')}
          </button>
          <button
            type="button"
            className={Style.toolButton}
            onClick={() => store.selectPanel('logcat')}
            title={t('logcat')}
          >
            {t('shellChrome.expand') || '展开'}
          </button>
          <button
            type="button"
            className={Style.dockExport}
            disabled={!device}
            onClick={() => {
              if (device) logSession.openExportDrawer(device.id)
              try {
                sessionStorage.setItem('aya.v2.openLogExport', '1')
              } catch {
                /* ignore */
              }
            }}
          >
            {t('exportScene')}
          </button>
          <button
            type="button"
            className={Style.iconButton}
            title={t('close') || '关闭'}
            onClick={() => store.setShellDualDebug(false)}
          >
            ×
          </button>
        </div>
      </div>
      <div className={Style.logDockTableHead} aria-hidden>
        <span>时间</span>
        <span>级别</span>
        <span>来源</span>
        <span>消息</span>
      </div>
      <div
        className={Style.logDockBody}
        ref={listRef}
        onScroll={(e) => {
          if (!panelActive) return
          setScrollTop((e.target as HTMLDivElement).scrollTop)
        }}
      >
        {!device && (
          <div className={Style.logDockEmpty}>{t('deviceNotConnected')}</div>
        )}
        {device && visible.length === 0 && (
          <div className={Style.logDockEmpty}>
            {connected
              ? '等待日志…连接设备后将显示实时条目'
              : '设备已离线，等待重新连接…'}
          </div>
        )}
        {device && visible.length > 0 && (
          <div
            className={Style.logDockVirtual}
            style={{ height: visible.length * ROW_HEIGHT }}
          >
            <div
              className={Style.logDockWindow}
              style={{ transform: 'translateY(' + start * ROW_HEIGHT + 'px)' }}
            >
              {windowed.map((e, i) => {
                const pri = priorityLabel(e.priority as number | undefined)
                const src =
                  logSession.source === 'kernel'
                    ? 'kernel'
                    : String(e.tag || e.package || 'logcat')
                const idx = start + i
                return (
                  <div
                    key={String(e.id || idx) + String(e.date || '')}
                    className={Style.logLine}
                    data-priority={pri}
                    style={{ height: ROW_HEIGHT }}
                  >
                    <span className={Style.logTime}>{formatTime(e.date)}</span>
                    <span className={Style.logPri}>{pri}</span>
                    <span className={Style.logSrc} title={src}>
                      {src}
                    </span>
                    <span className={Style.logMsg} title={String(e.message || '')}>
                      {highlight(String(e.message || ''), logSession.keyword)}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  )
})
