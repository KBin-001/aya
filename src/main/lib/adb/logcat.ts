import Emitter from 'licia/Emitter'
import types from 'licia/types'
import isEmpty from 'licia/isEmpty'
import { Client } from '@devicefarmer/adbkit'
import { getAdbPath, getDeviceStore, getPidNames, setDeviceStore } from './base'
import uniqId from 'licia/uniqId'
import * as window from 'share/main/lib/window'
import { handleEvent } from 'share/main/lib/util'
import childProcess from 'node:child_process'
import { mockActive, getMockWorld, MockLogStream } from '../mock'
import {
  IpcCloseLogcat,
  IpcOpenLogcat,
  IpcPauseLogcat,
  IpcResumeLogcat,
} from 'common/types'

let client: Client

class Logcat extends Emitter {
  private reader: any
  private paused = false
  private closed = false
  constructor(reader: any) {
    super()

    this.reader = reader
  }
  async init(deviceId: string) {
    const { reader } = this

    reader.on('entry', async (entry) => {
      if (this.paused || this.closed) {
        return
      }
      if (entry.pid != 0) {
        let pidNames = getDeviceStore(deviceId, 'pidNames')
        if (!pidNames || !pidNames[entry.pid]) {
          try {
            pidNames = await getPidNames(deviceId)
            setDeviceStore(deviceId, 'pidNames', pidNames)
          } catch {
            // 设备掉线时 PID 表读取会失败，不能因此丢弃这条日志或抛未处理异常。
          }
        }
        if (this.closed) {
          return
        }
        if (pidNames) {
          entry.package = pidNames[entry.pid] || `pid-${entry.pid}`
        }
      }
      if (!this.closed) {
        this.emit('entry', entry)
      }
    })
    const onStreamEnd = () => this.notifyClosed()
    reader.on('end', onStreamEnd)
    reader.on('close', onStreamEnd)
    reader.on('error', onStreamEnd)
  }
  private notifyClosed() {
    if (this.closed) {
      return
    }
    this.closed = true
    this.emit('close')
  }
  close() {
    if (this.closed) {
      return
    }
    this.closed = true
    try {
      this.reader.end()
    } catch {
      /* already closed */
    }
  }
  pause() {
    this.paused = true
  }
  resume() {
    this.paused = false
  }
}

/** Mock kernel log: same entries as KernelLog, fed by the in-memory stream. */
class MockKernelLog extends Emitter {
  private paused = false
  private closed = false
  constructor(private stream: MockLogStream) {
    super()
    stream.on('line', (line: string) => {
      if (!this.paused && !this.closed) this.emit('entry', toKernelEntry(line))
    })
    stream.on('end', () => this.notifyClosed())
  }
  private notifyClosed() {
    if (this.closed) {
      return
    }
    this.closed = true
    this.emit('close')
  }
  init() {
    if (!this.closed) {
      this.stream.begin()
    }
  }
  close() {
    if (this.closed) {
      return
    }
    this.closed = true
    this.stream.end()
  }
  pause() {
    this.paused = true
  }
  resume() {
    this.paused = false
  }
}

class KernelLog extends Emitter {
  private cp?: childProcess.ChildProcessWithoutNullStreams
  private paused = false
  private closed = false
  private commandIdx = 0
  private outputReceived = false
  private readonly commands = [
    ['shell', 'su', '0', 'cat', '/dev/kmsg'],
    ['shell', 'su', '-c', 'cat /dev/kmsg'],
    ['shell', 'dmesg', '-w'],
  ]
  constructor(private deviceId: string) {
    super()
  }
  init() {
    if (!this.closed) {
      this.start()
    }
  }
  close() {
    if (this.closed) {
      return
    }
    this.closed = true
    const cp = this.cp
    this.cp = undefined
    try {
      cp?.kill()
    } catch {
      /* ignore */
    }
  }
  pause() {
    this.paused = true
  }
  resume() {
    this.paused = false
  }
  private start() {
    if (this.closed) {
      return
    }
    this.outputReceived = false
    const args = this.commands[this.commandIdx]
    const cp = childProcess.spawn(
      getAdbPath(),
      ['-s', this.deviceId, ...args],
      {
        env: { ...process.env },
      }
    )
    this.cp = cp
    cp.stdout.on('data', (data) => {
      if (this.cp === cp && !this.closed) this.onData(data)
    })
    cp.stderr.on('data', (data) => {
      if (this.cp === cp && !this.closed) this.onError(data)
    })
    const onProcessEnd = () => {
      if (this.cp !== cp) {
        return
      }
      this.cp = undefined
      if (this.closed) {
        return
      }
      if (!this.outputReceived && this.commandIdx < this.commands.length - 1) {
        this.commandIdx++
        this.start()
      } else {
        this.closed = true
        this.emit('close')
      }
    }
    cp.on('close', onProcessEnd)
    cp.on('error', onProcessEnd)
  }
  private onError(data: Buffer) {
    if (this.commandIdx < this.commands.length - 1) {
      return
    }
    this.onData(data)
  }
  private onData(data: Buffer) {
    this.outputReceived = true
    if (this.paused) {
      return
    }
    const lines = data.toString().split(/\r?\n/)
    for (let i = 0, len = lines.length; i < len; i++) {
      const line = lines[i]
      if (!line) {
        continue
      }
      this.emit('entry', toKernelEntry(line))
    }
  }
}

/**
 * Kernel logs (and busy logcat tags) can emit thousands of lines per second.
 * Sending one IPC message per line saturates both the main process event loop
 * and the renderer, so entries are coalesced into small batches instead.
 */
const BATCH_INTERVAL = 50
const BATCH_SIZE = 200

class EntryBatcher {
  private buffer: any[] = []
  private timer: NodeJS.Timeout | null = null
  private disposed = false
  constructor(private send: (entries: any[]) => void) {}
  push(entry: any) {
    if (this.disposed) {
      return
    }
    this.buffer.push(entry)
    if (this.buffer.length >= BATCH_SIZE) {
      this.flush()
    } else if (!this.timer) {
      this.timer = setTimeout(() => this.flush(), BATCH_INTERVAL)
    }
  }
  flush() {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    if (this.disposed || isEmpty(this.buffer)) {
      return
    }
    const entries = this.buffer
    this.buffer = []
    this.send(entries)
  }
  dispose() {
    this.disposed = true
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    this.buffer = []
  }
}

interface ILogcatSession {
  logcat: Logcat | KernelLog | MockKernelLog
  batcher: EntryBatcher
}

const logcats: types.PlainObj<ILogcatSession> = {}

function disposeLogcatSession(logcatId: string, notifyRenderer: boolean) {
  const session = logcats[logcatId]
  if (!session) {
    return
  }
  delete logcats[logcatId]
  session.batcher.dispose()
  try {
    session.logcat.close()
  } catch {
    /* already closed */
  }
  if (notifyRenderer) {
    window.sendTo('main', 'logcatClosed', logcatId)
  }
}

const openLogcat: IpcOpenLogcat = async function (deviceId, source = 'logcat') {
  let logcat: Logcat | KernelLog | MockKernelLog
  if (source === 'kernel' && mockActive(deviceId)) {
    const world = getMockWorld()
    world.require(deviceId)
    logcat = new MockKernelLog(new MockLogStream(world, deviceId, 'kernel'))
    logcat.init()
  } else if (source === 'kernel') {
    logcat = new KernelLog(deviceId)
    logcat.init()
  } else {
    const device = await client.getDevice(deviceId)
    const reader = await device.openLogcat({
      clear: true,
    })
    logcat = new Logcat(reader)
    await logcat.init(deviceId)
  }
  const logcatId = uniqId('logcat')
  const batcher = new EntryBatcher((entries) => {
    window.sendTo('main', 'logcatEntries', logcatId, entries)
  })
  const session: ILogcatSession = { logcat, batcher }
  logcats[logcatId] = session
  logcat.on('entry', (entry) => batcher.push(entry))
  logcat.on('close', () => {
    if (logcats[logcatId] === session) {
      disposeLogcatSession(logcatId, true)
    }
  })

  return logcatId
}

function toKernelEntry(line: string) {
  const match = line.match(/^(\d+),\d+,\d+,-;(.+)$/)
  const priority = match ? toLogcatPriority(parseInt(match[1], 10)) : 4
  return {
    date: new Date(),
    pid: 0,
    tid: 0,
    priority,
    tag: 'kernel',
    package: 'kernel',
    message: match ? match[2] : line,
  }
}

function toLogcatPriority(priority: number) {
  if (priority <= 3) {
    return 6
  }
  if (priority === 4) {
    return 5
  }
  if (priority === 5) {
    return 4
  }
  if (priority === 6) {
    return 3
  }
  return 2
}

const pauseLogcat: IpcPauseLogcat = async function (logcatId) {
  const session = logcats[logcatId]
  if (!session) {
    return
  }
  session.logcat.pause()
  // Flush whatever is already buffered so nothing is lost while paused.
  session.batcher.flush()
}

const resumeLogcat: IpcResumeLogcat = async function (logcatId) {
  const session = logcats[logcatId]
  if (session) {
    session.logcat.resume()
  }
}

const closeLogcat: IpcCloseLogcat = async function (logcatId) {
  disposeLogcatSession(logcatId, false)
}

export function init(c: Client) {
  client = c

  handleEvent('openLogcat', openLogcat)
  handleEvent('closeLogcat', closeLogcat)
  handleEvent('pauseLogcat', pauseLogcat)
  handleEvent('resumeLogcat', resumeLogcat)
}
