import { observer } from 'mobx-react-lite'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import className from 'licia/className'
import { t } from 'common/util'
import store from '../../store'
import logSession from '../../store/logSession'
import Style from './Shell.module.scss'
import { serialTail } from '../appshell/nav'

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
  const boundId = device?.id || null
  const [height, setHeight] = useState(260)
  const [localKeyword, setLocalKeyword] = useState(logSession.keyword)
  const dragging = useRef(false)
  const listRef = useRef<HTMLDivElement>(null)
  const logcatIdRef = useRef<string | null>(null)

  useEffect(() => {
    logSession.bindDevice(boundId)
  }, [boundId])

  useEffect(() => {
    setLocalKeyword(logSession.keyword)
  }, [logSession.keyword])

  useEffect(() => {
    let cancelled = false
    async function open() {
      if (!boundId) return
      if (logcatIdRef.current) {
        try {
          await main.closeLogcat(logcatIdRef.current)
        } catch {
          /* ignore */
        }
        logcatIdRef.current = null
      }
      try {
        const id = await main.openLogcat(boundId, logSession.source)
        if (cancelled) {
          await main.closeLogcat(id)
          return
        }
        logcatIdRef.current = id
        logSession.logcatId = id
      } catch (err) {
        console.error('ShellLogDock openLogcat failed', err)
      }
    }
    open()
    return () => {
      cancelled = true
      const id = logcatIdRef.current
      logcatIdRef.current = null
      if (id) {
        main.closeLogcat(id).catch(() => undefined)
      }
    }
  }, [boundId, logSession.source])

  useEffect(() => {
    function onEntry(id: string, entries: any[]) {
      if (!logcatIdRef.current || id !== logcatIdRef.current) return
      if (logSession.paused) return
      logSession.append(entries)
    }
    const off = main.on('logcatEntries', onEntry)
    return off
  }, [])

  useEffect(() => {
    if (!logSession.follow || !listRef.current) return
    listRef.current.scrollTop = listRef.current.scrollHeight
  }, [logSession.entries.length, logSession.follow])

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
    const kw = logSession.keyword
    const pri = logSession.priority
    return logSession.entries.filter((e) => {
      if ((e.priority || 0) < pri) return false
      const msg = String(e.message || '')
      const tag = String(e.tag || '')
      return matchKeyword(msg + ' ' + tag, kw)
    })
  }, [logSession.entries, logSession.keyword, logSession.priority])

  return (
    <div className={Style.logDock} style={{ height }} data-testid="shell-log-dock">
      <div
        className={Style.logDockResize}
        onMouseDown={() => {
          dragging.current = true
        }}
      />
      <div className={Style.logDockHeader}>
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
        <span className={Style.dockMeta}>
          {device
            ? device.name + ' ' + serialTail(device.serialno || device.id)
            : t('deviceNotConnected')}
        </span>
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
        >
          {t('logcat')}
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
          title={t('dualDebug')}
          onClick={() => store.setShellDualDebug(false)}
        >
          <span className="icon-collapse" aria-hidden="true" />
        </button>
      </div>
      <div className={Style.logDockTableHead} aria-hidden>
        <span>时间</span>
        <span>级别</span>
        <span>来源</span>
        <span>消息</span>
      </div>
      <div className={Style.logDockBody} ref={listRef}>
        {!device && (
          <div className={Style.logDockEmpty}>{t('deviceNotConnected')}</div>
        )}
        {device && visible.length === 0 && (
          <div className={Style.logDockEmpty}>
            等待日志…连接设备后将显示实时条目
          </div>
        )}
        {visible.map((e, i) => {
          const pri = priorityLabel(e.priority as number | undefined)
          const src =
            logSession.source === 'kernel'
              ? 'kernel'
              : String(e.tag || e.package || 'logcat')
          return (
            <div
              key={String(e.id || i) + String(e.date || '')}
              className={Style.logLine}
              data-priority={pri}
            >
              <span className={Style.logTime}>{formatTime(e.date)}</span>
              <span className={Style.logPri}>{pri}</span>
              <span className={Style.logSrc} title={src}>
                {src}
              </span>
              <span className={Style.logMsg}>
                {highlight(String(e.message || ''), logSession.keyword)}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
})
