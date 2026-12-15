import { observer } from 'mobx-react-lite'
import { useEffect, useRef, useState } from 'react'
import className from 'licia/className'
import isEmpty from 'licia/isEmpty'
import { t } from 'common/util'
import store from '../../store'
import Style from './AppShell.module.scss'
import { NavIcon } from './NavIcon'
import { deviceLabel, serialTail } from './nav'
import type { IDevice } from 'common/types'
import { MOCK_BADGE } from 'common/mock'

function transportLabel(device: IDevice | null): string {
  if (!device) return '—'
  if (device.type === 'emulator') return t('shellChrome.emulator')
  if (device.id.includes(':') || device.id.includes('.')) return t('shellChrome.wifi')
  return t('shellChrome.usb')
}

function statusInfo(device: IDevice | null): {
  label: string
  dot: string
} {
  if (!device) return { label: t('deviceNotConnected'), dot: Style.statusDotOff }
  if (store.disconnectedDeviceId && store.disconnectedDeviceId === device.id) {
    return { label: t('deviceOffline'), dot: Style.statusDotErr }
  }
  if (device.type === 'offline') return { label: t('deviceOffline'), dot: Style.statusDotErr }
  if (device.type === 'unauthorized')
    return { label: t('deviceUnauthorized'), dot: Style.statusDotWarn }
  return { label: t('deviceOnline'), dot: Style.statusDot }
}

export default observer(function TopBar(props: {
  onOpenPalette: () => void
  overviewPlatform?: string
}) {
  const { device, devices } = store
  const [menuOpen, setMenuOpen] = useState(false)
  const chipRef = useRef<HTMLButtonElement>(null)
  const status = statusInfo(device)

  useEffect(() => {
    if (!menuOpen) return
    function onDoc(e: MouseEvent) {
      if (chipRef.current && !chipRef.current.contains(e.target as Node)) {
        const menu = document.getElementById('aya-device-menu')
        if (menu && menu.contains(e.target as Node)) return
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [menuOpen])

  const name = device ? device.name || device.id : t('deviceNotConnected')
  const sn = device ? serialTail(device.serialno || device.id) : '····'
  const platform = props.overviewPlatform || (device ? '—' : '—')
  const android = device?.androidVersion ? 'Android ' + device.androidVersion : 'Android —'

  return (
    <header className={Style.topbar}>
      <button
        ref={chipRef}
        type="button"
        className={Style.deviceChip}
        title={device ? device.id : t('deviceNotConnected')}
        onClick={() => setMenuOpen((v) => !v)}
      >
        <NavIcon
          name={
            device && (device.id.includes(':') || device.id.includes('.'))
              ? 'wifi'
              : 'usb'
          }
          size={14}
        />
        <span className={Style.navLabel}>
          {device ? deviceLabel(device.name, device.serialno || device.id) : name}
        </span>
        <NavIcon name="chevronDown" size={14} />
      </button>

      {store.mockEnabled && (
        <span
          className={Style.mockBadge}
          data-testid="mock-badge-topbar"
          title="AYA_MOCK_DEVICE：模拟设备模式，数据均为模拟"
        >
          {MOCK_BADGE}
        </span>
      )}

      <div className={Style.deviceMeta} data-testid="topbar-device-meta">
        <span className={className(Style.metaItem, { [Style.metaUnavailable]: !device })}>
          <span className={className(Style.statusDot, status.dot)} />
          {device ? transportLabel(device) + ' ' + status.label : '连接 —'}
        </span>
        <span className={className(Style.metaItem, Style.mono, { [Style.metaUnavailable]: !device })}>
          SN {sn}
        </span>
        <span className={className(Style.metaItem, { [Style.metaUnavailable]: !device })}>
          <NavIcon name={store.deviceLocked ? 'lock' : 'unlock'} size={13} />
          {device
            ? store.deviceLocked
              ? t('deviceLocked')
              : t('deviceUnlocked')
            : '锁定 —'}
        </span>
        <span
          className={className(Style.metaItem, Style.mono, {
            [Style.metaUnavailable]: !device || !props.overviewPlatform,
          })}
          title={platform}
        >
          {device ? (props.overviewPlatform || '平台 —') : '平台 —'}
        </span>
        <span className={className(Style.metaItem, { [Style.metaUnavailable]: !device })}>
          {android}
        </span>
      </div>

      <button type="button" className={Style.searchBtn} onClick={props.onOpenPalette}>
        <NavIcon name="search" size={14} />
        <span>{t('searchCommands')}</span>
        <span className={Style.kbd}>Ctrl K</span>
      </button>

      <button
        type="button"
        className={className(Style.iconBtn, {
          [Style.iconBtnActive]: store.deviceLocked,
        })}
        title={store.deviceLocked ? t('unlockDevice') : t('lockDevice')}
        disabled={!device}
        onClick={() => store.setDeviceLocked(!store.deviceLocked)}
      >
        <NavIcon name={store.deviceLocked ? 'lock' : 'unlock'} size={15} />
      </button>

      <button
        type="button"
        className={Style.iconBtn}
        title={t('screencast')}
        disabled={!device || device.type === 'offline' || device.type === 'unauthorized'}
        onClick={() => main.showScreencast()}
      >
        <NavIcon name="monitor" size={15} />
      </button>

      {menuOpen && (
        <div id="aya-device-menu" className={Style.deviceMenu} role="menu">
          {isEmpty(devices) && (
            <div className={Style.deviceOption} style={{ cursor: 'default' }}>
              {t('deviceNotConnected')}
            </div>
          )}
          {devices.map((d) => (
            <button
              key={d.id}
              type="button"
              role="menuitem"
              className={className(Style.deviceOption, {
                [Style.deviceOptionActive]: device?.id === d.id,
              })}
              disabled={store.deviceLocked && device?.id !== d.id}
              onClick={() => {
                const ok = store.selectDevice(d)
                if (ok !== false) setMenuOpen(false)
              }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div>{d.name || d.id}</div>
                <div className={Style.deviceOptionSub}>
                  {serialTail(d.serialno || d.id)} · {transportLabel(d)} · {d.type}
                </div>
              </div>
            </button>
          ))}
          <button
            type="button"
            className={Style.deviceOption}
            onClick={() => {
              setMenuOpen(false)
              main.showDevices()
            }}
          >
            {t('deviceManager')}
          </button>
        </div>
      )}
    </header>
  )
})
