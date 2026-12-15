import fs from 'fs-extra'
import path from 'node:path'
import { normalizePath, walkFiles } from './fs'
import { UNSUPPORTED } from './shell'
import type { MockWorld } from './world'

export interface MockSpawnResult {
  stdout: string
  stderr: string
  code: number | null
}

export interface MockPullOptions {
  /** Delay between files so progress is observable; 0 in tests. */
  delayMs?: number
  onLine?: (line: string) => void
  isCancelled?: () => boolean
}

export const DEFAULT_PULL_DELAY_MS = 900

const sleep = (ms: number) =>
  ms > 0 ? new Promise<void>((r) => setTimeout(r, ms)) : Promise.resolve()

/** Copy a mock directory (or file) to `dest` on disk, reporting adb-style progress. */
export async function mockPull(
  world: MockWorld,
  serial: string,
  src: string,
  dest: string,
  opts: MockPullOptions = {}
): Promise<MockSpawnResult & { cancelled: boolean }> {
  const delayMs = opts.delayMs ?? DEFAULT_PULL_DELAY_MS
  const emit = (line: string) => opts.onLine?.(line)
  let stdout = ''
  const say = (line: string) => {
    stdout += line + '\n'
    emit(line)
  }
  try {
    const fsMap = world.fsOf(serial)
    const root = normalizePath(src)
    const node = fsMap.get(root)
    if (!node) {
      return { stdout, stderr: `adb: error: failed to stat remote object '${src}': No such file or directory`, code: 1, cancelled: false }
    }
    const rels = node.dir ? walkFiles(fsMap, root) : [path.posix.basename(root)]
    await fs.ensureDir(dest)
    say(`[mock] pulling ${rels.length} file(s) from ${src}`)
    for (let i = 0; i < rels.length; i++) {
      if (opts.isCancelled?.()) {
        return { stdout, stderr: '', code: 1, cancelled: true }
      }
      if (world.consumeExportFailure()) {
        const msg = 'mock: simulated pull failure (adb: error: failed to read copy response)'
        say(`[mock] ${msg}`)
        return { stdout, stderr: msg, code: 1, cancelled: false }
      }
      world.require(serial)
      const rel = rels[i]
      const filePath = node.dir ? root + '/' + rel : root
      const file = fsMap.get(filePath)!
      const target = path.join(dest, rel)
      await fs.ensureDir(path.dirname(target))
      await fs.writeFile(target, file.content ?? '')
      const pct = Math.round(((i + 1) / rels.length) * 100)
      say(`[${String(pct).padStart(3)}%] ${filePath}`)
      await sleep(delayMs)
    }
    await fs.writeFile(
      path.join(dest, 'MOCK_EXPORT_README.txt'),
      `模拟导出 (AYA_MOCK_DEVICE)\n设备: ${serial}\n来源: ${src}\n文件数: ${rels.length}\n以上文件均为模拟内容，不来自真实设备。\n`
    )
    say(`[mock] ${rels.length} files pulled`)
    return { stdout, stderr: '', code: 0, cancelled: false }
  } catch (err) {
    return {
      stdout,
      stderr: err instanceof Error ? err.message : String(err),
      code: 1,
      cancelled: false,
    }
  }
}

/** Emulate the `adb -s <serial> ...` calls the app makes through spawnAdb. */
export async function mockSpawnAdb(
  world: MockWorld,
  args: string[]
): Promise<MockSpawnResult> {
  const sIdx = args.indexOf('-s')
  const serial = sIdx >= 0 ? args[sIdx + 1] : ''
  const rest = sIdx >= 0 ? args.slice(sIdx + 2) : args
  if (!world.isConnected(serial)) {
    return { stdout: '', stderr: `adb: device '${serial}' not found`, code: 1 }
  }
  const [cmd, ...cmdArgs] = rest
  switch (cmd) {
    case 'shell': {
      const out = world.runShell(serial, cmdArgs.join(' '))
      const failed = /^(ls|cat|rm|mv): .*(No such file|Is a directory)/.test(out)
      return failed
        ? { stdout: '', stderr: out, code: 1 }
        : { stdout: out + '\n', stderr: '', code: 0 }
    }
    case 'root':
      return { stdout: 'adbd is already running as root\n', stderr: '', code: 0 }
    case 'wait-for-device':
      return { stdout: '', stderr: '', code: 0 }
    case 'pull': {
      const r = await mockPull(world, serial, cmdArgs[0], cmdArgs[1], { delayMs: 0 })
      return { stdout: r.stdout, stderr: r.stderr, code: r.code }
    }
    default:
      return { stdout: '', stderr: UNSUPPORTED + ': adb ' + (cmd ?? ''), code: 1 }
  }
}
