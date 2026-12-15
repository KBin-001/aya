/** Left sidebar navigation — single global module nav (design review #1). */
export type NavId =
  | 'overview'
  | 'shell'
  | 'logcat'
  | 'file'
  | 'performance'
  | 'screenshot'
  | 'tools'
  | 'settings'

export type PanelId =
  | 'overview'
  | 'shell'
  | 'logcat'
  | 'file'
  | 'performance'
  | 'screenshot'
  | 'application'
  | 'process'
  | 'layout'
  | 'webview'

export interface NavItem {
  id: NavId
  labelKey: string
  icon: string
  panel?: PanelId
  children?: Array<{ id: PanelId; labelKey: string; icon: string }>
}

export const PRIMARY_NAV: NavItem[] = [
  { id: 'overview', labelKey: 'deviceHome', icon: 'home', panel: 'overview' },
  { id: 'shell', labelKey: 'shell', icon: 'terminal', panel: 'shell' },
  { id: 'logcat', labelKey: 'logcat', icon: 'scrollText', panel: 'logcat' },
  { id: 'file', labelKey: 'file', icon: 'folder', panel: 'file' },
  { id: 'performance', labelKey: 'performance', icon: 'activity', panel: 'performance' },
  { id: 'screenshot', labelKey: 'screenWorkspace', icon: 'monitor', panel: 'screenshot' },
  {
    id: 'tools',
    labelKey: 'moreTools',
    icon: 'wrench',
    children: [
      { id: 'application', labelKey: 'application', icon: 'package' },
      { id: 'process', labelKey: 'process', icon: 'cpu' },
      { id: 'layout', labelKey: 'layout', icon: 'layout' },
      { id: 'webview', labelKey: 'webview', icon: 'globe' },
    ],
  },
]

export function panelToNavId(panel: string): NavId {
  switch (panel) {
    case 'overview':
      return 'overview'
    case 'shell':
      return 'shell'
    case 'logcat':
      return 'logcat'
    case 'file':
      return 'file'
    case 'performance':
      return 'performance'
    case 'screenshot':
      return 'screenshot'
    case 'application':
    case 'process':
    case 'layout':
    case 'webview':
      return 'tools'
    default:
      return 'overview'
  }
}

/** Short serial tail for display (e.g. bullet-bullet + last 4). */
export function serialTail(serialOrId: string, len = 4): string {
  const s = (serialOrId || '').trim()
  if (!s) return '----'
  const tail = s.slice(-len)
  return '\u2022\u2022' + tail
}

export function deviceLabel(name: string, serialOrId: string): string {
  const n = (name || serialOrId || 'Device').trim()
  const tail = serialTail(serialOrId)
  const digits = tail.replace(/^•+/, '')
  if (!serialOrId || n.endsWith(digits) || n.includes(tail)) return n
  return n + ' · ' + tail
}


const ALIAS_KEY = 'aya.v2.deviceAlias.'

export function getDeviceAlias(serial: string): string {
  try {
    return localStorage.getItem(ALIAS_KEY + serial) || ''
  } catch {
    return ''
  }
}

export function setDeviceAlias(serial: string, alias: string) {
  try {
    const v = alias.trim()
    if (!v) localStorage.removeItem(ALIAS_KEY + serial)
    else localStorage.setItem(ALIAS_KEY + serial, v)
  } catch {
    /* ignore */
  }
}

export function displayDeviceName(name: string | undefined, serial: string): string {
  const alias = getDeviceAlias(serial)
  if (alias) return alias
  return name || serial
}
