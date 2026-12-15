import { observer } from 'mobx-react-lite'
import { PropsWithChildren, useEffect, useState } from 'react'
import className from 'licia/className'
import Style from './AppShell.module.scss'
import Sidebar from './Sidebar'
import TopBar from './TopBar'
import StatusBar from './StatusBar'
import CommandPalette from './CommandPalette'
import store from '../../store'
import SettingsPage from '../toolbar/SettingsPage'

export default observer(function AppShell(props: PropsWithChildren) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const isK = e.key.toLowerCase() === 'k'
      if ((e.ctrlKey || e.metaKey) && isK) {
        e.preventDefault()
        setSettingsOpen(false)
        setPaletteOpen((v) => !v)
        return
      }
      if (e.key === 'Escape') {
        if (paletteOpen) {
          e.preventDefault()
          setPaletteOpen(false)
          return
        }
        if (settingsOpen) {
          e.preventDefault()
          setSettingsOpen(false)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [paletteOpen, settingsOpen])

  return (
    <div
      className={className('aya-v2', Style.shell, {
        [Style.shellCollapsed]: store.sidebarCollapsed,
      })}
    >
      <Sidebar
        collapsed={store.sidebarCollapsed}
        onToggleCollapse={() => store.setSidebarCollapsed(!store.sidebarCollapsed)}
        onOpenSettings={() => setSettingsOpen((v) => !v)}
        settingsOpen={settingsOpen}
      />
      <TopBar
        onOpenPalette={() => {
          setSettingsOpen(false)
          setPaletteOpen(true)
        }}
        overviewPlatform={store.devicePlatformHint || undefined}
      />
      <div className={Style.main}>{props.children}</div>
      <StatusBar />
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onOpenSettings={() => {
          setPaletteOpen(false)
          setSettingsOpen(true)
        }}
      />
      {settingsOpen && <SettingsPage onClose={() => setSettingsOpen(false)} />}
    </div>
  )
})
