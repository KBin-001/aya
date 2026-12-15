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
          run: () => store.selectPanel(item.panel!),
        })
      }
      if (item.children) {
        for (const child of item.children) {
          list.push({
            id: child.id,
            label: t(child.labelKey),
            icon: child.icon,
            run: () => store.selectPanel(child.id as PanelId),
          })
        }
      }
    }
    list.push({
      id: 'settings',
      label: t('settings'),
      icon: 'settings',
      run: props.onOpenSettings,
    })
    if (store.device) {
      list.push({
        id: 'screencast',
        label: t('screencast'),
        icon: 'monitor',
        run: () => main.showScreencast(),
      })
      list.push({
        id: 'lock',
        label: store.deviceLocked ? t('unlockDevice') : t('lockDevice'),
        icon: store.deviceLocked ? 'unlock' : 'lock',
        run: () => store.setDeviceLocked(!store.deviceLocked),
      })
    }
    if (store.mockEnabled && store.mockInfo) {
      for (const d of store.mockInfo.devices) {
        list.push({
          id: 'mock-toggle-' + d.serial,
          label: (d.connected ? '模拟：断开 ' : '模拟：重新连接 ') + d.name + ' (' + d.serial + ')',
          icon: 'usb',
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
        icon: 'download',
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
    return actions.filter((a) => a.label.toLowerCase().includes(q) || a.id.includes(q))
  }, [actions, query])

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
    const item = filtered[index]
    if (!item) return
    item.run()
    props.onClose()
  }

  return (
    <div
      className={Style.paletteBackdrop}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) props.onClose()
      }}
    >
      <div className={Style.palette} role="dialog" aria-label={t('searchCommands')}>
        <input
          ref={inputRef}
          className={Style.paletteInput}
          value={query}
          placeholder={t('searchCommandsPlaceholder')}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              props.onClose()
            } else if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActive((i) => Math.min(i + 1, Math.max(filtered.length - 1, 0)))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((i) => Math.max(i - 1, 0))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              run(active)
            }
          }}
        />
        <div className={Style.paletteList}>
          {filtered.map((item, index) => (
            <button
              key={item.id}
              type="button"
              className={className(Style.paletteItem, {
                [Style.paletteItem + 'Active']: index === active,
              })}
              style={
                index === active
                  ? { background: 'var(--aya-bg-selected)', color: 'var(--aya-accent)' }
                  : undefined
              }
              onMouseEnter={() => setActive(index)}
              onClick={() => run(index)}
            >
              <NavIcon name={item.icon} size={15} />
              <span>{item.label}</span>
            </button>
          ))}
          {filtered.length === 0 && (
            <div className={Style.deviceOption} style={{ cursor: 'default' }}>
              {t('shellHistory.noMatches')}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
