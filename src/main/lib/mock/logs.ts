import Emitter from 'licia/Emitter'
import type { MockWorld } from './world'
import { MOCK_PROCESS_PIDS } from './shell'

export type MockLogKind = 'logcat' | 'kernel'

/** Hard bounds so a mock stream can never flood the renderer. */
export const BACKLOG_LINES = 40
export const TICK_MS = 500
export const LINES_PER_TICK = 3
export const MAX_LINES_PER_STREAM = 3000

const KERNEL_MESSAGES = [
  '[mock] charger: simulated battery level 78%, usb online',
  '[mock] camera: imgsensor probe ok (simulated)',
  '[mock] touch tp goodix: firmware ready (simulated)',
  '[mock] lcd: backlight set to 128 (simulated)',
  '[mock] audio: codec route speaker (simulated)',
  '[mock] suspend: entering suspend (simulated)',
  '[mock] resume: wakeup source mock_alarm (simulated)',
  '[mock] thermal: zone0 36.1C (simulated)',
  '[mock] mmc0: simulated io error, retry ok',
]

const LOGCAT_MESSAGES: Array<[number, string, string]> = [
  [4, 'MockActivity', 'mock: onResume simulated'],
  [3, 'MockNet', 'mock: heartbeat ok'],
  [5, 'MockPower', 'mock: wakelock held 120ms (simulated)'],
  [6, 'MockCamera', 'mock: simulated camera error 7 (retrying)'],
  [4, 'MockBattery', 'mock: level=78 temp=28.5C'],
  [2, 'MockInput', 'mock: touch event down/up'],
]

export function kernelRawLine(index: number): string {
  const pri = [6, 6, 4, 6, 3][index % 5]
  const usec = 1_000_000 * (10 + index)
  return `${pri},${index},${usec},-;${KERNEL_MESSAGES[index % KERNEL_MESSAGES.length]} #${index}`
}

export function logcatEntry(index: number, now: number) {
  const [priority, tag, message] = LOGCAT_MESSAGES[index % LOGCAT_MESSAGES.length]
  const proc = MOCK_PROCESS_PIDS[1 + (index % (MOCK_PROCESS_PIDS.length - 1))]
  return {
    date: new Date(now),
    pid: proc.pid,
    tid: proc.pid,
    priority,
    tag,
    message: `${message} #${index}`,
  }
}

/**
 * A bounded fake log stream. For 'logcat' it plays the adbkit reader
 * (`entry` events with objects, `end()`); for 'kernel' it emits raw kmsg
 * lines as `line` events that the log layer turns into entries.
 */
export class MockLogStream extends Emitter {
  private timer: ReturnType<typeof setInterval> | null = null
  private start: ReturnType<typeof setTimeout> | null = null
  private count = 0
  private closed = false
  private unsubscribe: () => void

  constructor(
    private world: MockWorld,
    private serial: string,
    private kind: MockLogKind,
    private opts = { tickMs: TICK_MS, backlog: BACKLOG_LINES }
  ) {
    super()
    this.unsubscribe = world.onChange(() => {
      if (!world.isConnected(serial)) this.end()
    })
  }

  /** Begin emitting; listeners are attached by then (deferred start). */
  begin() {
    this.start = setTimeout(() => {
      for (let i = 0; i < this.opts.backlog; i++) this.emitOne()
      this.timer = setInterval(() => {
        for (let i = 0; i < LINES_PER_TICK; i++) this.emitOne()
      }, this.opts.tickMs)
    }, 150)
  }

  linesEmitted() {
    return this.count
  }

  private emitOne() {
    if (this.closed) return
    if (this.count >= MAX_LINES_PER_STREAM) {
      this.emitRaw(
        'mock: stream limit reached (' + MAX_LINES_PER_STREAM + ' lines), stopping'
      )
      this.end()
      return
    }
    this.emitRaw(null)
  }

  private emitRaw(limitMessage: string | null) {
    const index = this.count++
    if (this.kind === 'kernel') {
      this.emit('line', limitMessage ? `4,${index},0,-;${limitMessage}` : kernelRawLine(index))
    } else {
      const entry = logcatEntry(index, Date.now())
      if (limitMessage) {
        entry.message = limitMessage
        entry.pid = 0 as typeof entry.pid
        entry.tid = 0 as typeof entry.tid
      }
      this.emit('entry', entry)
    }
  }

  end() {
    if (this.closed) return
    this.closed = true
    if (this.timer) clearInterval(this.timer)
    if (this.start) clearTimeout(this.start)
    this.unsubscribe()
    this.emit('end')
  }
}
