import type { MockDeviceSpec } from './spec'
import {
  childrenOf,
  MockFs,
  nodeSize,
  normalizePath,
  parentOf,
} from './fs'

export const UNSUPPORTED = 'mock: command not supported'

export interface ShellCtx {
  spec: MockDeviceSpec
  fs: MockFs
  /** Milliseconds since the mock device "booted". */
  uptimeMs: number
  cwd: string
}

function tokenize(line: string): string[] {
  const out: string[] = []
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(line))) out.push(m[1] ?? m[2] ?? m[3])
  return out
}

function globToRegex(glob: string): RegExp {
  const esc = glob.replace(/[.+^$(){}|\\[\]]/g, '\\$&').replace(/\*/g, '[^/]*')
  return new RegExp('^' + esc + '$')
}

function pad2(n: number) {
  return String(n).padStart(2, '0')
}

function fmtDate(ms: number) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(
    d.getHours()
  )}:${pad2(d.getMinutes())}`
}

function modeString(mode: number, dir: boolean) {
  return (dir ? 'd' : '-') + 'rwxrwx--x'
}

/** Virtual /proc and /sys files; dynamic values depend on uptime. */
function virtualFiles(ctx: ShellCtx): Record<string, string> {
  const { spec, uptimeMs } = ctx
  const up = (uptimeMs / 1000).toFixed(2)
  const ticks = Math.floor(uptimeMs / 10)
  const cpuLine = (name: string, k: number) =>
    `${name} ${ticks * (3 + k)} 0 ${ticks * (1 + k)} ${ticks * 20} 0 0 0 0 0 0`
  const files: Record<string, string> = {
    '/proc/version': `Linux version ${spec.kernel} (mock@aya) #1 SMP PREEMPT mock-build`,
    '/proc/uptime': `${up} ${(uptimeMs / 500).toFixed(2)}`,
    '/proc/meminfo': [
      'MemTotal:        7864320 kB',
      'MemFree:         1048576 kB',
      'MemAvailable:    3145728 kB',
      'Buffers:           65536 kB',
      'Cached:          2097152 kB',
      'SwapTotal:       2097152 kB',
      'SwapFree:        2097152 kB',
    ].join('\n'),
    '/proc/stat': [
      cpuLine('cpu ', 4),
      ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => cpuLine('cpu' + i, i % 4)),
      'intr 0',
    ].join('\n'),
    '/proc/interrupts': [
      '           CPU0       CPU1',
      '  1:     ${1000 + ticks}          0     GIC  timer (mock)',
      ' 23:        512        128     GIC  mock_touch_irq',
      ' 31:         64         32     GIC  mock_charger_irq',
    ].join('\n').replace('${1000 + ticks}', String(1000 + ticks)),
    '/proc/net/unix': 'Num RefCount Protocol Flags Type St Inode Path',
    '/sys/power/wakeup_count': '4242',
    '/sys/power/state': 'freeze mem',
    '/sys/kernel/debug/gpio': [
      'gpiochip0: GPIOs 0-199, parent: platform/mock-pinctrl, mock-gpio:',
      ' gpio-12  (mock_touch_rst  ) out hi',
      ' gpio-34  (mock_lcd_bl_en  ) out hi',
      ' gpio-57  (mock_cam_pwdn   ) out lo',
    ].join('\n'),
    '/sys/kernel/debug/wakeup_sources': [
      'name\t\tactive_count\tevent_count\twakeup_count',
      'mock_alarm\t12\t12\t0',
      'mock_charger\t3\t3\t1',
    ].join('\n'),
    '/sys/kernel/debug/pinctrl/mock-pinctrl/pinmux-pins': [
      'Pinmux settings per pin',
      'pin 12 (GPIO12): mock_touch_rst (GPIO UNCLAIMED) function gpio group 12',
    ].join('\n'),
    '/sys/class/backlight/mock-bl/max_brightness': '255',
    '/sys/class/backlight/mock-bl/brightness': '128',
    '/sys/class/thermal/thermal_zone0/type': 'cpu-thermal',
    '/sys/class/thermal/thermal_zone0/temp': String(36000 + (ticks % 5) * 100),
    '/sys/class/thermal/thermal_zone1/type': 'gpu-thermal',
    '/sys/class/thermal/thermal_zone1/temp': '34500',
    '/sys/class/power_supply/battery/capacity': '78',
  }
  for (let i = 0; i < 8; i++) {
    files[`/sys/devices/system/cpu/cpu${i}/cpufreq/scaling_cur_freq`] = String(
      i < 4 ? 1800000 : 2400000
    )
  }
  return files
}

function virtualDirs(): Record<string, string[]> {
  return {
    '/sys/class/thermal': ['thermal_zone0', 'thermal_zone1'],
    '/sys/class/power_supply/battery': ['capacity', 'status'],
    '/sys/class/backlight': ['mock-bl'],
  }
}

function catCmd(args: string[], ctx: ShellCtx): string {
  const out: string[] = []
  const vfiles = virtualFiles(ctx)
  for (const arg of args) {
    const p = normalizePath(arg.startsWith('/') ? arg : ctx.cwd + '/' + arg)
    if (p.includes('*')) {
      const re = globToRegex(p)
      const keys = Object.keys(vfiles).filter((k) => re.test(k)).sort()
      for (const k of keys) out.push(vfiles[k])
      continue
    }
    if (p in vfiles) {
      out.push(vfiles[p])
      continue
    }
    const node = ctx.fs.get(p)
    if (!node) out.push(`cat: ${arg}: No such file or directory`)
    else if (node.dir) out.push(`cat: ${arg}: Is a directory`)
    else out.push(node.content ?? '')
  }
  return out.join('\n')
}

function lsCmd(args: string[], ctx: ShellCtx): string {
  const flags = args.filter((a) => a.startsWith('-')).join('')
  const paths = args.filter((a) => !a.startsWith('-'))
  const long = flags.includes('l')
  const showAll = flags.includes('a') || flags.includes('A')
  const only1 = flags.includes('1')
  const dirOnly = flags.includes('d')
  const target = normalizePath(
    paths[0] ? (paths[0].startsWith('/') ? paths[0] : ctx.cwd + '/' + paths[0]) : ctx.cwd
  )
  const vdirs = virtualDirs()
  if (target in vdirs) return vdirs[target].join('\n')
  const node = ctx.fs.get(target)
  const vfiles = virtualFiles(ctx)
  if (!node) {
    if (target in vfiles) return target
    return `ls: ${paths[0] ?? target}: No such file or directory`
  }
  const row = (name: string, n: typeof node) =>
    long
      ? `${modeString(n.mode, n.dir)} 1 root sdcard_rw ${nodeSize(n)} ${fmtDate(
          n.mtimeMs
        )} ${name}`
      : name
  if (dirOnly || !node.dir) return row(paths[0] ?? target, node)
  const names = childrenOf(ctx.fs, target)
  const rows = names.map((name) =>
    row(name, ctx.fs.get((target === '/' ? '' : target) + '/' + name)!)
  )
  if (showAll && long) {
    rows.unshift(row('.', node), row('..', node))
  }
  return rows.join(only1 || long ? '\n' : '  ')
}

const PROCESSES = [
  [1, 'root', 'init', 0.0, 4096],
  [567, 'system', 'surfaceflinger', 1.8, 84000],
  [1234, 'system', 'system_server', 3.2, 420000],
  [2345, 'u0_a45', 'com.android.systemui', 2.1, 210000],
  [3456, 'u0_a88', 'com.mock.app.one', 0.7, 98000],
  [4567, 'u0_a89', 'com.mock.app.two', 0.2, 72000],
] as const

export const MOCK_PROCESS_PIDS = PROCESSES.map(([pid, , name]) => ({
  pid,
  name,
}))

function topCmd(args: string[]): string {
  const cols: string[] = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '-o' && args[i + 1]) cols.push(args[++i])
  }
  const order = cols.length ? cols : ['pid', 'user', 'name']
  const value = (p: (typeof PROCESSES)[number], col: string) => {
    switch (col) {
      case 'pid':
        return String(p[0])
      case 'user':
        return p[1]
      case 'name':
        return p[2]
      case 'args':
        return p[2]
      case '%cpu':
        return p[3].toFixed(1)
      case 'time+':
        return '0:0' + (p[0] % 10) + '.00'
      case 'res':
        return Math.round(p[4] / 1024) + 'M'
      default:
        return '-'
    }
  }
  const lines = [
    'Tasks: 6 total (mock)',
    order.map((c) => c.toUpperCase()).join(' '),
  ]
  for (const p of PROCESSES) lines.push(order.map((c) => value(p, c)).join('  '))
  return lines.join('\n')
}

export const MOCK_PACKAGES = [
  ['com.mock.app.one', 'Mock App One', '1.0.0', 21, 34],
  ['com.mock.app.two', 'Mock App Two', '2.3.1', 24, 34],
  ['com.android.settings', 'Settings (mock)', '14', 34, 34],
] as const

function runSimple(tokens: string[], ctx: ShellCtx): string {
  const [cmd, ...args] = tokens
  const { spec } = ctx
  switch (cmd) {
    case undefined:
      return ''
    case 'echo':
      return args.join(' ')
    case 'getprop': {
      if (!args[0]) {
        return Object.entries(spec.props)
          .map(([k, v]) => `[${k}]: [${v}]`)
          .join('\n')
      }
      return spec.props[args[0]] ?? ''
    }
    case 'uname':
      return args[0] === '-r'
        ? spec.kernel
        : `Linux localhost ${spec.kernel} #1 SMP PREEMPT mock aarch64`
    case 'id':
      return 'uid=0(root) gid=0(root) groups=0(root) context=u:r:su:s0'
    case 'whoami':
      return 'root'
    case 'pwd':
      return ctx.cwd
    case 'date':
      return new Date(Date.UTC(2026, 11, 15, 8, 0, 0) + ctx.uptimeMs).toString()
    case 'uptime':
      return ` up ${Math.floor(ctx.uptimeMs / 60000)} min, load average: 0.10, 0.08, 0.05 (mock)`
    case 'cat':
      return catCmd(args, ctx)
    case 'ls':
      return lsCmd(args, ctx)
    case 'wm':
      return args[0] === 'size'
        ? 'Physical size: 1080x2400'
        : args[0] === 'density'
          ? 'Physical density: 420'
          : UNSUPPORTED
    case 'settings':
      if (args[0] === 'get' && args[2] === 'font_scale') return '1.0'
      if (args[0] === 'get' && args[2] === 'screen_brightness') return '128'
      return UNSUPPORTED
    case 'ip':
      return args.join(' ') === 'addr show wlan0'
        ? [
            '3: wlan0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500',
            '    link/ether 02:00:00:aa:bb:01 brd ff:ff:ff:ff:ff:ff',
            '    inet 192.0.2.10/24 brd 192.0.2.255 scope global wlan0',
          ].join('\n')
        : UNSUPPORTED
    case 'dumpsys':
      switch (args[0]) {
        case 'wifi':
          return 'mWifiInfo SSID: "MOCK-WiFi", BSSID: 02:00:00:aa:bb:02, MAC: 02:00:00:aa:bb:01,'
        case 'battery':
          return [
            'Current Battery Service state:',
            '  AC powered: false',
            '  USB powered: true',
            '  status: 2',
            '  health: 2',
            '  present: true',
            '  level: 78',
            '  scale: 100',
            '  voltage: 4012',
            '  temperature: 285',
            '  technology: Li-ion (mock)',
          ].join('\n')
        case 'diskstats':
          return [
            'Latency: 12ms [512B Data Write]',
            'Data-Free: 52428800K / 125829120K total = 41% free',
            'System-Free: 1048576K / 2097152K total = 50% free',
          ].join('\n')
        default:
          return UNSUPPORTED
      }
    case 'top':
      return topCmd(args)
    case 'pm':
      if (args[0] === 'list' && args[1] === 'packages') {
        return MOCK_PACKAGES.map(([p]) => 'package:' + p).join('\n')
      }
      return UNSUPPORTED
    case 'am':
      return args[0] === 'get-current-user' ? '0' : UNSUPPORTED
    case 'dmesg':
      return [
        `[    0.000000] mock: Linux version ${spec.kernel}`,
        '[    1.234567] mock: charger: simulated battery 78%',
        '[    2.345678] mock: touch tp: simulated firmware ready',
      ].join('\n')
    case 'mkdir': {
      for (const a of args.filter((x) => !x.startsWith('-'))) {
        const p = normalizePath(a)
        ctx.fs.set(p, { dir: true, mode: 0o40771, mtimeMs: Date.now() })
      }
      return ''
    }
    case 'rm': {
      const recursive = args.some((a) => a.startsWith('-') && a.includes('r'))
      for (const a of args.filter((x) => !x.startsWith('-'))) {
        const p = normalizePath(a)
        if (!ctx.fs.has(p)) return `rm: ${a}: No such file or directory`
        for (const key of [...ctx.fs.keys()]) {
          if (key === p || (recursive && key.startsWith(p + '/'))) ctx.fs.delete(key)
        }
      }
      return ''
    }
    case 'mv': {
      const [from, to] = args.filter((x) => !x.startsWith('-')).map(normalizePath)
      const node = ctx.fs.get(from)
      if (!node) return `mv: ${from}: No such file or directory`
      for (const key of [...ctx.fs.keys()]) {
        if (key === from || key.startsWith(from + '/')) {
          ctx.fs.set(to + key.slice(from.length), ctx.fs.get(key)!)
          ctx.fs.delete(key)
        }
      }
      return ''
    }
    case 'uiautomator': {
      const target = normalizePath(args[args.length - 1] || '/data/local/tmp/dump.xml')
      ctx.fs.set(target, {
        dir: false,
        mode: 0o100660,
        mtimeMs: Date.now(),
        content: [
          '<?xml version="1.0" encoding="UTF-8"?>',
          '<hierarchy rotation="0">',
          '  <node index="0" text="" class="android.widget.FrameLayout" package="com.mock.app.one" bounds="[0,0][1080,2400]" x="0" y="0" width="1080" height="2400">',
          '    <node index="0" text="模拟界面" class="android.widget.TextView" package="com.mock.app.one" bounds="[100,200][980,320]" x="100" y="200" width="880" height="120" />',
          '  </node>',
          '</hierarchy>',
        ].join('\n'),
      })
      return `UI hierchary dumped to: ${target}`
    }
    default:
      return UNSUPPORTED
  }
}

function applyFilter(stage: string[], input: string): string {
  const [cmd, ...args] = stage
  const lines = input.split('\n')
  if (cmd === 'grep') {
    let max = Infinity
    let ignoreCase = false
    const rest: string[] = []
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '-m') max = Number(args[++i])
      else if (args[i].startsWith('-m')) max = Number(args[i].slice(2))
      else if (args[i] === '-i') ignoreCase = true
      else if (args[i].startsWith('-')) continue
      else rest.push(args[i])
    }
    let re: RegExp
    try {
      re = new RegExp(rest[0] ?? '', ignoreCase ? 'i' : '')
    } catch {
      return ''
    }
    return lines.filter((l) => re.test(l)).slice(0, max).join('\n')
  }
  if (cmd === 'head') {
    const n = Number(args[args.indexOf('-n') + 1]) || 10
    return lines.slice(0, n).join('\n')
  }
  if (cmd === 'tail') {
    const n = Number(args[args.indexOf('-n') + 1]) || 10
    return lines.slice(-n).join('\n')
  }
  return UNSUPPORTED
}

/** Run one command line (supports `;`, `&&`, and `|` into grep/head/tail). */
export function runMockLine(line: string, ctx: ShellCtx): string {
  const trimmed = line.trim()
  if (!trimmed) return ''
  const outputs: string[] = []
  for (const part of trimmed.split(/\s*(?:;|&&)\s*/)) {
    const cleaned = part.replace(/2>\s*\/dev\/null/g, '').trim()
    if (!cleaned) continue
    const stages = cleaned.split(/\s*\|\s*/).map(tokenize)
    if (stages[0][0] === 'cd') {
      const target = stages[0][1] ?? '/'
      const p = normalizePath(target.startsWith('/') ? target : ctx.cwd + '/' + target)
      const node = ctx.fs.get(p)
      if (node?.dir) ctx.cwd = p
      else outputs.push(`cd: ${target}: No such file or directory`)
      continue
    }
    let out = runSimple(stages[0], ctx)
    for (const stage of stages.slice(1)) out = applyFilter(stage, out)
    outputs.push(out)
  }
  return outputs.join('\n')
}

/** Shell script as sent by base.shell(): one command per line. */
export function runMockScript(script: string, ctx: ShellCtx): string {
  return script
    .split('\n')
    .map((line) => runMockLine(line.replace(/^echo "aya_separator"$/, 'echo aya_separator'), ctx))
    .join('\n')
}

export { parentOf }
