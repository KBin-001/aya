import Emitter from 'licia/Emitter'
import { runMockLine } from './shell'
import type { MockWorld } from './world'

const MAX_LINE = 2000

/** Plays the AdbPty role (data/close events, write/resize/kill) for a mock device. */
export class MockPty extends Emitter {
  private buffer = ''
  private cwd = '/'
  private killed = false
  private bannerSent = false
  private unsubscribe: () => void

  constructor(private world: MockWorld, private serial: string) {
    super()
    this.unsubscribe = world.onChange(() => {
      if (!world.isConnected(serial)) {
        this.out('\r\n\x1b[31m[mock] 设备已断开: ' + serial + '\x1b[0m\r\n')
        this.kill()
      }
    })
  }

  init() {
    setTimeout(() => {
      if (!this.bannerSent && !this.killed) {
        this.bannerSent = true
        // One short line — avoid wrap looking like a duplicated tip
        this.out(
          '\x1b[33m[MOCK] 模拟 shell · ' + this.serial + '（非真实设备）\x1b[0m\r\n'
        )
      }
      this.prompt()
    }, 80)
  }

  private out(text: string) {
    if (!this.killed) this.emit('data', text)
  }

  private prompt() {
    this.out(
      '\x1b]633;AYA;0;' + this.cwd + '\x07\x1b[38;2;37;99;235m' + this.serial + ':' + this.cwd + ' # \x1b[0m'
    )
  }

  write(data: string) {
    if (this.killed) return
    for (const ch of data) {
      if (ch === '\r' || ch === '\n') {
        this.run(this.buffer)
        this.buffer = ''
      } else if (ch === '\x7f' || ch === '\b') {
        if (this.buffer) {
          this.buffer = this.buffer.slice(0, -1)
          this.out('\b \b')
        }
      } else if (ch === '\x03') {
        this.buffer = ''
        this.out('^C\r\n')
        this.prompt()
      } else if (ch >= ' ' && this.buffer.length < MAX_LINE) {
        this.buffer += ch
        this.out(ch)
      }
    }
  }

  private run(line: string) {
    this.out('\r\n')
    const cmd = line.trim()
    if (cmd === 'exit') {
      this.kill()
      return
    }
    if (cmd === 'clear') {
      this.out('\x1b[2J\x1b[H')
      this.prompt()
      return
    }
    if (cmd) {
      let text: string
      try {
        const ctx = this.world.shellCtx(this.serial)
        ctx.cwd = this.cwd
        text = runMockLine(cmd, ctx)
        this.cwd = ctx.cwd
      } catch (err) {
        text = err instanceof Error ? err.message : String(err)
      }
      if (text) this.out(text.replace(/\r?\n/g, '\r\n') + '\r\n')
      this.out('\x1b[2m· 模拟输出\x1b[0m\r\n')
    }
    this.prompt()
  }

  /** No terminal geometry to resize in the mock shell. */
  resize() {}

  kill() {
    if (this.killed) return
    this.killed = true
    this.unsubscribe()
    this.emit('close')
  }
}
