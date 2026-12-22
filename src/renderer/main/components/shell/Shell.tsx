import { observer } from 'mobx-react-lite'
import Term from './Term'
import type { ShellStatus } from './Term'
import CommandDrawer from './CommandDrawer'
import ShellCommandPalette from './ShellCommandPalette'
import { isShellCommand } from './commands'
import {
  SHELL_FAVORITES_DOMAIN,
  SHELL_HISTORY_DOMAIN,
} from 'common/config/types'
import { loadShellDocument, saveShellDocument } from '../../lib/shellStore'
import { Columns2, Maximize2, Minimize2, X } from 'lucide-react'
import { t } from 'common/util'
import store from '../../store'
import Style from './Shell.module.scss'
import className from 'licia/className'
import { Fragment, useEffect, useRef, useState } from 'react'
import uuid from 'licia/uuid'
import map from 'licia/map'
import filter from 'licia/filter'
import find from 'licia/find'
import { Terminal } from '@xterm/xterm'
import { notify } from 'share/renderer/lib/util'
import LunaModal from 'luna-modal'
import contextMenu from 'share/renderer/lib/contextMenu'
import { IUnlockRemountResult, IUnlockRemountStep } from 'common/types'
import {
  DEFAULT_MTK_PATHS,
  DEFAULT_UNISOC_PATHS,
  migrateLogExportConfig,
  platformLabel,
  resolvePlatform,
  selectLogPath,
} from 'common/logexport'
import type {
  DetectedPlatform,
  ILogExportConfig,
  ILogPathConfig,
  LogPlatform,
} from 'common/logexport'
import type {
  ILogExportProgress,
  ILogExportResult,
  ILogPathValidity,
} from 'common/types'
import LogExportPanel from './LogExportPanel'
import ShellLogDock from './ShellLogDock'
import logSession from '../../store/logSession'

const HISTORY_LIMIT = 50
const COMMAND_DRAWER_ID = 'shell-command-drawer'
const LOG_EXPORT_CONFIG_STORAGE_KEY = 'aya.shell.logExportConfig'
const LEGACY_MTK_LOG_KEYS = {
  source: 'aya.shell.mtkLogSource',
  source2: 'aya.shell.mtkLogSource2',
  active: 'aya.shell.mtkLogActive',
  outputDir: 'aya.shell.mtkLogOutputDir',
}
const WIFI_STORAGE_KEY = 'aya.shell.wifi'
const MIN_PANE_RATIO = 0.2
const MAX_PANE_RATIO = 0.8
const MAX_PANES_PER_SHELL = 2

// 单个终端窗格：持有独立的 xterm 实例、会话 id 和输入接口。
interface IShellPane {
  id: string
  name: string
  sessionId: string
  terminal?: Terminal
  setInput?: (value: string) => void
  initialCwd?: string
}

// 终端分组（对应顶部标签页）；第一版最多包含左右两个独立会话窗格。
interface IShell {
  id: string
  name: string
  panes: IShellPane[]
  activePaneId: string
  /** 左右分屏时左侧窗格的宽度占比。 */
  ratio: number
  /** 当前临时最大化的窗格；为空表示正常显示分屏。 */
  maximizedPaneId: string | null
}

function canSplitPane(connected: boolean, shell: IShell) {
  return connected && shell.panes.length < MAX_PANES_PER_SHELL
}

export default observer(function Shell() {
  const [shells, setShells] = useState<Array<IShell>>([])
  const [commandPaletteVisible, setCommandPaletteVisible] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [selectedShellId, setSelectedShellId] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [favorites, setFavorites] = useState<string[]>([])
  const [historyLoaded, setHistoryLoaded] = useState(false)
  const [statuses, setStatuses] = useState<Partial<Record<string, ShellStatus>>>({})
  const drawerSearchRef = useRef<HTMLInputElement>(null)
  const focusDrawerSearch = useRef(false)
  const [logConfig, setLogConfig] = useState(loadLogConfig)
  const [detected, setDetected] = useState<DetectedPlatform>('unknown')
  const [detectedKeyword, setDetectedKeyword] = useState<string | null>(null)
  const [pathValidity, setPathValidity] = useState<ILogPathValidity[]>([])
  const [logExporting, setLogExporting] = useState(false)
  const [, setLogExportStatus] = useState('')
  const [logExportResult, setLogExportResult] =
    useState<ILogExportResult | null>(null)
  const [logPanelVisible, setLogPanelVisible] = useState(false)
  const [wifi, setWifi] = useState<IWifiConfig>(loadWifi)
  const [runningScript, setRunningScript] = useState('')
  const [unlockRemountVisible, setUnlockRemountVisible] = useState(false)
  const [unlockRunningStep, setUnlockRunningStep] =
    useState<IUnlockRemountStep | null>(null)
  const [unlockConfirmed, setUnlockConfirmed] = useState(false)
  const [unlockLogs, setUnlockLogs] = useState<string[]>([])
  const [unlockAutoRunning, setUnlockAutoRunning] = useState(false)
  const [unlockPausedMessage, setUnlockPausedMessage] = useState('')
  const [unlockResumeIndex, setUnlockResumeIndex] = useState(0)
  const [unlockCurrentStep, setUnlockCurrentStep] = useState('')
  const [unlockStepStatus, setUnlockStepStatus] = useState<
    Record<string, IUnlockFlowStatus>
  >({})
  const shellNumRef = useRef(1)
  const paneNumRef = useRef(1)
  const { device } = store
  // 与其他模块共用同一个“可用设备”判断，避免离线标记与 device.type 不一致。
  const connected = !!store.connectedDeviceId
  const selectedShell = find(
    shells,
    (shell) => shell.id === selectedShellId
  )
  const activePane = selectedShell
    ? find(
        selectedShell.panes,
        (pane) => pane.id === selectedShell.activePaneId
      ) || selectedShell.panes[0]
    : undefined

  const platform = resolvePlatform(logConfig, detected)
  const pathConfig: ILogPathConfig | null =
    platform === 'unknown' ? null : logConfig.platforms[platform]
  const validityByPath: Record<string, boolean> = {}
  for (const item of pathValidity) {
    validityByPath[item.path] = item.exists && item.readable
  }
  const effectiveLogPath = pathConfig
    ? selectLogPath(pathConfig, validityByPath)
    : null
  useEffect(() => {
    let cancelled = false
    Promise.all([
      loadShellDocument(SHELL_HISTORY_DOMAIN),
      loadShellDocument(SHELL_FAVORITES_DOMAIN),
    ]).then(([historyDoc, favoritesDoc]) => {
      if (cancelled) {
        return
      }
      setHistory(historyDoc.data)
      setFavorites(favoritesDoc.data)
      setHistoryLoaded(true)
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!historyLoaded) {
      return
    }
    void saveShellDocument({
      domain: SHELL_HISTORY_DOMAIN,
      id: SHELL_HISTORY_DOMAIN,
      updatedAt: Date.now(),
      deleted: false,
      data: history,
    })
  }, [history, historyLoaded])

  useEffect(() => {
    if (!historyLoaded) {
      return
    }
    void saveShellDocument({
      domain: SHELL_FAVORITES_DOMAIN,
      id: SHELL_FAVORITES_DOMAIN,
      updatedAt: Date.now(),
      deleted: false,
      data: favorites,
    })
  }, [favorites, historyLoaded])

  useEffect(() => {
    let tries = 0
    let timer: number | undefined
    const applyPendingFill = () => {
      try {
        const pending = sessionStorage.getItem('aya.v2.pendingShellFill')
        if (!pending) return
        if (!activePane?.setInput) {
          if (tries++ < 40) timer = window.setTimeout(applyPendingFill, 50)
          return
        }
        activePane.setInput(pending)
        sessionStorage.removeItem('aya.v2.pendingShellFill')
      } catch {
        /* ignore */
      }
    }
    applyPendingFill()
    const onFill = () => {
      tries = 0
      applyPendingFill()
    }
    window.addEventListener('aya-pending-shell-fill', onFill)
    return () => {
      if (timer) window.clearTimeout(timer)
      window.removeEventListener('aya-pending-shell-fill', onFill)
    }
  }, [activePane, shells])

  useEffect(() => {
    try {
      if (sessionStorage.getItem('aya.v2.capture.openCommandDrawer') === '1') {
        sessionStorage.removeItem('aya.v2.capture.openCommandDrawer')
        setDrawerOpen(true)
        store.setShellDualDebug(true)
      }
    } catch {
      /* ignore */
    }
  }, [])

  useEffect(() => {
    try {
      if (sessionStorage.getItem('aya.v2.openLogExport') === '1') {
        sessionStorage.removeItem('aya.v2.openLogExport')
        setLogPanelVisible(true)
        if (store.device?.id) logSession.openExportDrawer(store.device.id)
      }
    } catch {
      /* ignore */
    }
  }, [])


  // Logs drawer clicked 开始导出 / 重试 while this panel is already mounted.
  const handledRunRequest = useRef(logSession.exportRunRequest)
  useEffect(() => {
    if (logSession.exportRunRequest === handledRunRequest.current) return
    handledRunRequest.current = logSession.exportRunRequest
    try {
      sessionStorage.removeItem('aya.v2.runLogExport')
    } catch {
      /* ignore */
    }
    void runLogExport()
  }, [logSession.exportRunRequest])

  // Same request when this panel mounts after the click.
  useEffect(() => {
    if (!device || platform === 'unknown' || !pathConfig || logExporting) return
    try {
      if (sessionStorage.getItem('aya.v2.runLogExport') === '1') {
        sessionStorage.removeItem('aya.v2.runLogExport')
        void runLogExport()
      }
    } catch {
      /* ignore */
    }
  }, [device?.id, platform, pathConfig])

  useEffect(() => {
    if (logSession.exportDrawerOpen && !logPanelVisible) {
      setLogPanelVisible(true)
    }
  }, [logSession.exportDrawerOpen])

  useEffect(() => {
    if (!drawerOpen || !focusDrawerSearch.current) {
      return
    }
    focusDrawerSearch.current = false
    drawerSearchRef.current?.focus()
  }, [drawerOpen])

  useEffect(() => {
    if (store.panel !== 'shell' || unlockRemountVisible) return

    function onKeyDown(event: KeyboardEvent) {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        !event.altKey &&
        !event.isComposing &&
        event.code === 'KeyP'
      ) {
        event.preventDefault()
        event.stopPropagation()
        setCommandPaletteVisible(true)
        return
      }
      // 与 VS Code 一致：Ctrl+Shift+5 在当前分屏组右侧拆分终端。
      if (
        (event.ctrlKey || event.metaKey) &&
        event.shiftKey &&
        !event.altKey &&
        !event.isComposing &&
        event.code === 'Digit5'
      ) {
        event.preventDefault()
        event.stopPropagation()
        splitShell()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [store.panel, unlockRemountVisible, selectedShellId, shells, statuses, connected])

  useEffect(() => add(), [])

  // Re-detect the chip platform whenever the selected device changes.
  useEffect(() => {
    if (!device) {
      setDetected('unknown')
      setDetectedKeyword(null)
      return
    }
    let cancelled = false
    main
      .detectPlatform(device.id)
      .then((match) => {
        if (!cancelled) {
          setDetected(match.platform)
          setDetectedKeyword(match.keyword)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDetected('unknown')
          setDetectedKeyword(null)
          notify('平台识别失败，已按未知平台处理，可在管理面板手动选择', {
            icon: 'info',
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [device?.id])

  // Re-probe the current platform's candidate paths, discovering the real log
  // directory on the device and adopting any valid discovered path.
  useEffect(() => {
    if (!device || platform === 'unknown' || !pathConfig) {
      setPathValidity([])
      return
    }
    const target = platform
    let cancelled = false
    collectLogValidity(device.id, target)
      .then((result) => {
        if (cancelled) {
          return
        }
        setPathValidity(result.validity)
        const adopt = result.discovered.filter(
          (path) =>
            !pathConfig.paths.includes(path) &&
            result.validity.some(
              (item) => item.path === path && item.exists && item.readable
            )
        )
        if (adopt.length) {
          updateLogPathConfig(target, (pc) => ({
            ...pc,
            paths: [...pc.paths, ...adopt],
            selected: pc.selected ?? adopt[0],
          }))
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPathValidity([])
        }
      })
    return () => {
      cancelled = true
    }
  }, [device?.id, platform, pathConfig?.paths.join('|')])

  // Surface export progress pushed from the main process.
  useEffect(() => {
    const off = main.on('logExportProgress', (progress: ILogExportProgress) => {
      setLogExportStatus(progress.message)
    })
    return () => {
      off()
    }
  }, [])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (unlockRemountVisible && unlockPausedMessage && e.key === 'Enter') {
        e.preventDefault()
        continueUnlockAuto()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [unlockRemountVisible, unlockPausedMessage, unlockResumeIndex, device])

  // 创建一个独立终端窗格（对应一个独立 PTY 会话）。
  function createPane(initialCwd?: string): IShellPane {
    const number = paneNumRef.current++
    return {
      id: uuid(),
      name: `Shell ${number}`,
      sessionId: '',
      initialCwd,
    }
  }

  // 创建一个新的终端分组（顶部标签页），默认包含一个窗格。
  function createShell(): IShell {
    const number = shellNumRef.current++
    const pane = createPane()
    return {
      id: uuid(),
      name:
        number === 1
          ? t('shellChrome.session')
          : `${t('shellChrome.session')} ${number}`,
      panes: [pane],
      activePaneId: pane.id,
      ratio: 0.5,
      maximizedPaneId: null,
    }
  }

  // “+”按钮：新建一个独立终端分组，而不是拆分已有分组。
  function add() {
    const shell = createShell()
    setShells((existing) => [...existing, shell])
    setSelectedShellId(shell.id)
  }

  // 左右分屏：在当前分组右侧创建新 Shell，新窗格继承当前设备与工作目录。
  function splitShell(shellId?: string) {
    const targetId = shellId || selectedShellId
    const target = find(shells, (shell) => shell.id === targetId)
    if (
      !connected ||
      !target ||
      target.panes.length >= MAX_PANES_PER_SHELL
    ) {
      return
    }
    const sourcePane =
      find(target.panes, (pane) => pane.id === target.activePaneId) ||
      target.panes[0]
    const sourceCwd = sourcePane ? statuses[sourcePane.id]?.cwd : undefined
    const pane = createPane(
      sourceCwd && sourceCwd !== '/' ? sourceCwd : undefined
    )
    setShells((existing) =>
      existing.map((shell) =>
        shell.id === targetId
          ? {
              ...shell,
              panes: [...shell.panes, pane],
              activePaneId: pane.id,
              ratio: 0.5,
              maximizedPaneId: null,
            }
          : shell
      )
    )
    setSelectedShellId(targetId)
  }

  // 关闭整个终端分组（顶部标签页）；至少保留一个分组。
  function closeShell(id: string) {
    if (shells.length <= 1) {
      return
    }
    const closedShell = find(shells, (shell) => shell.id === id)
    if (!closedShell) {
      return
    }
    const closedIdx = shells.findIndex((shell) => shell.id === id)
    const newShells = filter(shells, (shell) => shell.id !== id)
    setShells(newShells)
    setStatuses((previous) => {
      const next = { ...previous }
      for (const pane of closedShell.panes) {
        delete next[pane.id]
      }
      return next
    })
    if (closedShell.id === selectedShellId) {
      const nextIdx = Math.min(closedIdx, newShells.length - 1)
      setSelectedShellId(newShells[nextIdx].id)
    }
  }

  // 关闭单个窗格；只销毁该窗格自己的 PTY 会话，不影响其他窗格。
  function closePane(shellId: string, paneId: string) {
    const shell = find(shells, (item) => item.id === shellId)
    if (!shell) {
      return
    }
    if (shell.panes.length <= 1) {
      closeShell(shellId)
      return
    }
    const remaining = filter(shell.panes, (pane) => pane.id !== paneId)
    const nextActiveId =
      shell.activePaneId === paneId ? remaining[0].id : shell.activePaneId
    setShells(
      shells.map((item) =>
        item.id === shellId
          ? {
              ...item,
              panes: remaining,
              activePaneId: nextActiveId,
              maximizedPaneId:
                item.maximizedPaneId === paneId ? null : item.maximizedPaneId,
              ratio: 0.5,
            }
          : item
      )
    )
    setStatuses((previous) => {
      const next = { ...previous }
      delete next[paneId]
      return next
    })
  }

  // 切换当前活动窗格（决定命令面板、复制输出等操作作用到哪个 Shell）。
  function activatePane(shellId: string, paneId: string) {
    if (selectedShellId !== shellId) {
      setSelectedShellId(shellId)
    }
    const shell = find(shells, (item) => item.id === shellId)
    if (!shell || shell.activePaneId === paneId) {
      return
    }
    setShells(
      shells.map((item) =>
        item.id === shellId ? { ...item, activePaneId: paneId } : item
      )
    )
  }

  // 最大化/还原当前窗格；隐藏的窗格保持挂载，因此会话和滚动缓存不丢失。
  function toggleMaximize(shellId: string, paneId: string) {
    setShells(
      shells.map((item) =>
        item.id === shellId
          ? {
              ...item,
              activePaneId: paneId,
              maximizedPaneId:
                item.maximizedPaneId === paneId ? null : paneId,
            }
          : item
      )
    )
  }

  function moveShell(shellId: string, offset: -1 | 1) {
    setShells((current) => {
      const idx = current.findIndex((shell) => shell.id === shellId)
      const target = idx + offset
      if (idx < 0 || target < 0 || target >= current.length) {
        return current
      }
      const next = [...current]
      ;[next[idx], next[target]] = [next[target], next[idx]]
      return next
    })
  }

  async function renameShell(shellId: string) {
    const shell = find(shells, (item) => item.id === shellId)
    if (!shell) {
      return
    }
    const name = await LunaModal.prompt(t('renameTerminal'), shell.name)
    if (!name || !name.trim()) {
      return
    }
    setShells(
      shells.map((item) =>
        item.id === shellId ? { ...item, name: name.trim() } : item
      )
    )
  }

  // 顶部终端标签右键菜单：拆分、重命名、移动、关闭。
  function openTabContextMenu(e: React.MouseEvent, shell: IShell) {
    e.preventDefault()
    setSelectedShellId(shell.id)
    const idx = shells.findIndex((item) => item.id === shell.id)
    contextMenu({ clientX: e.clientX, clientY: e.clientY }, [
      {
        label: t('splitRight'),
        enabled: connected && shell.panes.length < MAX_PANES_PER_SHELL,
        click: () => splitShell(shell.id),
      },
      {
        label: t('rename'),
        click: () => void renameShell(shell.id),
      },
      {
        label: t('moveTerminalLeft'),
        enabled: idx > 0,
        click: () => moveShell(shell.id, -1),
      },
      {
        label: t('moveTerminalRight'),
        enabled: idx < shells.length - 1,
        click: () => moveShell(shell.id, 1),
      },
      { type: 'separator' },
      {
        label: t('closeTerminal'),
        enabled: shells.length > 1,
        click: () => closeShell(shell.id),
      },
    ])
  }

  // 拖动左右分屏分隔线调整两个窗格的宽度比例。
  function startResize(e: React.PointerEvent<HTMLDivElement>, shellId: string) {
    const container = e.currentTarget.parentElement
    if (!container) {
      return
    }
    e.preventDefault()
    const rect = container.getBoundingClientRect()
    const prevCursor = document.body.style.cursor
    const prevUserSelect = document.body.style.userSelect
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    const onMove = (ev: PointerEvent) => {
      const next = Math.min(
        MAX_PANE_RATIO,
        Math.max(MIN_PANE_RATIO, (ev.clientX - rect.left) / rect.width)
      )
      setShells((current) =>
        current.map((shell) =>
          shell.id === shellId ? { ...shell, ratio: next } : shell
        )
      )
    }
    const onUp = () => {
      document.body.style.cursor = prevCursor
      document.body.style.userSelect = prevUserSelect
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const tabItems = map(shells, (shell) => {
    const selected = selectedShellId === shell.id
    const canSplit =
      connected && shell.panes.length < MAX_PANES_PER_SHELL
    return (
      <div
        key={shell.id}
        role="tab"
        aria-selected={selected}
        tabIndex={0}
        className={className(Style.tabItem, {
          [Style.tabItemSelected]: selected,
        })}
        title={shell.name}
        onClick={() => setSelectedShellId(shell.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setSelectedShellId(shell.id)
          }
        }}
        onContextMenu={(e) => openTabContextMenu(e, shell)}
      >
        <span className={Style.tabTitle}>{shell.name}</span>
        <button
          type="button"
          className={className(Style.tabAction, Style.tabSplitButton)}
          title={
            canSplit
              ? `${t('splitRight')} (Ctrl+Shift+5)`
              : t('splitLimit')
          }
          aria-label={t('splitRight')}
          disabled={!canSplit}
          onClick={(e) => {
            e.stopPropagation()
            splitShell(shell.id)
          }}
        >
          <Columns2 size={13} />
        </button>
        {shells.length > 1 && (
          <button
            type="button"
            className={Style.tabAction}
            title={t('closeTerminal')}
            aria-label={t('closeTerminal')}
            onClick={(e) => {
              e.stopPropagation()
              closeShell(shell.id)
            }}
          >
            <X size={13} />
          </button>
        )}
      </div>
    )
  })

  // 每个分组渲染自己的窗格布局；非当前分组仅隐藏不卸载，保证会话常驻。
  const termViews = map(shells, (shell) => {
    const groupSelected = selectedShellId === shell.id
    const isSplit =
      shell.panes.length === 2 && shell.maximizedPaneId === null
    return (
      <div
        key={shell.id}
        className={Style.paneGroup}
        style={{ display: groupSelected ? 'flex' : 'none' }}
      >
        {shell.panes.map((pane, index) => {
          const hiddenByMax =
            !!shell.maximizedPaneId && shell.maximizedPaneId !== pane.id
          const paneActive = shell.activePaneId === pane.id
          const paneVisible =
            groupSelected && !hiddenByMax && store.panel === 'shell'
          const paneStatus = statuses[pane.id]
          const paneFlex = isSplit
            ? index === 0
              ? shell.ratio
              : 1 - shell.ratio
            : 1
          return (
            <Fragment key={pane.id}>
              {index > 0 && isSplit && (
                <div
                  className={Style.paneDivider}
                  role="separator"
                  aria-orientation="vertical"
                  title={t('resizeSplit')}
                  onPointerDown={(e) => startResize(e, shell.id)}
                  onDoubleClick={() => {
                    setShells((current) =>
                      current.map((item) =>
                        item.id === shell.id ? { ...item, ratio: 0.5 } : item
                      )
                    )
                  }}
                />
              )}
              <div
                className={className(Style.pane, {
                  [Style.paneActive]: paneActive,
                })}
                style={{
                  display: hiddenByMax ? 'none' : 'flex',
                  flex: `${paneFlex} 1 0%`,
                }}
                onMouseDown={() => activatePane(shell.id, pane.id)}
                onFocusCapture={() => activatePane(shell.id, pane.id)}
              >
                <div className={Style.paneHeader}>
                  <span className={Style.paneTitle}>{pane.name}</span>
                  <span
                    className={className(Style.paneStatus, {
                      [Style.paneStatusOnline]: connected,
                    })}
                  >
                    {connected
                      ? t('terminalConnected')
                      : t('terminalDisconnected')}
                  </span>
                  {connected && (
                    <span className={Style.paneMeta}>
                      {(device?.name || device?.id || '') +
                        ' · ' +
                        (paneStatus
                          ? paneStatus.root
                            ? 'root'
                            : 'shell'
                          : t('terminalConnecting'))}
                    </span>
                  )}
                  <div className={Style.paneActions}>
                    <button
                      type="button"
                      className={Style.paneAction}
                      title={
                        canSplitPane(connected, shell)
                          ? `${t('splitRight')} (Ctrl+Shift+5)`
                          : t('splitLimit')
                      }
                      aria-label={t('splitRight')}
                      disabled={!canSplitPane(connected, shell)}
                      onClick={(e) => {
                        e.stopPropagation()
                        splitShell(shell.id)
                      }}
                    >
                      <Columns2 size={13} />
                    </button>
                    {shell.panes.length > 1 && (
                      <button
                        type="button"
                        className={Style.paneAction}
                        title={
                          shell.maximizedPaneId === pane.id
                            ? t('restorePane')
                            : t('maximizePane')
                        }
                        aria-label={
                          shell.maximizedPaneId === pane.id
                            ? t('restorePane')
                            : t('maximizePane')
                        }
                        onClick={(e) => {
                          e.stopPropagation()
                          toggleMaximize(shell.id, pane.id)
                        }}
                      >
                        {shell.maximizedPaneId === pane.id ? (
                          <Minimize2 size={13} />
                        ) : (
                          <Maximize2 size={13} />
                        )}
                      </button>
                    )}
                    {(shell.panes.length > 1 || shells.length > 1) && (
                      <button
                        type="button"
                        className={Style.paneAction}
                        title={t('closePane')}
                        aria-label={t('closePane')}
                        onClick={(e) => {
                          e.stopPropagation()
                          closePane(shell.id, pane.id)
                        }}
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                </div>
                <div className={Style.paneBody}>
                  <Term
                    history={history}
                    focused={paneVisible && paneActive}
                    initialCwd={pane.initialCwd}
                    onSessionIdChange={(id) => {
                      pane.sessionId = id
                    }}
                    onCreate={(terminal) => {
                      pane.terminal = terminal
                    }}
                    onCreateInputSetter={(setter) => {
                      pane.setInput = setter
                    }}
                    onOpenCommandPalette={() => {
                      setCommandPaletteVisible(true)
                    }}
                    onCommand={addHistory}
                    onStatus={(status) =>
                      setStatuses((previous) => ({
                        ...previous,
                        [pane.id]: status,
                      }))
                    }
                    visible={paneVisible}
                  />
                </div>
              </div>
            </Fragment>
          )
        })}
      </div>
    )
  })

  function addHistory(command: string) {
    if (isShellCommand(command)) {
      setHistory((items) => [command, ...items.filter((item) => item !== command)].slice(0, HISTORY_LIMIT))
    }
  }

  function closePalette() {
    setCommandPaletteVisible(false)
    requestAnimationFrame(() => activePane?.terminal?.focus())
  }

  function fillShellCommand(command: string) {
    if (!activePane?.setInput) {
      notify(t('deviceNotConnected'), { icon: 'error' })
      return
    }
    activePane.setInput(command)
  }

  function runShellCommand(command: string) {
    if (!activePane?.sessionId || !activePane.setInput) {
      notify(t('deviceNotConnected'), { icon: 'error' })
      return
    }
    const trimmed = command.trim()
    if (!trimmed) return
    activePane.setInput(trimmed)
    main.writeShell(activePane.sessionId, '\r')
  }

  function copyShellCommand(command: string) {
    void preload.writeClipboardText(command).then((ok: boolean) => {
      notify(t(ok ? 'shellHistory.copied' : 'shellHistory.copyFailed'), {
        icon: ok ? 'success' : 'error',
      })
    })
  }

  function toggleFavoriteCommand(command: string) {
    const cmd = command.trim()
    if (!cmd) return
    setFavorites((items) =>
      items.includes(cmd) ? items.filter((x) => x !== cmd) : [cmd, ...items].slice(0, 50)
    )
  }


  function selectPaletteCommand(command: string) {
    if (!activePane?.sessionId || !activePane.setInput) {
      notify(t('deviceNotConnected'), { icon: 'error' })
      return
    }
    activePane.setInput(command)
    closePalette()
  }

  async function runScript(script: IShellScript) {
    if (!device || runningScript) {
      return
    }
    setRunningScript(script.id)
    try {
      if (script.action === 'unlockRemount') {
        setUnlockRemountVisible(true)
      } else if (script.action === 'connectWifi') {
        const config = wifi.ssid ? wifi : await promptWifiConfig()
        if (!config?.ssid) {
          return
        }
        notify(`检测WiFi状态: ${config.ssid}`, { icon: 'info' })
        const result = await main.connectWifi(
          device.id,
          config.ssid,
          config.password
        )
        notify(
          result.wasEnabled
            ? `检测到WiFi已开启，连接完成: ${config.ssid}`
            : `检测到WiFi已关闭，已开启并连接: ${config.ssid}`,
          {
            icon: 'success',
          }
        )
      } else {
        await main.runAdbScript(device.id, script.commands!)
        notify(`${script.title} completed`, { icon: 'success' })
      }
      activePane?.terminal?.focus()
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      notify(`${script.title} failed: ${message}`, { icon: 'error' })
    } finally {
      setRunningScript('')
    }
  }

  const unlockStepButtons = map(getUnlockRemountSteps(), (step) => {
    const running = unlockRunningStep === step.id
    const disabled =
      !device ||
      unlockAutoRunning ||
      !!unlockRunningStep ||
      ((step.id === 'flashingUnlock' || step.id === 'oemUnlock') &&
        !unlockConfirmed)
    return (
      <button
        key={step.id}
        className={Style.unlockStepButton}
        disabled={disabled}
        title={step.description}
        onClick={() => runUnlockRemountStep(step.id)}
      >
        {running ? '\u6267\u884c\u4e2d...' : step.title}
      </button>
    )
  })

  async function runUnlockRemountCheck() {
    if (!device || unlockRunningStep) {
      return
    }
    setUnlockRunningStep('checkAdb')
    appendUnlockLog('\n[CHECK] \u68c0\u67e5 ADB / Fastboot \u73af\u5883')
    try {
      const env = await main.checkUnlockRemountEnv(device.id)
      appendUnlockLog(
        [
          `adb: ${env.adbPath}`,
          `adb state: ${env.adbReady ? env.adbState || 'ready' : 'failed'}`,
          `fastboot: ${env.fastbootPath}`,
          `fastboot: ${env.fastbootReady ? 'ready' : 'failed'}`,
          `sys.oem_unlock_allowed: ${env.oemUnlockAllowed || '-'}`,
          `fastboot devices: ${
            env.fastbootDevices.length ? env.fastbootDevices.join(', ') : '-'
          }`,
        ].join('\n')
      )
    } catch (err) {
      appendUnlockLog(formatUnlockError(err))
    } finally {
      setUnlockRunningStep(null)
    }
  }

  async function startUnlockAuto() {
    if (!device || unlockAutoRunning || unlockRunningStep) {
      return
    }
    setUnlockLogs([])
    setUnlockStepStatus({})
    setUnlockPausedMessage('')
    setUnlockResumeIndex(0)
    await runUnlockAuto(0)
  }

  function continueUnlockAuto() {
    if (!device || unlockAutoRunning || !unlockPausedMessage) {
      return
    }
    const index = unlockResumeIndex
    setUnlockPausedMessage('')
    setTimeout(() => runUnlockAuto(index), 0)
  }

  async function runUnlockAuto(startIndex: number) {
    if (!device) {
      return
    }

    const flow = getUnlockAutoFlow()
    setUnlockAutoRunning(true)
    try {
      for (let i = startIndex; i < flow.length; i++) {
        const item = flow[i]
        setUnlockCurrentStep(item.title)

        if (item.kind === 'pause') {
          setUnlockStepStatus((status) => ({
            ...status,
            [item.id]: 'paused',
          }))
          setUnlockPausedMessage(item.message || '')
          setUnlockResumeIndex(i + 1)
          appendUnlockLog(`\n[PAUSE] ${item.title}\n${item.message || ''}`)
          return
        }

        setUnlockStepStatus((status) => ({
          ...status,
          [item.id]: 'running',
        }))
        appendUnlockLog(`\n[AUTO] ${item.title}`)

        let result: IUnlockRemountResult
        if (item.kind === 'check') {
          result = await checkUnlockAutoEnv(item.id)
        } else if (item.kind === 'unlock') {
          if (!unlockConfirmed) {
            setUnlockStepStatus((status) => ({
              ...status,
              [item.id]: 'paused',
            }))
            setUnlockPausedMessage(
              '\u8bf7\u5148\u52fe\u9009\u98ce\u9669\u786e\u8ba4\uff0c\u7136\u540e\u6309 Enter \u6216\u70b9\u51fb\u7ee7\u7eed\u3002'
            )
            setUnlockResumeIndex(i)
            return
          }
          result = await runUnlockCommandWithFallback()
        } else if (item.kind === 'remount') {
          result = await runRemountWithFallback()
        } else {
          result = await main.runUnlockRemountStep(device.id, item.step!)
        }

        appendUnlockResult(result)
        setUnlockStepStatus((status) => ({
          ...status,
          [item.id]: result.success ? 'success' : 'failed',
        }))
        if (!result.success) {
          notify(`${item.title} failed`, { icon: 'error' })
          return
        }
      }

      setUnlockCurrentStep('\u5168\u90e8\u5b8c\u6210')
      appendUnlockLog('\n[DONE] \u89e3\u9501 Remount \u6d41\u7a0b\u5df2\u5b8c\u6210')
      notify('\u89e3\u9501Remount\u6d41\u7a0b\u5b8c\u6210', {
        icon: 'success',
      })
    } catch (err) {
      appendUnlockLog(formatUnlockError(err))
      notify('\u81ea\u52a8\u6d41\u7a0b\u5931\u8d25', { icon: 'error' })
    } finally {
      setUnlockAutoRunning(false)
      setUnlockRunningStep(null)
    }
  }

  async function checkUnlockAutoEnv(id: string): Promise<IUnlockRemountResult> {
    if (!device) {
      return failedUnlockResult('No device')
    }
    const env = await main.checkUnlockRemountEnv(device.id)
    appendUnlockLog(
      [
        `adb: ${env.adbPath}`,
        `adb state: ${env.adbReady ? env.adbState || 'ready' : 'failed'}`,
        `fastboot: ${env.fastbootPath}`,
        `fastboot: ${env.fastbootReady ? 'ready' : 'failed'}`,
        `sys.oem_unlock_allowed: ${env.oemUnlockAllowed || '-'}`,
        `fastboot devices: ${
          env.fastbootDevices.length ? env.fastbootDevices.join(', ') : '-'
        }`,
      ].join('\n')
    )

    if (!env.adbReady) {
      return failedUnlockResult('ADB device is not ready')
    }
    if (!env.fastbootReady) {
      return failedUnlockResult('Fastboot is not available')
    }

    setUnlockStepStatus((status) => ({
      ...status,
      [id]: 'success',
    }))
    return {
      success: true,
      stdout: '',
      stderr: '',
      code: 0,
      message: 'OK',
    }
  }

  async function runUnlockCommandWithFallback() {
    if (!device) {
      return failedUnlockResult('No device')
    }
    const flashing = await main.runUnlockRemountStep(
      device.id,
      'flashingUnlock'
    )
    if (flashing.success) {
      return flashing
    }

    const fallbackMessage =
      '\n[FALLBACK] fastboot flashing unlock \u5931\u8d25\uff0c\u5c1d\u8bd5 fastboot oem unlock\n'
    const oem = await main.runUnlockRemountStep(device.id, 'oemUnlock')
    return {
      ...oem,
      stdout: `${flashing.stdout}${fallbackMessage}${oem.stdout}`,
      stderr: `${flashing.stderr}${oem.stderr}`,
    }
  }

  async function runRemountWithFallback() {
    if (!device) {
      return failedUnlockResult('No device')
    }
    const remount = await main.runUnlockRemountStep(device.id, 'remount')
    if (remount.success) {
      return remount
    }

    const fallbackMessage =
      '\n[FALLBACK] adb remount \u5931\u8d25\uff0c\u5c1d\u8bd5 disable-verity + reboot + remount\n'
    const disableVerity = await main.runUnlockRemountStep(
      device.id,
      'disableVerityRemount'
    )
    return {
      ...disableVerity,
      stdout: `${remount.stdout}${fallbackMessage}${disableVerity.stdout}`,
      stderr: `${remount.stderr}${disableVerity.stderr}`,
    }
  }

  function failedUnlockResult(message: string): IUnlockRemountResult {
    return {
      success: false,
      stdout: '',
      stderr: message,
      code: 1,
      message,
    }
  }

  async function runUnlockRemountStep(step: IUnlockRemountStep) {
    if (!device || unlockRunningStep) {
      return
    }
    const meta = find(getUnlockRemountSteps(), (item) => item.id === step)
    setUnlockRunningStep(step)
    appendUnlockLog(`\n[STEP] ${meta?.title || step}`)
    try {
      const result = await main.runUnlockRemountStep(device.id, step)
      appendUnlockResult(result)
      notify(result.success ? '\u6267\u884c\u5b8c\u6210' : '\u6267\u884c\u5931\u8d25', {
        icon: result.success ? 'success' : 'error',
      })
    } catch (err) {
      appendUnlockLog(formatUnlockError(err))
      notify('\u6267\u884c\u5931\u8d25', { icon: 'error' })
    } finally {
      setUnlockRunningStep(null)
    }
  }

  function appendUnlockResult(result: IUnlockRemountResult) {
    appendUnlockLog(
      [
        result.stdout.trimEnd(),
        result.stderr.trimEnd(),
        `status: ${result.success ? 'success' : 'failed'}${
          result.code === null ? '' : `, code=${result.code}`
        }`,
      ]
        .filter(Boolean)
        .join('\n')
    )
  }

  function appendUnlockLog(log: string) {
    setUnlockLogs((logs) => [...logs, log])
  }

  function formatUnlockError(err: unknown) {
    return err instanceof Error ? err.message : String(err)
  }

  function closeUnlockRemount() {
    if (!unlockRunningStep && !unlockAutoRunning) {
      setUnlockRemountVisible(false)
    }
  }

  function currentLogPlatform(): LogPlatform {
    return platform === 'mtk' || platform === 'unisoc' ? platform : 'mtk'
  }

  function saveLogConfig(config: ILogExportConfig) {
    setLogConfig(config)
    localStorage.setItem(LOG_EXPORT_CONFIG_STORAGE_KEY, JSON.stringify(config))
  }

  function updateLogPathConfig(
    target: LogPlatform,
    updater: (pathConfig: ILogPathConfig) => ILogPathConfig
  ) {
    const next: ILogExportConfig = {
      ...logConfig,
      platforms: {
        ...logConfig.platforms,
        [target]: updater(logConfig.platforms[target]),
      },
    }
    saveLogConfig(next)
  }

  function addLogPath(path: string) {
    updateLogPathConfig(currentLogPlatform(), (pathConfig) => ({
      ...pathConfig,
      paths: pathConfig.paths.includes(path)
        ? pathConfig.paths
        : [...pathConfig.paths, path],
    }))
  }

  function removeLogPath(path: string) {
    updateLogPathConfig(currentLogPlatform(), (pathConfig) => ({
      ...pathConfig,
      paths: pathConfig.paths.filter((item) => item !== path),
      selected: pathConfig.selected === path ? null : pathConfig.selected,
    }))
  }

  function modifyLogPath(oldPath: string, newPath: string) {
    updateLogPathConfig(currentLogPlatform(), (pathConfig) => ({
      ...pathConfig,
      paths: pathConfig.paths.map((item) =>
        item === oldPath ? newPath : item
      ),
      selected:
        pathConfig.selected === oldPath ? newPath : pathConfig.selected,
    }))
  }

  function selectLogPathManually(path: string) {
    updateLogPathConfig(currentLogPlatform(), (pathConfig) => ({
      ...pathConfig,
      selected: path,
    }))
  }

  function toggleAutoDetect(on: boolean) {
    let manualPlatform = logConfig.manualPlatform
    if (!on && !manualPlatform) {
      manualPlatform = detected !== 'unknown' ? detected : 'mtk'
    }
    saveLogConfig({ ...logConfig, autoDetect: on, manualPlatform })
  }

  function selectManualPlatform(target: LogPlatform) {
    saveLogConfig({
      ...logConfig,
      autoDetect: false,
      manualPlatform: target,
    })
  }

  function restoreDefaultLogPaths() {
    const target = currentLogPlatform()
    const defaults = target === 'mtk' ? DEFAULT_MTK_PATHS : DEFAULT_UNISOC_PATHS
    updateLogPathConfig(target, () => ({
      paths: [...defaults],
      selected: null,
    }))
  }

  function setLogOutputDir(dir: string) {
    saveLogConfig({ ...logConfig, outputDir: dir })
  }

  function openLogPanel(e?: React.MouseEvent) {
    if (device?.id) logSession.openExportDrawer(device.id)
    e?.preventDefault()
    setLogPanelVisible(true)
  }

  function closeLogPanel() {
    setLogPanelVisible(false)
  }

  async function runLogExport() {
    if (!device || logExporting) {
      return
    }
    if (platform === 'unknown' || !pathConfig) {
      notify('无法识别芯片平台，请在管理面板中手动选择', { icon: 'error' })
      setLogPanelVisible(true)
      return
    }

    const collected = await collectLogValidity(device.id, platform).catch(
      () => null
    )
    const validity = collected?.validity ?? []
    setPathValidity(validity)
    const validityMap: Record<string, boolean> = {}
    for (const item of validity) {
      validityMap[item.path] = item.exists && item.readable
    }
    const source = selectLogPath(
      {
        paths: collected?.paths ?? pathConfig.paths,
        selected: pathConfig.selected,
      },
      validityMap
    )
    if (!source) {
      notify('未找到可用的日志路径，请在管理面板中配置', { icon: 'error' })
      setLogPanelVisible(true)
      return
    }

    setLogExporting(true)
    setLogExportResult(null)
    setLogExportStatus('')
    logSession.setExportState({
      phase: 'running',
      message: '准备导出…',
      error: '',
      outputDir: logConfig.outputDir,
    })
    try {
      const result = await main.exportLog(
        device.id,
        source,
        logConfig.outputDir,
        platform
      )
      setLogExportResult(result)
      if (result.status === 'cancelled') {
        logSession.setExportState({ phase: 'cancelled', message: '已取消导出', error: '' })
        notify('已取消导出', { icon: 'info' })
      } else {
        logSession.setExportState({
          phase: 'success',
          message: '导出完成，共 ' + result.files.length + ' 项',
          error: '',
          outputDir: result.outputDir,
        })
        notify(`导出完成: ${result.outputDir}`, { icon: 'success' })
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      logSession.setExportState({ phase: 'failed', message: '导出失败', error: message })
      notify('导出失败，详细原因见「导出现场」面板', { icon: 'error' })
    } finally {
      setLogExporting(false)
    }
  }

  function openLogExportDir() {
    if (logExportResult?.status === 'success') {
      main.openPath(logExportResult.outputDir)
    }
  }

  function cancelLogExport() {
    main.cancelLogExport()
  }

  async function collectLogValidity(deviceId: string, target: LogPlatform) {
    const discovered = await main
      .discoverLogPaths(deviceId, target)
      .catch(() => [] as string[])
    const merged = [
      ...new Set([...logConfig.platforms[target].paths, ...discovered]),
    ]
    const validity = await main.detectLogPaths(deviceId, merged)
    return { paths: merged, discovered, validity }
  }

  function refreshLogPathValidity() {
    if (!device || platform === 'unknown' || !pathConfig) {
      return
    }
    collectLogValidity(device.id, platform)
      .then((result) => setPathValidity(result.validity))
      .catch(() => setPathValidity([]))
  }

  async function promptWifiConfig() {
    const ssid = await LunaModal.prompt('WiFi名称', wifi.ssid)
    if (!ssid) {
      return
    }

    const password = await LunaModal.prompt('WiFi密码', wifi.password)
    if (!password) {
      return
    }

    const config = {
      ssid: ssid.trim(),
      password,
    }
    saveWifi(config)
    return config
  }

  function saveWifi(config: IWifiConfig) {
    setWifi(config)
    localStorage.setItem(WIFI_STORAGE_KEY, JSON.stringify(config))
  }

  function clearWifi() {
    const config = {
      ssid: '',
      password: '',
    }
    setWifi(config)
    localStorage.removeItem(WIFI_STORAGE_KEY)
  }

  function closeDrawer() {
    setDrawerOpen(false)
    activePane?.terminal?.focus()
  }

  async function copyTerminalOutput() {
    const term = activePane?.terminal
    if (!term) {
      return
    }
    let text = term.getSelection()?.trim() || ''
    if (!text) {
      const buffer = term.buffer.active
      const lines: string[] = []
      for (let i = buffer.viewportY; i < buffer.viewportY + term.rows; i++) {
        const line = buffer.getLine(i)?.translateToString(false)
        if (line != null) {
          lines.push(line.replace(/\s+$/, ''))
        }
      }
      while (lines.length && !lines[lines.length - 1]) {
        lines.pop()
      }
      text = lines.join('\n').trim()
    }
    if (!text) {
      return
    }
    try {
      const copied = await preload.writeClipboardText(text)
      notify(t(copied ? 'shellHistory.copied' : 'shellHistory.copyFailed'), {
        icon: copied ? 'success' : 'error',
      })
    } catch {
      notify(t('shellHistory.copyFailed'), { icon: 'error' })
    }
  }

  function openDrawerSearch() {
    focusDrawerSearch.current = true
    if (drawerOpen) {
      focusDrawerSearch.current = false
      drawerSearchRef.current?.focus()
      return
    }
    setDrawerOpen(true)
  }

  function openToolsMenu(event: React.MouseEvent<HTMLButtonElement>) {
    const rect = event.currentTarget.getBoundingClientRect()
    const busy = !!runningScript
    const items: any[] = getShellScripts().map((script) => {
      const isExport = script.action === 'exportLog'
      const running = runningScript === script.id
      let label = script.title
      if (isExport) {
        label = `${logExporting ? t('shellChrome.exporting') : script.title} (${platformLabel(platform)})`
      } else if (running) {
        label = `${script.title}...`
      }
      return {
        label,
        enabled: !!device && !busy && !(isExport && logExporting),
        click() {
          if (isExport) {
            void runLogExport()
          } else {
            void runScript(script)
          }
        },
      }
    })
    items.push(
      { type: 'separator' },
      {
        label: `日志路径：${effectiveLogPath || '未检测到有效路径'}`,
        enabled: false,
      },
      {
        label: `导出目录：${logConfig.outputDir}`,
        enabled: false,
      },
      {
        label: t('shellChrome.manageLogs'),
        enabled: !!device,
        click() {
          openLogPanel()
        },
      }
    )
    if (logExporting) {
      items.push({
        label: t('shellChrome.cancelExport'),
        click() {
          cancelLogExport()
        },
      })
    }
    if (logExportResult?.status === 'success') {
      items.push({
        label: t('shellChrome.openExportDir'),
        click() {
          openLogExportDir()
        },
      })
    }
    items.push(
      { type: 'separator' },
      {
        label: wifi.ssid
          ? `${t('shellChrome.editWifi')} (${wifi.ssid})`
          : t('shellChrome.editWifi'),
        click() {
          void promptWifiConfig()
        },
      },
      {
        label: t('shellChrome.clearWifi'),
        enabled: !!wifi.ssid,
        click() {
          clearWifi()
        },
      },
      { type: 'separator' },
      {
        label: `${t('shellPalette.title')} (Ctrl+Shift+P)`,
        click() {
          setCommandPaletteVisible(true)
        },
      }
    )
    contextMenu({ clientX: rect.left, clientY: rect.bottom + 4 }, items)
  }

  const unlockProgressItems = map(getUnlockAutoFlow(), (item, idx) => {
    const status = unlockStepStatus[item.id] || 'pending'
    return (
      <div
        key={item.id}
        className={className(Style.unlockProgressItem, Style[status])}
      >
        <div className={Style.unlockProgressIndex}>{idx + 1}</div>
        <div className={Style.unlockProgressText}>
          <div className={Style.unlockProgressTitle}>{item.title}</div>
          <div className={Style.unlockProgressDesc}>{item.description}</div>
        </div>
      </div>
    )
  })

  return (
    <div
      className={className('panel-with-toolbar', Style.shell, {
        [Style.dark]: store.theme === 'dark',
      })}
      inert={store.panel !== 'shell'}
    >
      <div className={className('panel-toolbar', Style.toolbar)}>
        <div className={Style.tabs} role="tablist">
          {tabItems}
        </div>
        <button
          type="button"
          className={Style.iconButton}
          title={t('newTerminal')}
          aria-label={t('newTerminal')}
          onClick={add}
          disabled={!connected}
        >
          <span className="icon-add" aria-hidden="true" />
        </button>
        <button
          type="button"
          className={Style.iconButton}
          title={
            selectedShell && canSplitPane(connected, selectedShell)
              ? `${t('splitRight')} (Ctrl+Shift+5)`
              : t('splitLimit')
          }
          aria-label={t('splitRight')}
          onClick={() => splitShell()}
          disabled={
            !selectedShell || !canSplitPane(connected, selectedShell)
          }
        >
          <Columns2 size={16} />
        </button>
        <div className={Style.toolArea}>
          <button
            type="button"
            className={Style.toolButton}
            onClick={openDrawerSearch}
          >
            <span className={Style.searchGlyph} aria-hidden="true" />
            {t('shellChrome.search')}
          </button>
          <button
            type="button"
            className={Style.toolButton}
            aria-expanded={drawerOpen}
            aria-controls={COMMAND_DRAWER_ID}
            onClick={() => (drawerOpen ? closeDrawer() : setDrawerOpen(true))}
          >
            <span className="icon-terminal" aria-hidden="true" />
            {t('shellChrome.commands')}
          </button>
          <button
            type="button"
            className={className(Style.toolButton, {
              [Style.dualDebugOn]: store.shellDualDebug,
            })}
            title={t('dualDebug')}
            aria-pressed={store.shellDualDebug}
            onClick={() => store.setShellDualDebug(!store.shellDualDebug)}
          >
            <span className={Style.splitGlyph} aria-hidden="true" />
            {t('dualDebug')}
          </button>
          <button
            type="button"
            className={Style.toolButton}
            onClick={() => void copyTerminalOutput()}
            disabled={!activePane?.terminal}
            title={t('shellChrome.copyOutput')}
          >
            <span className="icon-copy" aria-hidden="true" />
            {t('shellChrome.copyOutput')}
          </button>
          <button
            type="button"
            className={Style.toolButton}
            aria-haspopup="menu"
            onClick={openToolsMenu}
          >
            <span className="icon-setting" aria-hidden="true" />
            {t('tools')}
          </button>
        </div>
      </div>
      <div className={className('panel-body', Style.body, Style.bodyRow)}>
        <div className={Style.shellStack}>
        <div
          className={className(Style.workspace, {
            [Style.splitWorkspace]: store.shellDualDebug,
          })}
        >
          <div className={Style.termColumn}>
            <div className={Style.termSheet}>
              <div className={Style.termContainer}>{termViews}</div>
            </div>
          </div>
        </div>
        {store.shellDualDebug && <ShellLogDock />}
        </div>

          {drawerOpen && (
            <CommandDrawer
              id={COMMAND_DRAWER_ID}
              searchRef={drawerSearchRef}
              history={history}
              favorites={favorites}
              onClose={closeDrawer}
              onFill={fillShellCommand}
              onRun={runShellCommand}
              onCopy={copyShellCommand}
              onToggleFavorite={toggleFavoriteCommand}
            />
          )}

        {unlockRemountVisible && (
          <div className={Style.unlockOverlay}>
            <div className={Style.unlockDialog}>
              <div className={Style.unlockHeader}>
                <div>
                  <div className={Style.unlockTitle}>
                    {'\u89e3\u9501Bootloader + Remount'}
                  </div>
                  <div className={Style.unlockSubtitle}>
                    {
                      '\u8fd9\u4e2a\u6d41\u7a0b\u4f1a\u5207\u6362 ADB/Fastboot\uff0c\u89e3\u9501\u6b65\u9aa4\u53ef\u80fd\u6e05\u7a7a\u8bbe\u5907\u6570\u636e\u3002'
                    }
                  </div>
                </div>
                <button
                  className={Style.unlockClose}
                  disabled={!!unlockRunningStep}
                  onClick={closeUnlockRemount}
                >
                  x
                </button>
              </div>
              <div className={Style.unlockCommandBar}>
                <button
                  className={Style.unlockPrimaryButton}
                  disabled={!device || unlockAutoRunning || !!unlockRunningStep}
                  onClick={startUnlockAuto}
                >
                  {unlockAutoRunning
                    ? '\u81ea\u52a8\u6267\u884c\u4e2d...'
                    : '\u5f00\u59cb\u81ea\u52a8\u6267\u884c'}
                </button>
                <button
                  className={Style.unlockContinueButton}
                  disabled={!unlockPausedMessage || unlockAutoRunning}
                  onClick={continueUnlockAuto}
                >
                  {'\u7ee7\u7eed / Enter'}
                </button>
                <label className={Style.unlockConfirm}>
                  <input
                    type="checkbox"
                    checked={unlockConfirmed}
                    onChange={(e) => setUnlockConfirmed(e.target.checked)}
                  />
                  {
                    '\u5141\u8bb8\u6267\u884c\u89e3\u9501\u547d\u4ee4\uff08\u53ef\u80fd\u6e05\u7a7a\u6570\u636e\uff09'
                  }
                </label>
              </div>
              {unlockPausedMessage && (
                <div className={Style.unlockPause}>
                  <div className={Style.unlockPauseTitle}>
                    {'\u7b49\u5f85\u4eba\u5de5\u786e\u8ba4'}
                  </div>
                  <div>{unlockPausedMessage}</div>
                </div>
              )}
              <div className={Style.unlockMain}>
                <div className={Style.unlockProgress}>
                  <div className={Style.unlockPanelTitle}>
                    {'\u6267\u884c\u6d41\u7a0b'}
                  </div>
                  <div className={Style.unlockProgressList}>
                    {unlockProgressItems}
                  </div>
                </div>
                <div className={Style.unlockLogPanel}>
                  <div className={Style.unlockPanelTitle}>
                    {unlockCurrentStep || '\u7b49\u5f85\u5f00\u59cb'}
                  </div>
                  <pre className={Style.unlockLog}>
                    {unlockLogs.join('\n') ||
                      '\u70b9\u51fb\u201c\u5f00\u59cb\u81ea\u52a8\u6267\u884c\u201d\u540e\uff0c\u6d41\u7a0b\u4f1a\u81ea\u52a8\u8dd1\u5230\u9700\u8981\u4f60\u786e\u8ba4\u7684\u8282\u70b9\u3002'}
                  </pre>
                </div>
              </div>
              <div className={Style.unlockManual}>
                <span>{'\u5355\u6b65\u91cd\u8bd5'}</span>
                <button
                  className={Style.unlockCheckButton}
                  disabled={!device || !!unlockRunningStep || unlockAutoRunning}
                  onClick={runUnlockRemountCheck}
                >
                  {'\u68c0\u67e5\u73af\u5883'}
                </button>
                {unlockStepButtons}
              </div>
              <div className={Style.unlockFooter}>
                <button
                  className={Style.unlockSecondaryButton}
                  disabled={
                    (!!unlockRunningStep || !unlockLogs.length) &&
                    !unlockPausedMessage
                  }
                  onClick={() => {
                    setUnlockLogs([])
                    setUnlockStepStatus({})
                    setUnlockPausedMessage('')
                    setUnlockCurrentStep('')
                  }}
                >
                  {'\u91cd\u7f6e\u7a97\u53e3'}
                </button>
                <button
                  className={Style.unlockSecondaryButton}
                  disabled={!!unlockRunningStep || unlockAutoRunning}
                  onClick={closeUnlockRemount}
                >
                  {'\u5173\u95ed'}
                </button>
              </div>
            </div>
          </div>
        )}
        {logPanelVisible && (
          <LogExportPanel
            deviceName={device ? device.name || device.id : null}
            platform={platform}
            detected={detected}
            autoDetect={logConfig.autoDetect}
            manualPlatform={logConfig.manualPlatform}
            pathConfig={pathConfig}
            pathValidity={pathValidity}
            outputDir={logConfig.outputDir}
            onClose={closeLogPanel}
            onToggleAutoDetect={toggleAutoDetect}
            onSelectPlatform={selectManualPlatform}
            onAddPath={addLogPath}
            onRemovePath={removeLogPath}
            onModifyPath={modifyLogPath}
            onSelectPath={selectLogPathManually}
            onRestoreDefaults={restoreDefaultLogPaths}
            onSetOutputDir={setLogOutputDir}
            onRefreshValidity={refreshLogPathValidity}
            detectedKeyword={detectedKeyword}
          />
        )}
        {commandPaletteVisible && store.panel === 'shell' && (
          <ShellCommandPalette
            builtins={getCommands()}
            onClose={closePalette}
            onSelect={selectPaletteCommand}
          />
        )}
      </div>
    </div>
  )
})

interface IShellScript {
  id: string
  title: string
  description: string
  color: string
  commands?: string[][]
  action?: 'exportLog' | 'connectWifi' | 'unlockRemount'
}

interface IWifiConfig {
  ssid: string
  password: string
}

type IUnlockFlowStatus =
  | 'pending'
  | 'running'
  | 'success'
  | 'failed'
  | 'paused'

interface IUnlockAutoFlowItem {
  id: string
  title: string
  description: string
  kind: 'check' | 'step' | 'pause' | 'unlock' | 'remount'
  step?: IUnlockRemountStep
  message?: string
}

function getShellScripts(): IShellScript[] {
  return [
    {
      id: 'setSimplifiedChinese',
      title: '\u8bbe\u7f6e\u7b80\u4f53\u4e2d\u6587',
      color: '#32d583',
      description:
        'adb root; adb shell settings put system system_locales zh-CN; ' +
        'adb shell setprop persist.sys.locale zh-CN; ' +
        'adb shell stop; adb shell start',
      commands: [
        ['root'],
        ['shell', 'settings', 'put', 'system', 'system_locales', 'zh-CN'],
        ['shell', 'setprop', 'persist.sys.locale', 'zh-CN'],
        ['shell', 'stop'],
        ['shell', 'start'],
      ],
    },
    {
      id: 'enablePointer',
      title: '\u6253\u5f00\u6307\u9488',
      color: '#f97066',
      description:
        'adb shell settings put system pointer_location 1; ' +
        'adb shell settings put system show_touches 1',
      commands: [
        ['shell', 'settings', 'put', 'system', 'pointer_location', '1'],
        ['shell', 'settings', 'put', 'system', 'show_touches', '1'],
      ],
    },
    {
      id: 'reboot',
      title: '\u91cd\u542f',
      color: '#fdb022',
      description: 'adb reboot',
      commands: [['reboot']],
    },
    {
      id: 'connectWifi',
      title: '\u8fde\u63a5WiFi',
      color: '#b692f6',
      description: 'adb shell cmd wifi connect-network <ssid> wpa2 <password>',
      action: 'connectWifi',
    },
    {
      id: 'exportLog',
      title: '\u5bfc\u51fa\u65e5\u5fd7',
      color: '#53b1fd',
      description: 'adb pull <日志路径> <导出路径>',
      action: 'exportLog',
    },
  ]
}

function getUnlockAutoFlow(): IUnlockAutoFlowItem[] {
  return [
    {
      id: 'env',
      title: '\u68c0\u67e5\u73af\u5883',
      description: 'ADB / Fastboot / OEM unlock',
      kind: 'check',
    },
    {
      id: 'enableOemUnlock',
      title: '\u542f\u7528OEM\u89e3\u9501',
      description: 'adb root + svc oem_unlock enable',
      kind: 'step',
      step: 'enableOemUnlock',
    },
    {
      id: 'rebootBootloader',
      title: '\u8fdb\u5165Bootloader',
      description: 'adb reboot bootloader',
      kind: 'step',
      step: 'rebootBootloader',
    },
    {
      id: 'confirmUnlock',
      title: '\u786e\u8ba4\u89e3\u9501',
      description: '\u8bbe\u5907\u7aef\u51c6\u5907\u786e\u8ba4',
      kind: 'pause',
      message:
        '\u8bf7\u786e\u8ba4\u8bbe\u5907\u5df2\u5728 Bootloader \u754c\u9762\uff0c\u52fe\u9009\u89e3\u9501\u98ce\u9669\u786e\u8ba4\u540e\uff0c\u6309 Enter \u6216\u70b9\u51fb\u7ee7\u7eed\u3002\u6267\u884c\u89e3\u9501\u547d\u4ee4\u540e\uff0c\u8bbe\u5907\u7aef\u53ef\u80fd\u8fd8\u9700\u8981\u7528\u97f3\u91cf\u952e/\u7535\u6e90\u952e\u786e\u8ba4\u3002',
    },
    {
      id: 'unlock',
      title: '\u6267\u884c\u89e3\u9501',
      description: 'fastboot flashing unlock / oem unlock',
      kind: 'unlock',
    },
    {
      id: 'fastbootReboot',
      title: '\u91cd\u542f\u56de\u7cfb\u7edf',
      description: 'fastboot reboot',
      kind: 'step',
      step: 'fastbootReboot',
    },
    {
      id: 'confirmAndroid',
      title: '\u7b49\u5f85\u56de\u5230\u7cfb\u7edf',
      description: '\u5f00\u542fUSB\u8c03\u8bd5\u5e76\u6388\u6743',
      kind: 'pause',
      message:
        '\u8bf7\u7b49\u8bbe\u5907\u56de\u5230 Android\uff0c\u5b8c\u6210\u5f00\u673a\u8bbe\u7f6e\uff0c\u91cd\u65b0\u5f00\u542f USB \u8c03\u8bd5\u5e76\u70b9\u51fb\u6388\u6743\uff0c\u7136\u540e\u6309 Enter \u6216\u70b9\u51fb\u7ee7\u7eed\u3002',
    },
    {
      id: 'waitForAndroid',
      title: '\u7b49\u5f85ADB',
      description: 'adb wait-for-device',
      kind: 'step',
      step: 'waitForAndroid',
    },
    {
      id: 'remount',
      title: '\u6267\u884cRemount',
      description: 'adb remount, failed then disable-verity',
      kind: 'remount',
    },
    {
      id: 'finalReboot',
      title: '\u6700\u540e\u91cd\u542f',
      description: 'adb reboot',
      kind: 'step',
      step: 'finalReboot',
    },
  ]
}

function getUnlockRemountSteps(): Array<{
  id: IUnlockRemountStep
  title: string
  description: string
}> {
  return [
    {
      id: 'enableOemUnlock',
      title: '\u542f\u7528OEM\u89e3\u9501',
      description: 'adb root + svc oem_unlock enable',
    },
    {
      id: 'rebootBootloader',
      title: '\u8fdb\u5165Bootloader',
      description: 'adb reboot bootloader',
    },
    {
      id: 'checkFastboot',
      title: '\u68c0\u67e5Fastboot',
      description: 'fastboot devices',
    },
    {
      id: 'flashingUnlock',
      title: '\u89e3\u9501flashing',
      description: 'fastboot flashing unlock',
    },
    {
      id: 'oemUnlock',
      title: '\u5907\u7528OEM\u89e3\u9501',
      description: 'fastboot oem unlock',
    },
    {
      id: 'fastbootReboot',
      title: '\u91cd\u542f\u56de\u7cfb\u7edf',
      description: 'fastboot reboot',
    },
    {
      id: 'waitForAndroid',
      title: '\u7b49\u5f85ADB',
      description: 'adb wait-for-device',
    },
    {
      id: 'remount',
      title: '\u6267\u884cRemount',
      description: 'adb root + adb remount',
    },
    {
      id: 'disableVerityRemount',
      title: '\u5173\u95edVerity\u5e76Remount',
      description: 'adb disable-verity + reboot + remount',
    },
    {
      id: 'finalReboot',
      title: '\u6700\u540e\u91cd\u542f',
      description: 'adb reboot',
    },
  ]
}

function loadLogConfig(): ILogExportConfig {
  const stored = localStorage.getItem(LOG_EXPORT_CONFIG_STORAGE_KEY)
  if (stored) {
    try {
      const parsed = JSON.parse(stored)
      if (parsed && parsed.platforms?.mtk && parsed.platforms?.unisoc) {
        return parsed
      }
    } catch {
      // Fall through to migration.
    }
  }

  const legacy = {
    source: localStorage.getItem(LEGACY_MTK_LOG_KEYS.source),
    source2: localStorage.getItem(LEGACY_MTK_LOG_KEYS.source2),
    active: localStorage.getItem(LEGACY_MTK_LOG_KEYS.active) as
      | '1'
      | '2'
      | null,
    outputDir: localStorage.getItem(LEGACY_MTK_LOG_KEYS.outputDir),
  }
  const config = migrateLogExportConfig(legacy)
  localStorage.setItem(LOG_EXPORT_CONFIG_STORAGE_KEY, JSON.stringify(config))
  return config
}

function loadWifi(): IWifiConfig {
  try {
    const value = localStorage.getItem(WIFI_STORAGE_KEY)
    if (!value) {
      return {
        ssid: '',
        password: '',
      }
    }
    const config = JSON.parse(value)
    return {
      ssid: typeof config.ssid === 'string' ? config.ssid : '',
      password: typeof config.password === 'string' ? config.password : '',
    }
  } catch {
    return {
      ssid: '',
      password: '',
    }
  }
}

function getCommands() {
  const commands = [
    [t('reboot'), 'reboot\n'],
    [t('rebootRecovery'), 'reboot recovery\n'],
    [t('rebootBootloader'), 'reboot bootloader\n'],
    [t('memInfo'), 'dumpsys meminfo\n'],
    [t('batteryInfo'), 'dumpsys battery\n'],
    [
      `${t('start')} shizuku`,
      'sh /sdcard/Android/data/moe.shizuku.privileged.api/start.sh\n',
    ],
  ]

  if (store.language === 'zh-CN') {
    commands.push([
      '授权 GKD',
      'pm grant li.songe.gkd android.permission.WRITE_SECURE_SETTINGS; appops set li.songe.gkd ACCESS_RESTRICTED_SETTINGS allow\n',
    ])
  }

  return commands
}
