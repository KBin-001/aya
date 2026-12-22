import { observer } from 'mobx-react-lite'
import store from '../../store'
import { Terminal } from '@xterm/xterm'
import type { ITheme } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { CanvasAddon } from '@xterm/addon-canvas'
import { WebglAddon } from '@xterm/addon-webgl'
import { Unicode11Addon } from '@xterm/addon-unicode11'
import { useEffect, useRef, useState } from 'react'
import { fontFamilyCode } from 'common/theme'
import copy from 'licia/copy'
import Style from './Term.module.scss'
import '@xterm/xterm/css/xterm.css'
import { t } from 'common/util'
import contextMenu from 'share/renderer/lib/contextMenu'
import isHidden from 'licia/isHidden'
import { isShellCommand } from './commands'

export interface ShellStatus {
  uid?: number
  root: boolean
  cwd: string
}

const DEFAULT_FONT_SIZE = 15.5
const MIN_FONT_SIZE = 8
const MAX_FONT_SIZE = 32
const FONT_SIZE_STORAGE_KEY = 'aya.v2.terminalFontSize'

// 限制终端字号范围，避免缩放过头导致无法阅读或撑爆布局。
function clampFontSize(size: number) {
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, size))
}

// 读取上次保存的终端字号；仅作用于终端字体，不影响应用其余界面。
function loadFontSize() {
  try {
    const raw = localStorage.getItem(FONT_SIZE_STORAGE_KEY)
    const value = raw ? Number(raw) : NaN
    if (Number.isFinite(value)) {
      return clampFontSize(value)
    }
  } catch {
    /* ignore */
  }
  return DEFAULT_FONT_SIZE
}

interface ITermProps {
  visible: boolean
  /** 当前窗格是否为所在分屏组的活动窗格；只有活动窗格才抢焦点。 */
  focused?: boolean
  /** 新分屏继承的工作目录。 */
  initialCwd?: string
  history: string[]
  onSessionIdChange: (id: string) => void
  onCreate: (terminal: Terminal) => void
  onCreateInputSetter: (setter: (value: string) => void) => void
  onOpenCommandPalette: () => void
  onCommand: (command: string) => void
  onStatus: (status?: ShellStatus) => void
}

export default observer(function Term(props: ITermProps) {
  const [restart, setRestart] = useState(0)
  const terminalRef = useRef<HTMLDivElement>(null)
  const termRef = useRef<Terminal>(null)
  const fitAddonRef = useRef<FitAddon>(null)
  const sessionIdRef = useRef('')
  const inputRef = useRef('')
  const historyRef = useRef<string[]>(props.history)
  const historyIdxRef = useRef(-1)
  const historyDraftRef = useRef('')
  const outputBufferRef = useRef<string[]>([])
  const writingRef = useRef(false)
  const disposedRef = useRef(false)
  const promptRef = useRef('')
  const reportedStatusRef = useRef<ShellStatus | undefined>(undefined)
  const metadataOnPromptRef = useRef(false)
  const listenersRef = useRef<Array<{ dispose: () => void }>>([])
  const reconnectTimerRef = useRef<number | null>(null)
  const activeDeviceIdRef = useRef('')
  const lastCreateErrorRef = useRef('')
  const fontSizeRef = useRef(loadFontSize())

  const { device } = store
  // 与顶部状态栏、Shell 工具栏和日志区共用同一个“可用设备”判断。
  const connectedDeviceId = store.connectedDeviceId
  activeDeviceIdRef.current = connectedDeviceId
  historyRef.current = props.history

  useEffect(() => {
    disposedRef.current = false
    const term = new Terminal({
      allowProposedApi: true,
      fontSize: fontSizeRef.current,
      fontFamily: fontFamilyCode,
      lineHeight: 1.3,
      theme: getTheme(store.theme === 'dark'),
    })

    const fitAddon = new FitAddon()
    fitAddonRef.current = fitAddon
    term.loadAddon(fitAddon)
    const fit = () => {
      if (!isHidden(terminalRef.current!)) {
        fitAddon.fit()
      }
    }
    window.addEventListener('resize', fit)

    term.loadAddon(new Unicode11Addon())
    term.unicode.activeVersion = '11'

    try {
      term.loadAddon(new WebglAddon())
    } catch {
      term.loadAddon(new CanvasAddon())
    }

    term.open(terminalRef.current!)
    const resizeObserver = new ResizeObserver(() => fit())
    resizeObserver.observe(terminalRef.current!)
    termRef.current = term
    props.onCreate(term)
    props.onCreateInputSetter(setInput)

    // Ctrl + 鼠标滚轮只缩放终端字号：
    // 在捕获阶段拦截事件，避免 xterm 自己把滚轮当成终端回滚；
    // 调整后重新 fit 并把新的行列数同步给设备 PTY。
    const terminalEl = terminalRef.current!
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) {
        return
      }
      e.preventDefault()
      e.stopPropagation()
      const direction = e.deltaY < 0 ? 1 : e.deltaY > 0 ? -1 : 0
      if (direction === 0) {
        return
      }
      const nextSize = clampFontSize(fontSizeRef.current + direction)
      if (nextSize === fontSizeRef.current) {
        return
      }
      fontSizeRef.current = nextSize
      term.options.fontSize = nextSize
      if (!isHidden(terminalEl)) {
        fitAddon.fit()
      }
      syncSize()
      try {
        localStorage.setItem(FONT_SIZE_STORAGE_KEY, String(nextSize))
      } catch {
        /* ignore */
      }
      term.focus()
    }
    terminalEl.addEventListener('wheel', onWheel, {
      passive: false,
      capture: true,
    })

    function onShellData(id, data) {
      if (sessionIdRef.current !== id) {
        return
      }
      writeOutput(data)
    }
    const offShellData = main.on('shellData', onShellData)
    // 终端会话意外断开时提示用户；如果设备仍标记在线，延迟 1 秒自动重建一次会话。
    const offShellClose = main.on('shellClose', (id: string) => {
      if (sessionIdRef.current !== id) {
        return
      }
      disposeShellListeners()
      setSessionId('')
      if (activeDeviceIdRef.current) {
        writeNotice('终端会话已断开，正在重连…')
        scheduleReconnect()
      } else {
        writeNotice('终端会话已断开。')
      }
    })
    const osc = term.parser.registerOscHandler(633, (data) => {
      const match = /^AYA;(\d+);([^\r\n]*)$/.exec(data)
      if (!match) {
        return false
      }
      const uid = Number(match[1])
      metadataOnPromptRef.current = true
      reportStatus({ uid, root: uid === 0, cwd: match[2] })
      return true
    })

    return () => {
      disposedRef.current = true
      outputBufferRef.current = []
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current)
        reconnectTimerRef.current = null
      }
      offShellData()
      offShellClose()
      disposeShellListeners()
      osc.dispose()
      term.dispose()
      terminalEl.removeEventListener('wheel', onWheel, true)
      window.removeEventListener('resize', fit)
      resizeObserver.disconnect()
    }
  }, [])

  // 终端会话绑定“可用设备”而不是终端界面本身：
  // 设备断开只销毁失效会话，屏幕上的历史输出保留；设备恢复（含同序列号重连）后自动重建。
  // 只有退出应用或关闭标签页时才真正清空终端。
  useEffect(() => {
    const deviceId = connectedDeviceId
    const term = termRef.current
    if (!term) {
      return
    }
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current)
      reconnectTimerRef.current = null
    }
    if (!deviceId) {
      // 没有可用设备时给出明确反馈，避免用户以为终端卡死。
      lastCreateErrorRef.current = ''
      writeNotice('当前没有已连接的设备，连接并授权后终端会自动重试。')
      return
    }

    // The session that just died never wrote a trailing newline, so without this
    // every reconnect would pile another prompt onto the same line. Only do it
    // when there is something on the current line (a fresh terminal is empty).
    if (readInputLine()) {
      outputBufferRef.current.push('\r\n')
      flushOutput()
    }

    let cancelled = false
    main.createShell(deviceId).then((id) => {
      if (cancelled || disposedRef.current) {
        main.killShell(id)
        return
      }
      lastCreateErrorRef.current = ''
      disposeShellListeners()
      listenersRef.current = [
        term.onData(handleTermData),
        term.onResize(syncSize),
      ]
      setSessionId(id)
      if (fitAddonRef.current && !isHidden(terminalRef.current!)) {
        fitAddonRef.current.fit()
      }
      // xterm only reports a resize when the dimensions actually change, and
      // the size was already measured before this session existed. Without this
      // the PTY keeps its 0x0 default and the device shell wraps the input line
      // at an arbitrary column.
      syncSize()
      // 新分屏默认继承当前终端工作目录：通过独立 PTY 会话执行一次 cd，
      // 不影响其他分屏，也不会写入用户命令历史。
      const cwd = props.initialCwd
      if (cwd && cwd !== '/' && !/[\r\n]/.test(cwd)) {
        const escaped = cwd.replace(/'/g, "'\\''")
        main.writeShell(id, `cd -- '${escaped}'\r`)
      }
    }).catch((err) => {
      // 不再静默吞掉 createShell 异常，把失败原因直接显示到终端里。
      if (!cancelled && !disposedRef.current) {
        setSessionId('')
        const message = err instanceof Error ? err.message : String(err)
        // createShell 可能在设备刚掉线的瞬间失败；只要设备状态仍在线就继续重试，
        // 避免同一设备恢复后 connectedDeviceId 未变化导致终端永久停住。
        if (lastCreateErrorRef.current !== message) {
          lastCreateErrorRef.current = message
          writeNotice(`终端启动失败：${message}`)
        }
        if (activeDeviceIdRef.current) {
          scheduleReconnect()
        }
      }
    })

    return () => {
      cancelled = true
      disposeShellListeners()
      if (sessionIdRef.current) {
        main.killShell(sessionIdRef.current)
        sessionIdRef.current = ''
        if (!disposedRef.current) {
          setSessionId('')
        }
      }
    }
  }, [connectedDeviceId, restart])

  // 可见时重新适配尺寸；只有被激活的窗格才获取键盘焦点，
  // 这样左右分屏时不会相互抢焦点。
  useEffect(() => {
    if (!props.visible) {
      return
    }
    fitAddonRef.current?.fit()
    if (props.focused !== false) {
      termRef.current?.focus()
    }
  }, [props.visible, props.focused])

  const theme = getTheme(store.theme === 'dark')
  if (termRef.current) {
    termRef.current.options.theme = theme
  }

  function setSessionId(id: string) {
    sessionIdRef.current = id
    metadataOnPromptRef.current = false
    reportStatus()
    props.onSessionIdChange(id)
  }

  /** Push the current terminal size to the shell (the PTY starts at 0x0). */
  function syncSize() {
    const term = termRef.current
    if (!term || !sessionIdRef.current) {
      return
    }
    main.resizeShell(sessionIdRef.current, term.cols, term.rows)
  }

  function reportStatus(status?: ShellStatus) {
    const previous = reportedStatusRef.current
    if (
      previous?.uid === status?.uid &&
      previous?.root === status?.root &&
      previous?.cwd === status?.cwd
    ) {
      return
    }
    reportedStatusRef.current = status
    props.onStatus(status)
  }

  function readPromptStatus() {
    const term = termRef.current
    if (!sessionIdRef.current || !term || metadataOnPromptRef.current) {
      return
    }
    const buffer = term.buffer.active
    if (buffer.type !== 'normal') {
      return
    }
    const line = buffer.getLine(buffer.baseY + buffer.cursorY)
    const text = line?.translateToString(false, 0, buffer.cursorX)
    // Nested shells and older ADB transports may only emit the Android prompt.
    const match = text && /^(?:\d+\|)?[\w.@-]+:((?:\/|~)[^\r\n]*) ([#$]) $/.exec(text)
    if (match) {
      const root = match[2] === '#'
      reportStatus({ cwd: match[1], root, uid: root ? 0 : undefined })
    }
  }

  /** Re-binding on every reconnect would otherwise duplicate keystroke input. */
  function disposeShellListeners() {
    for (const listener of listenersRef.current) {
      listener.dispose()
    }
    listenersRef.current = []
  }

  /** Coalesce reconnect attempts into a single pending timer. */
  function scheduleReconnect(delay = 1000) {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current)
    }
    reconnectTimerRef.current = window.setTimeout(() => {
      reconnectTimerRef.current = null
      if (!disposedRef.current && activeDeviceIdRef.current) {
        setRestart((value) => value + 1)
      }
    }, delay)
  }

  function writeOutput(data: string) {
    outputBufferRef.current.push(data)
    flushOutput()
  }

  // 在终端新行输出系统提示；当前行已有内容时先换行，避免覆盖提示符或输入。
  function writeNotice(message: string) {
    const prefix = readInputLine() ? '\r\n' : ''
    writeOutput(`${prefix}[AYA] ${message}\r\n`)
  }

  function flushOutput() {
    const term = termRef.current
    if (
      disposedRef.current ||
      !term ||
      writingRef.current ||
      !outputBufferRef.current.length
    ) {
      return
    }

    writingRef.current = true
    const chunk = outputBufferRef.current.splice(0, 32).join('')
    term.write(chunk, () => {
      if (disposedRef.current) {
        return
      }
      writingRef.current = false
      readPromptStatus()
      if (outputBufferRef.current.length) {
        requestAnimationFrame(flushOutput)
      }
    })
  }

  function handleTermData(data: string) {
    if (!handleHistoryKeys(data)) {
      // A slash on an empty input line opens the command palette instead of
      // reaching the shell, so a command can be picked without typing it out.
      if (inputRef.current === '' && data === '/') {
        props.onOpenCommandPalette()
        return
      }
      writeInput(data)
    }
  }

  function writeInput(data: string) {
    if (['\r', '\n', '\x03', '\x04'].some((key) => data.includes(key))) {
      metadataOnPromptRef.current = false
    }
    trackInput(data)
    main.writeShell(sessionIdRef.current, data)
  }

  function handleHistoryKeys(data: string) {
    if (!data || data.length % 3 !== 0) {
      return false
    }

    for (let i = 0; i < data.length; i += 3) {
      if (
        data[i] !== '\x1b' ||
        data[i + 1] !== '[' ||
        (data[i + 2] !== 'A' && data[i + 2] !== 'B')
      ) {
        return false
      }
    }

    for (let i = 0; i < data.length; i += 3) {
      showHistory(data[i + 2] === 'A' ? -1 : 1)
    }
    return true
  }

  function showHistory(direction: -1 | 1) {
    const history = historyRef.current
    if (!history.length) {
      return
    }

    if (historyIdxRef.current < 0) {
      historyDraftRef.current = inputRef.current
      if (direction === -1) {
        historyIdxRef.current = 0
        replaceInput(history[0])
        return
      }
      return
    }

    const nextIdx = historyIdxRef.current + direction
    if (nextIdx < 0) {
      return
    }
    if (nextIdx >= history.length) {
      historyIdxRef.current = -1
      replaceInput(historyDraftRef.current)
      return
    }

    historyIdxRef.current = nextIdx
    replaceInput(history[nextIdx])
  }

  function replaceInput(value: string) {
    if (!sessionIdRef.current || (value !== '' && !isShellCommand(value))) {
      return
    }
    inputRef.current = value
    main.writeShell(sessionIdRef.current, `\x15${value}`)
  }

  function trackInput(data: string) {
    if (!inputRef.current) {
      snapshotPrompt()
    }
    for (let i = 0; i < data.length; i++) {
      const char = data[i]
      if (char === '\x1b') {
        i = skipEscapeSequence(data, i)
        continue
      }
      if (char === '\r' || char === '\n') {
        commitInput()
        continue
      }
      if (char === '\x7f' || char === '\b') {
        inputRef.current = inputRef.current.slice(0, -1)
        historyIdxRef.current = -1
        continue
      }
      if (char === '\x03' || char === '\x15') {
        inputRef.current = ''
        historyIdxRef.current = -1
        continue
      }
      if (char >= ' ') {
        inputRef.current += char
        historyIdxRef.current = -1
      }
    }
  }

  function skipEscapeSequence(data: string, start: number) {
    if (data[start + 1] !== '[') {
      return start
    }
    for (let i = start + 2; i < data.length; i++) {
      const code = data.charCodeAt(i)
      if (code >= 0x40 && code <= 0x7e) {
        return i
      }
    }
    return data.length - 1
  }

  /** Text currently on the terminal's input line (trailing blanks trimmed). */
  function readInputLine() {
    const term = termRef.current
    if (!term) {
      return ''
    }
    const buffer = term.buffer.active
    const line = buffer.getLine(buffer.baseY + buffer.cursorY)
    return line ? line.translateToString(true) : ''
  }

  /**
   * Remember the prompt so a rewritten line can be split into prompt + command.
   * Called right before the first keystroke of a line, while the line still
   * holds nothing but the prompt.
   */
  function snapshotPrompt() {
    if (promptRef.current) {
      return
    }
    const line = readInputLine()
    if (line) {
      promptRef.current = line
    }
  }

  /**
   * Resolve the command that is really on the input line.
   *
   * Keystroke tracking alone only sees what the user typed, while the shell may
   * rewrite the line itself — tab completion (`cat foo<TAB>` becomes
   * `cat foobar`) is the common case, cursor editing another. The screen always
   * shows the final line, so read it back and fall back to the tracked
   * keystrokes whenever the screen cannot be trusted.
   */
  function resolveCommand(typed: string): string {
    if (!typed) {
      return ''
    }

    const line = readInputLine()
    if (!line) {
      return typed
    }

    // Untouched case: the line is exactly the prompt plus what was typed, which
    // also lets us learn the prompt.
    if (line.endsWith(typed)) {
      promptRef.current = line.slice(0, line.length - typed.length)
      return typed
    }

    const prompt = promptRef.current
    if (prompt && line.startsWith(prompt)) {
      const onScreen = line.slice(prompt.length).trim()
      // Reject a line that is merely trailing behind our keystrokes (echo lag,
      // or a paste that has not been written to the shell yet), otherwise the
      // recorded command would be truncated.
      if (onScreen && !typed.startsWith(onScreen)) {
        return onScreen
      }
    }

    return typed
  }

  function commitInput() {
    const command = resolveCommand(inputRef.current).trim()
    if (command) {
      props.onCommand(command)
    }
    inputRef.current = ''
    historyIdxRef.current = -1
    historyDraftRef.current = ''
  }

  async function pasteClipboard() {
    const text = await navigator.clipboard.readText()
    if (text) {
      writeInput(text)
      termRef.current?.focus()
    }
  }

  function setInput(value: string) {
    replaceInput(value)
    termRef.current?.focus()
  }

  const onContextMenu = (e: React.MouseEvent) => {
    if (!device) {
      return
    }

    if (!e.shiftKey) {
      e.preventDefault()
      pasteClipboard()
      return
    }

    const term = termRef.current!
    const template: any[] = [
      {
        label: t('copy'),
        click() {
          if (term.hasSelection()) {
            copy(term.getSelection())
            term.focus()
          }
        },
      },
      {
        label: t('paste'),
        click: pasteClipboard,
      },
      {
        label: t('selectAll'),
        click() {
          term.selectAll()
        },
      },
      {
        type: 'separator',
      },
      {
        label: t('reset'),
        click() {
          inputRef.current = ''
          promptRef.current = ''
          historyIdxRef.current = -1
          historyDraftRef.current = ''
          outputBufferRef.current = []
          term.reset()
          setRestart((value) => value + 1)
          term.focus()
        },
      },
      {
        label: t('clear'),
        click() {
          term.clear()
          term.focus()
        },
      },
    ]

    contextMenu(e, template)
  }

  const onMouseUp = (e: React.MouseEvent) => {
    if (e.button !== 0) {
      return
    }
    const term = termRef.current
    if (term?.hasSelection()) {
      copy(term.getSelection())
      term.focus()
    }
  }

  return (
    <div
      className={Style.wrap}
      style={{ display: props.visible ? 'block' : 'none' }}
    >
      <div
        className={Style.term}
        ref={terminalRef}
        onContextMenu={onContextMenu}
        onMouseUp={onMouseUp}
      />
    </div>
  )
})

function getTheme(dark = false): ITheme {
  if (dark) {
    return {
      background: '#0e1022',
      foreground: '#eae8f5',
      cursor: '#b383f5',
      cursorAccent: '#0e1022',
      selectionForeground: '#fff',
      selectionBackground: '#47346d',
      black: '#0e1022',
      red: '#f87171',
      green: '#4ade80',
      yellow: '#facc15',
      blue: '#60a5fa',
      magenta: '#c084fc',
      cyan: '#22d3ee',
      white: '#eae8f5',
      brightBlue: '#93c5fd',
    }
  }

  return {
    background: '#ffffff',
    foreground: '#1c1b1a',
    cursor: '#2563eb',
    cursorAccent: '#ffffff',
    selectionForeground: '#1c1b1a',
    selectionBackground: '#d7e2f1',
    black: '#1c1b1a',
    red: '#dc2626',
    green: '#16a34a',
    yellow: '#ca8a04',
    blue: '#3b82f6',
    magenta: '#9333ea',
    cyan: '#0891b2',
    white: '#f5f5f4',
    brightBlack: '#78716c',
    brightRed: '#ef4444',
    brightGreen: '#22c55e',
    brightYellow: '#eab308',
    brightBlue: '#60a5fa',
    brightMagenta: '#a855f7',
    brightCyan: '#06b6d4',
    brightWhite: '#ffffff',
  }
}
