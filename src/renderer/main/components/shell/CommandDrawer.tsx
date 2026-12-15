import { useMemo, useState } from 'react'
import type { RefObject } from 'react'
import className from 'licia/className'
import { t } from 'common/util'
import Style from './Shell.module.scss'
import {
  CATEGORY_LABEL,
  COMMAND_CATALOG,
  type CatalogCommand,
  type CommandCategory,
} from './commandCatalog'

interface ICommandDrawerProps {
  id: string
  searchRef: RefObject<HTMLInputElement | null>
  history: string[]
  favorites: string[]
  onClose: () => void
  /** History / catalog fill only — never auto-runs. */
  onFill: (command: string) => void
  /** Explicit user-triggered run. */
  onRun: (command: string) => void
  onCopy: (command: string) => void
  onToggleFavorite?: (command: string) => void
}

type Tab = 'catalog' | 'favorites' | 'history'

export default function CommandDrawer(props: ICommandDrawerProps) {
  const [tab, setTab] = useState<Tab>('catalog')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<CommandCategory | 'all'>('all')
  const [selected, setSelected] = useState<CatalogCommand | null>(COMMAND_CATALOG[0])
  const [draft, setDraft] = useState(COMMAND_CATALOG[0]?.command || '')

  const needle = query.trim().toLowerCase()

  const catalogVisible = useMemo(() => {
    return COMMAND_CATALOG.filter((item) => {
      if (category !== 'all' && item.category !== category) return false
      if (!needle) return true
      return (
        item.title.toLowerCase().includes(needle) ||
        item.command.toLowerCase().includes(needle) ||
        CATEGORY_LABEL[item.category].toLowerCase().includes(needle)
      )
    })
  }, [category, needle])

  const favoriteItems = useMemo(() => {
    return props.favorites.filter((cmd) => !needle || cmd.toLowerCase().includes(needle))
  }, [props.favorites, needle])

  const historyItems = useMemo(() => {
    return props.history.filter((cmd) => !needle || cmd.toLowerCase().includes(needle))
  }, [props.history, needle])

  function pickCatalog(item: CatalogCommand) {
    setSelected(item)
    setDraft(item.template ? item.template : item.command)
  }

  function pickText(cmd: string) {
    setSelected(null)
    setDraft(cmd)
  }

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

      <div className={Style.drawerTabs} role="tablist">
        {(
          [
            ['catalog', '分类命令'],
            ['favorites', t('shellChrome.favorites')],
            ['history', t('shellChrome.history')],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            className={Style.drawerTab}
            aria-selected={tab === id}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      <label className={Style.drawerSearch}>
        <input
          ref={props.searchRef}
          type="search"
          placeholder={t('shellChrome.searchCommands')}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
      </label>

      {tab === 'catalog' && (
        <div className={Style.drawerCats}>
          <button
            type="button"
            className={className(Style.catChip, { [Style.catChipActive]: category === 'all' })}
            onClick={() => setCategory('all')}
          >
            全部
          </button>
          {(Object.keys(CATEGORY_LABEL) as CommandCategory[]).map((key) => (
            <button
              key={key}
              type="button"
              className={className(Style.catChip, {
                [Style.catChipActive]: category === key,
              })}
              onClick={() => setCategory(key)}
            >
              {CATEGORY_LABEL[key]}
            </button>
          ))}
        </div>
      )}

      <div className={Style.drawerPanel}>
        {tab === 'catalog' && (
          <ul className={Style.drawerList}>
            {catalogVisible.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={className(Style.drawerItem, {
                    [Style.drawerItemSelected]: selected?.id === item.id,
                  })}
                  onClick={() => pickCatalog(item)}
                >
                  <div className={Style.drawerItemTitle}>{item.title}</div>
                  <div className={Style.drawerItemCmd}>{item.command}</div>
                </button>
              </li>
            ))}
            {!catalogVisible.length && (
              <p className={Style.drawerEmpty}>无匹配命令</p>
            )}
          </ul>
        )}

        {tab === 'favorites' && (
          <ul className={Style.drawerList}>
            {favoriteItems.map((cmd) => (
              <li key={cmd}>
                <button
                  type="button"
                  className={Style.drawerItem}
                  onClick={() => pickText(cmd)}
                >
                  <div className={Style.drawerItemCmd}>{cmd}</div>
                </button>
              </li>
            ))}
            {!favoriteItems.length && (
              <p className={Style.drawerEmpty}>暂无收藏。可在下方将命令加入收藏。</p>
            )}
          </ul>
        )}

        {tab === 'history' && (
          <ul className={Style.drawerList}>
            {historyItems.map((cmd) => (
              <li key={cmd}>
                <button
                  type="button"
                  className={Style.drawerItem}
                  title="仅回填，不自动执行"
                  onClick={() => {
                    pickText(cmd)
                    props.onFill(cmd)
                  }}
                >
                  <div className={Style.drawerItemCmd}>{cmd}</div>
                </button>
              </li>
            ))}
            {!historyItems.length && (
              <p className={Style.drawerEmpty}>暂无历史。历史点击只会回填，不会自动执行。</p>
            )}
          </ul>
        )}
      </div>

      <div className={Style.drawerComposer}>
        <textarea
          className={Style.drawerDraft}
          value={draft}
          rows={2}
          spellCheck={false}
          placeholder="命令 / 参数模板"
          onChange={(e) => setDraft(e.currentTarget.value)}
        />
        <div className={Style.drawerActions}>
          <button type="button" className={Style.drawerSecBtn} onClick={() => props.onFill(draft)}>
            回填
          </button>
          <button type="button" className={Style.drawerSecBtn} onClick={() => props.onCopy(draft)}>
            复制
          </button>
          {props.onToggleFavorite && (
            <button
              type="button"
              className={Style.drawerSecBtn}
              onClick={() => props.onToggleFavorite?.(draft)}
            >
              收藏
            </button>
          )}
          <button
            type="button"
            className={Style.drawerRun}
            onClick={() => props.onRun(draft)}
          >
            运行
          </button>
        </div>
      </div>
    </aside>
  )
}
