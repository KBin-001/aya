import type { MockDeviceSpec } from './spec'

export interface MockNode {
  dir: boolean
  mode: number
  mtimeMs: number
  content?: string
}

export type MockFs = Map<string, MockNode>

const T0 = Date.UTC(2026, 11, 15, 8, 0, 0)

const HEADER = '[MOCK] 模拟文件，由 AYA_MOCK_DEVICE 生成，不来自真实设备。\n'

export function normalizePath(p: string): string {
  let out = p.trim().replace(/\/+/g, '/')
  if (out.length > 1 && out.endsWith('/')) out = out.slice(0, -1)
  if (out === '/sdcard' || out.startsWith('/sdcard/')) {
    out = '/storage/emulated/0' + out.slice('/sdcard'.length)
  }
  return out || '/'
}

export function parentOf(p: string): string {
  const idx = p.lastIndexOf('/')
  return idx <= 0 ? '/' : p.slice(0, idx)
}

function addDir(fs: MockFs, p: string) {
  fs.set(p, { dir: true, mode: 0o40771, mtimeMs: T0 })
}

function addFile(fs: MockFs, p: string, content: string, ageMin = 30) {
  fs.set(p, {
    dir: false,
    mode: 0o100660,
    mtimeMs: T0 - ageMin * 60_000,
    content: HEADER + content,
  })
}

function logLines(prefix: string, n: number): string {
  let out = ''
  for (let i = 0; i < n; i++) {
    out += `${prefix} line ${i + 1}: simulated debug log entry\n`
  }
  return out
}

export function buildFs(spec: MockDeviceSpec): MockFs {
  const fs: MockFs = new Map()
  for (const d of [
    '/',
    '/data',
    '/data/local',
    '/data/local/tmp',
    '/system',
    '/system/bin',
    '/vendor',
    '/proc',
    '/sys',
    '/storage',
    '/storage/emulated',
    '/storage/emulated/0',
    '/storage/emulated/0/DCIM',
    '/storage/emulated/0/Download',
    '/storage/emulated/0/Pictures',
  ]) {
    addDir(fs, d)
  }
  addFile(fs, '/system/build.prop', `ro.product.model=${spec.model}\n`)
  addFile(fs, '/vendor/README-mock.txt', 'mock vendor partition\n')
  addFile(fs, '/data/local/tmp/mock-note.txt', 'temporary mock file\n', 5)
  addFile(
    fs,
    '/storage/emulated/0/Download/mock-readme.txt',
    '这是模拟设备 ' + spec.serial + ' 的示例文件。\n'
  )
  addFile(fs, '/storage/emulated/0/DCIM/mock-photo-0001.txt', 'not a real photo\n')
  if (spec.platform === 'mtk') {
    const root = '/storage/emulated/0/debuglogger'
    addDir(fs, root)
    addDir(fs, root + '/mobilelog')
    addDir(fs, root + '/mobilelog/APLog_2026_1215_080000')
    addFile(
      fs,
      root + '/mobilelog/APLog_2026_1215_080000/main_log_1__2026_1215_080000',
      logLines('main_log', 60),
      12
    )
    addFile(
      fs,
      root + '/mobilelog/APLog_2026_1215_080000/kernel_log_1__2026_1215_080000',
      logLines('kernel_log', 80),
      12
    )
    addDir(fs, root + '/connsyslog')
    addFile(fs, root + '/connsyslog/connsys_fw_log_1.txt', logLines('connsys', 20), 12)
    addDir(fs, root + '/aee_exp')
    addFile(fs, root + '/aee_exp/db.00.NE.txt', logLines('aee', 10), 40)
  } else {
    const root = '/storage/emulated/0/ylog'
    addDir(fs, root)
    addDir(fs, root + '/ylog')
    addFile(fs, root + '/ylog/android.log', logLines('android', 70), 12)
    addFile(fs, root + '/ylog/kernel.log', logLines('kernel', 90), 12)
    addFile(fs, root + '/ylog/ylog_info.txt', 'ylog simulated index\n', 12)
  }
  return fs
}

export function childrenOf(fs: MockFs, dir: string): string[] {
  const prefix = dir === '/' ? '/' : dir + '/'
  const names: string[] = []
  for (const key of fs.keys()) {
    if (key === dir || !key.startsWith(prefix)) continue
    const rest = key.slice(prefix.length)
    if (rest && !rest.includes('/')) names.push(rest)
  }
  return names.sort()
}

export function nodeSize(node: MockNode): number {
  if (node.dir) return 4096
  return Buffer.byteLength(node.content ?? '')
}

/** Every file under `root`, as paths relative to `root`. */
export function walkFiles(fs: MockFs, root: string): string[] {
  const out: string[] = []
  const prefix = root === '/' ? '/' : root + '/'
  for (const [key, node] of fs) {
    if (!node.dir && key.startsWith(prefix)) out.push(key.slice(prefix.length))
  }
  return out.sort()
}
