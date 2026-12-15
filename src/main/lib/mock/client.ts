import { Readable } from 'node:stream'
import { EventEmitter } from 'node:events'
import { isMockSerial } from 'common/mock'
import { MockLogStream } from './logs'
import { mockScreenshotPng } from './png'
import { normalizePath, childrenOf, nodeSize } from './fs'
import type { MockWorld } from './world'

const MAX_PUSH_BYTES = 1024 * 1024

function enoent(path: string) {
  const err: any = new Error(`No such file or directory: ${path}`)
  err.code = 'ENOENT'
  return err
}

function unsupported(what: string): never {
  throw new Error(`mock: ${what} not supported`)
}

/** The subset of adbkit's DeviceClient the app uses, backed by a MockWorld. */
export function mockDeviceClient(world: MockWorld, serial: string) {
  const ent = (path: string, node: { dir: boolean; mode: number; mtimeMs: number; content?: string }) => ({
    name: path.slice(path.lastIndexOf('/') + 1),
    mode: node.mode,
    size: nodeSize(node),
    mtimeMs: node.mtimeMs,
    isFile: () => !node.dir,
    isDirectory: () => node.dir,
  })

  return {
    serial,
    async getProperties() {
      return { ...world.require(serial).spec.props }
    },
    async shell(command: string) {
      const out = world.runShell(serial, command)
      return Readable.from([Buffer.from(out + '\n')])
    },
    async screencap() {
      const spec = world.require(serial).spec
      return Readable.from([mockScreenshotPng(spec.serial, spec.platform === 'mtk' ? 0 : 1)])
    },
    async stat(path: string) {
      const fs = world.fsOf(serial)
      const p = normalizePath(path)
      const node = fs.get(p)
      if (!node) throw enoent(path)
      return ent(p, node)
    },
    async readdir(path: string) {
      const fs = world.fsOf(serial)
      const p = normalizePath(path)
      const node = fs.get(p)
      if (!node || !node.dir) throw enoent(path)
      return childrenOf(fs, p).map((name) => {
        const full = (p === '/' ? '' : p) + '/' + name
        return ent(full, fs.get(full)!)
      })
    },
    async pull(path: string) {
      const fs = world.fsOf(serial)
      const node = fs.get(normalizePath(path))
      if (!node || node.dir) throw enoent(path)
      const data = Buffer.from(node.content ?? '')
      const stream: any = new Readable({ read() {} })
      stream.cancel = () => stream.destroy()
      setImmediate(() => {
        stream.emit('progress', { bytesTransferred: data.length })
        stream.push(data)
        stream.push(null)
      })
      return stream
    },
    async push(src: string, dest: string) {
      const { default: nodeFs } = await import('node:fs')
      const fs = world.fsOf(serial)
      const transfer: any = new EventEmitter()
      transfer.cancel = () => {}
      setImmediate(() => {
        try {
          const buf = nodeFs.readFileSync(src)
          if (buf.length > MAX_PUSH_BYTES) throw new Error('mock: push limited to 1 MB')
          fs.set(normalizePath(dest), {
            dir: false,
            mode: 0o100660,
            mtimeMs: Date.now(),
            content: buf.toString('utf8'),
          })
          transfer.emit('progress', { bytesTransferred: buf.length })
          transfer.emit('end')
        } catch (err) {
          transfer.emit('error', err)
        }
      })
      return transfer
    },
    async openLogcat() {
      world.require(serial)
      const stream = new MockLogStream(world, serial, 'logcat')
      stream.begin()
      return stream
    },
    async clear() {
      return unsupported('clear package')
    },
    async uninstall() {
      return unsupported('uninstall')
    },
    async startActivity() {
      return unsupported('start activity')
    },
    async listForwards() {
      return []
    },
    async forward() {
      return unsupported('port forward')
    },
    async listReverses() {
      return []
    },
    async reverse() {
      return unsupported('reverse')
    },
    async transport() {
      return unsupported('raw transport')
    },
  }
}

/**
 * Wrap the real adbkit client: mock serials go to the MockWorld, everything
 * else (including the real device list) is untouched.
 */
export function createMockClient<T extends object>(real: T, world: MockWorld): T {
  return new Proxy(real, {
    get(target: any, prop) {
      if (prop === 'listDevices') {
        return async () => {
          let list: any[] = []
          try {
            list = await target.listDevices()
          } catch {
            // No usable adb binary: mock mode still has its own devices.
          }
          return [
            ...list,
            ...world.connectedSerials().map((id) => ({ id, type: 'device' })),
          ]
        }
      }
      if (prop === 'getDevice') {
        return (id: string) =>
          isMockSerial(id) ? mockDeviceClient(world, id) : target.getDevice(id)
      }
      const value = target[prop]
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}
