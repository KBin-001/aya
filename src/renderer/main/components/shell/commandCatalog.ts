export type CommandCategory =
  | 'adb'
  | 'props'
  | 'gpio'
  | 'irq'
  | 'power'
  | 'thermal'
  | 'display'
  | 'files'
  | 'kernel'

export interface CatalogCommand {
  id: string
  category: CommandCategory
  title: string
  command: string
  /** Optional parameter template shown in UI; user edits before fill/run. */
  template?: string
}

export const CATEGORY_LABEL: Record<CommandCategory, string> = {
  adb: '常用 ADB',
  props: '设备属性',
  gpio: 'GPIO / Pinmux',
  irq: 'IRQ / Interrupt',
  power: 'Power / Suspend',
  thermal: 'Thermal',
  display: 'LCD / Backlight',
  files: '文件操作',
  kernel: 'Kernel',
}

export const COMMAND_CATALOG: CatalogCommand[] = [
  { id: 'getprop', category: 'props', title: '全部属性', command: 'getprop' },
  {
    id: 'platform',
    category: 'props',
    title: 'Board 平台',
    command: 'getprop ro.board.platform',
  },
  {
    id: 'fingerprint',
    category: 'props',
    title: 'Build Fingerprint',
    command: 'getprop ro.build.fingerprint',
  },
  {
    id: 'gpio',
    category: 'gpio',
    title: 'GPIO 状态',
    command: 'cat /sys/kernel/debug/gpio',
  },
  {
    id: 'pinmux',
    category: 'gpio',
    title: 'Pinmux (MTK)',
    command: 'cat /sys/kernel/debug/pinctrl/*/pinmux-pins 2>/dev/null | head -n 80',
  },
  {
    id: 'irq',
    category: 'irq',
    title: '中断计数',
    command: 'cat /proc/interrupts',
  },
  {
    id: 'wakeup',
    category: 'power',
    title: 'wakeup_count',
    command: 'cat /sys/power/wakeup_count',
  },
  {
    id: 'wakeup-sources',
    category: 'power',
    title: 'wakeup sources',
    command: 'cat /sys/kernel/debug/wakeup_sources 2>/dev/null | head -n 40',
  },
  {
    id: 'dmesg-suspend',
    category: 'power',
    title: 'dmesg suspend',
    command: "dmesg | grep -iE 'suspend|resume|wakeup' | tail -n 50",
  },
  {
    id: 'thermal',
    category: 'thermal',
    title: 'thermal zones',
    command: 'cat /sys/class/thermal/thermal_zone*/temp 2>/dev/null',
  },
  {
    id: 'backlight',
    category: 'display',
    title: '背光亮度',
    command: 'cat /sys/class/backlight/*/brightness 2>/dev/null',
  },
  {
    id: 'dumpsys-display',
    category: 'display',
    title: 'dumpsys display',
    command: 'dumpsys display | head -n 60',
  },
  {
    id: 'ls-data',
    category: 'files',
    title: '列出 /data/local/tmp',
    command: 'ls -l /data/local/tmp',
  },
  {
    id: 'df',
    category: 'files',
    title: '磁盘占用',
    command: 'df -h',
  },
  {
    id: 'uname',
    category: 'kernel',
    title: '内核版本',
    command: 'uname -a',
  },
  {
    id: 'dmesg',
    category: 'kernel',
    title: 'dmesg 尾部',
    command: 'dmesg | tail -n 80',
  },
  {
    id: 'adb-root',
    category: 'adb',
    title: 'id / 谁在跑',
    command: 'id; getprop service.adb.root',
  },
  {
    id: 'custom-path',
    category: 'files',
    title: '读取路径（模板）',
    command: 'cat /sys/power/state',
    template: 'cat {{path}}',
  },
]
