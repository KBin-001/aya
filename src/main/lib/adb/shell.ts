import { StringDecoder } from 'node:string_decoder'
import types from 'licia/types'
import Emitter from 'licia/Emitter'
import uniqId from 'licia/uniqId'
import * as window from 'share/main/lib/window'
import { Client } from '@devicefarmer/adbkit'
import { handleEvent } from 'share/main/lib/util'
import { mockActive, getMockWorld, MockPty } from '../mock'
import {
  IpcCreateShell,
  IpcKillShell,
  IpcResizeShell,
  IpcWriteShell,
} from 'common/types'

let client: Client

// Keep Android's default interactive setup and report the effective UID and
// path at each primary prompt. Older transports still use the stock shell.
const shellStartup = [
  "ENV=/proc/self/fd/3 exec /system/bin/sh -il 3<<'AYA_SHELL'",
  "unset ENV",
  "[ ! -r /system/etc/mkshrc ] || . /system/etc/mkshrc",
  "PS1='$(case \"$PWD\" in *[[:cntrl:]]*) aya_cwd=;; *) aya_cwd=$PWD;; esac; printf \"\\033]633;AYA;%s;%s\\007\" \"${EUID:-${USER_ID:-$(id -u)}}\" \"$aya_cwd\")'\"$PS1\"",
  'exec 3<&-',
  'AYA_SHELL',
].join('\n')

class ShellProtocol {
  static STDIN = 0
  static STDOUT = 1
  static STDERR = 2
  static EXIT = 3
  static CLOSE_STDIN = 4
  static WINDOW_SIZE_CHANGE = 5

  static encodeData(id, data) {
    data = Buffer.from(data, 'utf8')
    const buf = Buffer.alloc(5 + data.length)
    buf.writeUInt8(id, 0)
    buf.writeUInt32LE(data.length, 1)
    data.copy(buf, 5)

    return buf
  }

  static decodeData(buf) {
    const result: Array<{
      id: number
      data: Buffer
    }> = []

    for (let i = 0, len = buf.length; i < len; ) {
      if (len - i < 5) {
        break
      }
      const id = buf.readUInt8(i)
      const dataLen = buf.readUInt32LE(i + 1)
      if (len - i - 5 < dataLen) {
        break
      }
      const data = buf.slice(i + 5, i + 5 + dataLen)
      result.push({
        id,
        data,
      })
      i += 5 + dataLen
    }

    return result
  }

  static getPacketLength(buf) {
    if (buf.length < 5) {
      return 0
    }
    return 5 + buf.readUInt32LE(1)
  }
}

class Protocol {
  static OKAY = 'OKAY'

  static encodeLength(length) {
    return length.toString(16).padStart(4, '0').toUpperCase()
  }

  static encodeData(data) {
    const len = Protocol.encodeLength(data.length)
    return Buffer.concat([Buffer.from(len), data])
  }
}

class AdbPty extends Emitter {
  private connection: any
  private useV2 = true
  private readBuffer = Buffer.alloc(0)
  private readonly stdoutDecoder = new StringDecoder('utf8')
  private readonly stderrDecoder = new StringDecoder('utf8')
  private killed = false
  private closed = false
  private socket: any = null
  private readonly onReadable = () => {
    if (this.closed) {
      return
    }
    const socket = this.socket
    if (!socket) {
      return
    }
    const buf = socket.read()
    if (!buf) {
      return
    }
    if (this.useV2) {
      this.readBuffer = Buffer.concat([this.readBuffer, buf])
      const packetEnd = this.getPacketEnd()
      if (packetEnd === 0) {
        return
      }
      const packets = ShellProtocol.decodeData(
        this.readBuffer.slice(0, packetEnd)
      )
      this.readBuffer = this.readBuffer.slice(packetEnd)
      for (let i = 0, len = packets.length; i < len; i++) {
        const { id, data } = packets[i]
        if (id === ShellProtocol.STDOUT || id === ShellProtocol.STDERR) {
          const decoder =
            id === ShellProtocol.STDOUT
              ? this.stdoutDecoder
              : this.stderrDecoder
          this.emit('data', decoder.write(data))
        } else if (id === ShellProtocol.EXIT) {
          this.kill()
        }
      }
    } else {
      this.emit('data', this.stdoutDecoder.write(buf))
    }
  }
  private readonly onSocketEnd = () => {
    this.handleClose()
  }
  private getPacketEnd() {
    let end = 0
    while (end < this.readBuffer.length) {
      const packetLen = ShellProtocol.getPacketLength(
        this.readBuffer.slice(end)
      )
      if (!packetLen || this.readBuffer.length - end < packetLen) {
        break
      }
      end += packetLen
    }
    return end
  }
  constructor(connection: any) {
    super()

    this.connection = connection
  }
  async init(useV2 = true) {
    const { connection } = this

    this.useV2 = useV2
    const protocol = useV2 ? 'shell,v2,pty:' + shellStartup : 'shell:'
    connection.write(Protocol.encodeData(Buffer.from(protocol)))
    const result = await connection.parser.readAscii(4)
    if (result !== Protocol.OKAY) {
      throw new Error('Failed to create shell')
    }

    const { socket } = connection
    this.socket = socket
    socket.on('readable', this.onReadable)
    socket.on('close', this.onSocketEnd)
    socket.on('error', this.onSocketEnd)
  }
  private handleClose() {
    if (this.closed) {
      return
    }
    this.closed = true
    this.killed = true
    this.detachSocketListeners()
    this.emit('close')
  }
  private detachSocketListeners() {
    const socket = this.socket
    if (!socket) {
      return
    }
    this.socket = null
    if (typeof socket.removeListener === 'function') {
      socket.removeListener('readable', this.onReadable)
      socket.removeListener('close', this.onSocketEnd)
      socket.removeListener('error', this.onSocketEnd)
    }
  }
  resize(cols: number, rows: number) {
    if (this.killed) {
      return
    }
    if (this.useV2) {
      this.connection.socket.write(
        ShellProtocol.encodeData(
          ShellProtocol.WINDOW_SIZE_CHANGE,
          Buffer.from(`${rows}x${cols},0x0\0`)
        )
      )
    }
  }
  write(data: string) {
    if (this.killed) {
      return
    }
    if (this.useV2) {
      this.connection.socket.write(
        ShellProtocol.encodeData(ShellProtocol.STDIN, Buffer.from(data))
      )
    } else {
      this.connection.socket.write(Buffer.from(data))
    }
  }
  kill() {
    if (this.killed) {
      return
    }
    this.killed = true
    try {
      this.connection.end()
    } catch {
      this.handleClose()
    }
  }
}

const ptys: types.PlainObj<AdbPty> = {}

const createShell: IpcCreateShell = async function (deviceId) {
  if (mockActive(deviceId)) {
    const world = getMockWorld()
    world.require(deviceId)
    const pty = new MockPty(world, deviceId)
    const sessionId = uniqId('shell')
    const stored = pty as unknown as AdbPty
    pty.on('data', (data) => {
      if (ptys[sessionId] === stored) {
        window.sendTo('main', 'shellData', sessionId, data)
      }
    })
    pty.on('close', () => {
      if (ptys[sessionId] === stored) {
        delete ptys[sessionId]
        window.sendTo('main', 'shellClose', sessionId)
      }
    })
    ptys[sessionId] = stored
    pty.init()
    return sessionId
  }
  const device = await client.getDevice(deviceId)
  const sessionId = uniqId('shell')
  const bind = (pty: AdbPty) => {
    // 必须在 init() 之前绑定 data/close 监听：
    // 设备握手完成后可能立刻返回首个提示符，晚挂监听会丢掉这一段输出。
    pty.on('data', (data) => {
      if (ptys[sessionId] === pty) {
        window.sendTo('main', 'shellData', sessionId, data)
      }
    })
    pty.on('close', () => {
      if (ptys[sessionId] === pty) {
        delete ptys[sessionId]
        window.sendTo('main', 'shellClose', sessionId)
      }
    })
  }

  const transport = await device.transport()
  let adbPty = new AdbPty(transport)
  ptys[sessionId] = adbPty
  bind(adbPty)
  try {
    await adbPty.init()
  } catch {
    // 设备/旧版 adb 不支持 shell v2 时，回退到传统 shell 通道。
    // 先解除旧连接与 session 的绑定，避免旧连接异步 close 误发 shellClose
    // 把刚初始化好的回退会话判死。
    const failedPty = adbPty
    if (ptys[sessionId] === failedPty) {
      delete ptys[sessionId]
    }
    failedPty.kill()
    const fallbackTransport = await device.transport()
    adbPty = new AdbPty(fallbackTransport)
    ptys[sessionId] = adbPty
    bind(adbPty)
    try {
      await adbPty.init(false)
    } catch (err) {
      // 回退同样失败时清理半初始化会话，避免在 ptys 中残留死连接。
      if (ptys[sessionId] === adbPty) {
        delete ptys[sessionId]
      }
      adbPty.kill()
      throw err
    }
  }

  return sessionId
}

const writeShell: IpcWriteShell = async function (sessionId, data) {
  ptys[sessionId]?.write(data)
}

const resizeShell: IpcResizeShell = async function (sessionId, cols, rows) {
  ptys[sessionId]?.resize(cols, rows)
}

const killShell: IpcKillShell = async function (sessionId) {
  const pty = ptys[sessionId]
  // 先解除绑定再销毁，显式关闭不会触发 shellClose 通知，避免渲染端误重连。
  delete ptys[sessionId]
  pty?.kill()
}

export function init(c: Client) {
  client = c

  handleEvent('createShell', createShell)
  handleEvent('writeShell', writeShell)
  handleEvent('resizeShell', resizeShell)
  handleEvent('killShell', killShell)
}
