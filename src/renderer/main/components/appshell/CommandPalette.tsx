import { useEffect, useMemo, useRef, useState } from 'react'
import { t } from 'common/util'
import store from '../../store'
import Style from './AppShell.module.scss'
import { NavIcon } from './NavIcon'
import { PRIMARY_NAV, type PanelId } from './nav'
import className from 'licia/className'

interface PaletteAction {
  id: string
  label: string
  icon: string
  group: string
  desc?: string
  shortcut?: string
  keywords?: string
  run: () => void
}

export default function CommandPalette(props: {
  open: boolean
  onClose: () => void
  onOpenSettings: () => void
}) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

  const actions = useMemo<PaletteAction[]>(() => {
    const list: PaletteAction[] = []
    for (const item of PRIMARY_NAV) {
      if (item.panel) {
        list.push({
          id: item.id,
          label: t(item.labelKey),
          icon: item.icon,
          group: '页面导航',
          desc: '打开页面',
          keywords: item.id + ' ' + item.labelKey,
          run: () => store.selectPanel(item.panel!),
        })
      }
      if (item.children) {
        for (const child of item.children) {
          list.push({
            id: child.id,
            label: t(child.labelKey),
            icon: child.icon,
            group: '调试工具',
            desc: '更多工具',
            keywords: child.id + ' ' + child.labelKey,
            run: () => store.selectPanel(child.id as PanelId),
          })
        }
      }
    }
    list.push({
      id: 'settings',
      label: t('settings'),
      icon: 'settings',
      group: '页面导航',
      desc: '应用设置',
      run: props.onOpenSettings,
    })
    // round2e-palette-groups: always expose device/shortcut groups (existing entries only)
    list.push({
      id: 'screencast',
      label: t('screencast'),
      icon: 'monitor',
      group: '设备操作',
      desc: '打开投屏窗口',
      run: () => main.showScreencast(),
    })
    list.push({
      id: 'lock',
      label: store.deviceLocked ? t('unlockDevice') : t('lockDevice'),
      icon: store.deviceLocked ? 'unlock' : 'lock',
      group: '设备操作',
      desc: '防止误切换目标设备',
      run: () => store.setDeviceLocked(!store.deviceLocked),
    })
    list.push({
      id: 'devices',
      label: t('deviceManager'),
      icon: 'usb',
      group: '设备操作',
      desc: '管理已连接设备',
      run: () => main.showDevices(),
    })
    list.push({
      id: 'open-shell',
      label: t('openTerminal'),
      icon: 'terminal',
      group: '快捷命令',
      desc: '进入设备 Shell',
      run: () => store.selectPanel('shell'),
    })
    list.push({
      id: 'open-logcat',
      label: t('viewLogs'),
      icon: 'scrollText',
      group: '快捷命令',
      desc: '查看 Logcat / 内核日志',
      run: () => store.selectPanel('logcat'),
    })
    list.push({
      id: 'open-files',
      label: t('file'),
      icon: 'folder',
      group: '快捷命令',
      desc: '浏览设备文件',
      run: () => store.selectPanel('file'),
    })
    list.push({
      id: 'export-scene',
      label: t('exportScene'),
      icon: 'package',
      group: '调试工具',
      desc: '打开日志现场导出',
      run: () => store.selectPanel('logcat'),
    })
    // Recent / frequent actions (shown even without query)
    list.unshift(
      {
        id: 'recent-shell',
        label: t('openTerminal'),
        icon: 'terminal',
        group: '最近使用',
        desc: '进入设备 Shell',
        shortcut: '',
        run: () => store.selectPanel('shell'),
      },
      {
        id: 'recent-logcat',
        label: t('viewLogs'),
        icon: 'scrollText',
        group: '最近使用',
        desc: '查看 Logcat / 内核日志',
        run: () => store.selectPanel('logcat'),
      },
      {
        id: 'recent-files',
        label: t('file'),
        icon: 'folder',
        group: '最近使用',
        desc: '浏览设备文件',
        run: () => store.selectPanel('file'),
      }
    )

    if (store.mockEnabled && store.mockInfo) {
      for (const d of store.mockInfo.devices) {
        list.push({
          id: 'mock-toggle-' + d.serial,
          label: (d.connected ? '模拟：断开 ' : '模拟：重新连接 ') + d.name,
          icon: 'usb',
          group: '调试工具',
          desc: d.serial,
          run: () => {
            void main.mockSetConnected(d.serial, !d.connected)
          },
        })
      }
      list.push({
        id: 'mock-fail-export',
        label:
          '模拟：让下一次导出失败' +
          (store.mockInfo.exportFailuresPending > 0 ? '（已设置）' : ''),
        icon: 'package',
        group: '调试工具',
        run: () => {
          void main.mockFailNextExport().then(() => store.loadMockInfo())
        },
      })
    }
    return list
  }, [
    props.onOpenSettings,
    store.device,
    store.deviceLocked,
    store.language,
    store.mockEnabled,
    store.mockInfo,
  ])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return actions
    return actions.filter((a) => {
      const hay = (a.label + ' ' + a.id + ' ' + (a.desc || '') + ' ' + (a.keywords || '')).toLowerCase()
      return hay.includes(q) || q.split(/\s+/).every((part) => hay.includes(part))
    })
  }, [actions, query])

  const grouped = useMemo(() => {
    const order = ['最近使用', '设备操作', '快捷命令', '调试工具', '页面导航']
    const map = new Map<string, PaletteAction[]>()
    for (const a of filtered) {
      const g = a.group || '其他'
      if (!map.has(g)) map.set(g, [])
      map.get(g)!.push(a)
    }
    const out: { group: string; items: PaletteAction[] }[] = []
    for (const g of order) {
      if (map.has(g)) out.push({ group: g, items: map.get(g)! })
    }
    for (const [g, items] of map) {
      if (!order.includes(g)) out.push({ group: g, items })
    }
    return out
  }, [filtered])

  const flat = useMemo(() => grouped.flatMap((g) => g.items), [grouped])

  useEffect(() => {
    if (!props.open) return
    setQuery('')
    setActive(0)
    const tmr = window.setTimeout(() => inputRef.current?.focus(), 20)
    return () => window.clearTimeout(tmr)
  }, [props.open])

  useEffect(() => {
    setActive(0)
  }, [query])

  if (!props.open) return null

  function run(index: number) {
    const item = flat[index]
    if (!item) return
    item.run()
    props.onClose()
  }

  let flatIndex = -1

  return (
    <div
      className={Style.paletteBackdrop}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) props.onClose()
      }}
    >
      <div
        className={Style.palette}
        role="dialog"
        aria-label={t('searchCommands')}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setActive((v) => Math.min(v + 1, Math.max(flat.length - 1, 0)))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((v) => Math.max(v - 1, 0))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            run(active)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            props.onClose()
          }
        }}
      >
        <div className={Style.paletteHead}>
          <NavIcon name="search" size={18} />
          <input
            ref={inputRef}
            className={Style.paletteInput}
            value={query}
            placeholder={t('searchCommands')}
            onChange={(e) => setQuery(e.target.value)}
          />
          <span className={Style.paletteEsc}>Esc</span>
        </div>
        <div className={Style.paletteList}>
          {flat.length === 0 && (
            <div className={Style.paletteGroup}>无匹配命令</div>
          )}
          {grouped.map((g) => (
            <div key={g.group}>
              <div className={Style.paletteGroup}>{g.group}</div>
              {g.items.map((item) => {
                flatIndex += 1
                const idx = flatIndex
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={className(Style.paletteItem, {
                      [Style.paletteItemActive]: idx === active,
                    })}
                    onMouseEnter={() => setActive(idx)}
                    onClick={() => run(idx)}
                  >
                    <NavIcon name={item.icon} size={16} />
                    <span className={Style.paletteItemMeta}>
                      <span>{item.label}</span>
                      {item.desc ? (
                        <span className={Style.paletteItemDesc}>{item.desc}</span>
                      ) : null}
                    </span>
                    {item.shortcut ? (
                      <span className={Style.paletteKbd}>{item.shortcut}</span>
                    ) : null}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
        <div className={Style.paletteFoot}>
          <span>↑↓ 选择</span>
          <span>Enter 执行</span>
          <span>Esc 关闭</span>
        </div>
      </div>
    </div>
  )
}
