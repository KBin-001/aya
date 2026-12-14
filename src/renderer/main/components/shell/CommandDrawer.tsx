import { useState } from 'react'
import type { RefObject } from 'react'
import className from 'licia/className'
import { t } from 'common/util'
import Style from './Shell.module.scss'

const SAMPLE_COMMANDS = [
  {
    id: 'gpio',
    titleKey: 'shellChrome.gpioStatus',
    command: 'cat /sys/kernel/debug/gpio',
  },
  {
    id: 'irq',
    titleKey: 'shellChrome.irqCount',
    command: 'cat /proc/interrupts',
  },
  {
    id: 'props',
    titleKey: 'shellChrome.deviceProps',
    command: 'getprop',
  },
  {
    id: 'kmsg',
    titleKey: 'shellChrome.kernelLog',
    command: 'dmesg',
  },
]

interface ICommandDrawerProps {
  id: string
  searchRef: RefObject<HTMLInputElement | null>
  onClose: () => void
}

export default function CommandDrawer(props: ICommandDrawerProps) {
  const [tab, setTab] = useState<'favorites' | 'history'>('favorites')
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState(SAMPLE_COMMANDS[0].id)
  const selected =
    SAMPLE_COMMANDS.find((item) => item.id === selectedId) || SAMPLE_COMMANDS[0]
  const needle = query.trim().toLowerCase()
  const visible =
    tab === 'favorites'
      ? SAMPLE_COMMANDS.filter((item) => {
          if (!needle) {
            return true
          }
          return (
            t(item.titleKey).toLowerCase().includes(needle) ||
            item.command.toLowerCase().includes(needle)
          )
        })
      : []

  return (
    <aside
      className={Style.drawer}
      id={props.id}
      aria-label={t('shellChrome.drawerTitle')}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          props.onClose()
        }
      }}
    >
      <div className={Style.drawerHeader}>
        <h2>{t('shellChrome.drawerTitle')}</h2>
        <button
          type="button"
          className={className(Style.iconButton, Style.drawerClose)}
          title={t('shellChrome.closeDrawer')}
          aria-label={t('shellChrome.closeDrawer')}
          onClick={props.onClose}
        >
          ×
        </button>
      </div>
      <div
        className={Style.drawerTabs}
        role="tablist"
        aria-label={t('shellChrome.drawerTitle')}
      >
        <button
          type="button"
          role="tab"
          id={`${props.id}-favorites`}
          aria-selected={tab === 'favorites'}
          aria-controls={`${props.id}-favorites-panel`}
          className={Style.drawerTab}
          onClick={() => setTab('favorites')}
        >
          {t('shellChrome.favorites')}
        </button>
        <button
          type="button"
          role="tab"
          id={`${props.id}-history`}
          aria-selected={tab === 'history'}
          aria-controls={`${props.id}-history-panel`}
          className={Style.drawerTab}
          onClick={() => setTab('history')}
        >
          {t('shellChrome.history')}
        </button>
      </div>
      <label className={Style.drawerSearch}>
        <input
          ref={props.searchRef}
          type="search"
          placeholder={t('shellChrome.searchCommands')}
          aria-label={t('shellChrome.searchCommands')}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      </label>
      {tab === 'favorites' ? (
        <div
          className={Style.drawerPanel}
          role="tabpanel"
          id={`${props.id}-favorites-panel`}
          aria-labelledby={`${props.id}-favorites`}
        >
          {visible.length ? (
            <ul className={Style.drawerList}>
              {visible.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={className(Style.drawerItem, {
                      [Style.drawerItemSelected]: item.id === selected.id,
                    })}
                    aria-pressed={item.id === selected.id}
                    onClick={() => setSelectedId(item.id)}
                  >
                    {t(item.titleKey)}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className={Style.drawerEmpty}>{t('shellChrome.noMatches')}</p>
          )}
        </div>
      ) : (
        <div
          className={Style.drawerPanel}
          role="tabpanel"
          id={`${props.id}-history-panel`}
          aria-labelledby={`${props.id}-history`}
        >
          <p className={Style.drawerEmpty}>{t('shellChrome.historyEmpty')}</p>
        </div>
      )}
      <div className={Style.drawerComposer}>
        <code className={Style.drawerCommand} title={selected.command}>
          {selected.command}
        </code>
        <button type="button" className={Style.drawerRun} disabled>
          <span className="icon-play" aria-hidden="true" />
          {t('shellChrome.run')}
        </button>
      </div>
    </aside>
  )
}
