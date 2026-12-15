import { observer } from 'mobx-react-lite'
import {useState, useEffect} from 'react'
import className from 'licia/className'
import { t } from 'common/util'
import store from '../../store'
import Style from './AppShell.module.scss'
import { NavIcon } from './NavIcon'
import { DISPLAY_NAME } from 'common/brand'
import { PRIMARY_NAV, panelToNavId, type PanelId } from './nav'
import brandIcon from '../../../assets/icon.png'

export default observer(function Sidebar(props: {
  collapsed: boolean
  onToggleCollapse: () => void
  onOpenSettings: () => void
  settingsOpen?: boolean
}) {
  const settingsOpen = !!props.settingsOpen
  const activeNav = settingsOpen ? null : panelToNavId(store.panel)
  const [toolsOpen, setToolsOpen] = useState(activeNav === 'tools')

  /* round2g-tools-collapse */
  useEffect(() => {
    setToolsOpen(activeNav === 'tools' && !settingsOpen)
  }, [activeNav, settingsOpen])

  return (
    <aside className={Style.sidebar} aria-label="凯彬 Lab navigation">
      <div className={Style.brand}>
        <img className={Style.brandMark} src={brandIcon} alt="" width={28} height={28} />
        {!props.collapsed && <div className={Style.brandText}>{DISPLAY_NAME}</div>}
        <button
          type="button"
          className={Style.collapseBtn}
          title={props.collapsed ? t('expandSidebar') : t('collapseSidebar')}
          aria-label={props.collapsed ? t('expandSidebar') : t('collapseSidebar')}
          onClick={props.onToggleCollapse}
        >
          <NavIcon name={props.collapsed ? 'panelLeftOpen' : 'panelLeftClose'} size={16} />
        </button>
      </div>

      <nav className={Style.nav}>
        {PRIMARY_NAV.map((item) => {
          if (item.children) {
            const open = !settingsOpen && (toolsOpen || activeNav === 'tools')
            return (
              <div key={item.id}>
                <button
                  type="button"
                  className={className(Style.navItem, {
                    [Style.navItemActive]: activeNav === 'tools',
                    [Style.collapsedOnly]: props.collapsed,
                  })}
                  title={t(item.labelKey)}
                  onClick={() => {
                    if (props.collapsed) {
                      store.selectPanel(item.children![0].id)
                      return
                    }
                    setToolsOpen((v) => !v)
                  }}
                >
                  <NavIcon name={item.icon} size={19} />
                  {!props.collapsed && (
                    <>
                      <span className={Style.navLabel}>{t(item.labelKey)}</span>
                      <NavIcon name={open ? 'chevronDown' : 'chevronRight'} size={14} />
                    </>
                  )}
                </button>
                {!props.collapsed && open && (
                  <div className={Style.navChildren}>
                    {item.children.map((child) => (
                      <button
                        key={child.id}
                        type="button"
                        className={className(Style.navChild, {
                          [Style.navChildActive]: !settingsOpen && store.panel === child.id,
                        })}
                        data-nav={child.id}
                        onClick={() => store.selectPanel(child.id as PanelId)}
                      >
                        <NavIcon name={child.icon} size={15} />
                        <span className={Style.navLabel}>{t(child.labelKey)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          }

          return (
            <button
              key={item.id}
              type="button"
              className={className(Style.navItem, {
                [Style.navItemActive]: !settingsOpen && store.panel === item.panel,
                [Style.collapsedOnly]: props.collapsed,
              })}
              title={t(item.labelKey)}
              data-nav={item.panel || item.id}
              onClick={() => item.panel && store.selectPanel(item.panel)}
            >
              <NavIcon name={item.icon} />
              {!props.collapsed && (
                <span className={Style.navLabel}>{t(item.labelKey)}</span>
              )}
            </button>
          )
        })}
      </nav>

      <div className={Style.navFooter}>
        <button
          type="button"
          className={className(Style.navItem, {
            [Style.navItemActive]: settingsOpen,
            [Style.collapsedOnly]: props.collapsed,
          })}
          title={t('settings')}
          aria-current={settingsOpen ? 'page' : undefined}
          data-nav="settings"
          onClick={props.onOpenSettings}
        >
          <NavIcon name="settings" />
          {!props.collapsed && <span className={Style.navLabel}>{t('settings')}</span>}
        </button>
      </div>
    </aside>
  )
})
