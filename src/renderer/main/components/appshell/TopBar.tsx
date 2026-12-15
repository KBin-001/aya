import { observer } from 'mobx-react-lite'
import { useEffect, useRef, useState } from 'react'
import className from 'licia/className'
import isEmpty from 'licia/isEmpty'
import { t } from 'common/util'
import store from '../../store'
import Style from './AppShell.module.scss'
import { NavIcon } from './NavIcon'
import { deviceLabel, serialTail, displayDeviceName, setDeviceAlias, getDeviceAlias } from './nav'
import type { IDevice } from 'common/types'
import { MOCK_BADGE } from 'common/mock'

function transportLabel(device: IDevice | null): string {
  if (!device) return '—'
  if (device.type === 'emulator') return t('shellChrome.emulator')
  if (device.id.includes(':') || device.id.includes('.')) return t('shellChrome.wifi')
  return t('shellChrome.usb')
}

function deviceTypeLabel(device: IDevice): string {
  switch (device.type) {
    case 'emulator':
      return '模拟器'
    case 'offline':
      return '离线'
    case 'unauthorized':
      return '未授权'
    case 'device':
      return '设备'
    default:
      return '未知'
  }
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
  const [aliasTick, setAliasTick] = useState(0)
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

  void aliasTick
  const name = device ? device.name || device.id : t('deviceNotConnected')
  const platform = (props.overviewPlatform || '').trim()
  const android = device?.androidVersion ? 'Android ' + device.androidVersion : ''
  const showPlatform = !!platform && platform !== '—' && platform !== '-'
  const showAndroid = !!android

  return (
    <header className={Style.topbar}>
      <button
        ref={chipRef}
        type="button"
        className={Style.deviceChip}
        title={device ? device.id + '（右键设置别名）' : t('deviceNotConnected')}
        onClick={() => setMenuOpen((v) => !v)}
        onContextMenu={(e) => {
          if (!device) return
          e.preventDefault()
          const serial = device.serialno || device.id
          const next = window.prompt('设备别名', getDeviceAlias(serial) || device.name || '')
          if (next === null) return
          setDeviceAlias(serial, next)
          setAliasTick((n) => n + 1)
        }}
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
          {device
            ? deviceLabel(
                displayDeviceName(device.name, device.serialno || device.id),
                device.serialno || device.id
              )
            : name}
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
          {device ? transportLabel(device) + ' ' + status.label : t('deviceNotConnected')}
        </span>
        {device && (
          <button
            type="button"
            className={className(Style.metaItem, Style.metaLockBtn, {
              [Style.iconBtnActive]: store.deviceLocked,
            })}
            title={store.deviceLocked ? t('unlockDevice') : t('lockDevice')}
            onClick={() => store.setDeviceLocked(!store.deviceLocked)}
          >
            <NavIcon name={store.deviceLocked ? 'lock' : 'unlock'} size={13} />
            {store.deviceLocked ? t('deviceLocked') : t('deviceUnlocked')}
          </button>
        )}
        {device && showPlatform && (
          <span className={className(Style.metaItem, Style.mono)} title={platform}>
            {platform}
          </span>
        )}
        {device && showAndroid && (
          <span className={Style.metaItem}>{android}</span>
        )}
      </div>

      <button type="button" className={Style.searchBtn} onClick={props.onOpenPalette}>
        <NavIcon name="search" size={15} />
        <span>{t('searchCommands')}</span>
        <span className={Style.kbd}>Ctrl K</span>
      </button>

      <button
        type="button"
        className={Style.iconBtn}
        title={t('screencast')}
        disabled={!device || device.type === 'offline' || device.type === 'unauthorized'}
        onClick={() => main.showScreencast()}
      >
        <NavIcon name="monitor" size={16} />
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
                  {serialTail(d.serialno || d.id)} · {transportLabel(d)} · {deviceTypeLabel(d)}
                </div>
              </div>
            </button>
          ))}
          <div className={Style.deviceMenuSep} role="separator" />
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
