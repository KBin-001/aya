import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import store from '../../store'
import logSession from '../../store/logSession'
import Style from './AppShell.module.scss'
import { deviceLabel } from './nav'
import { NavIcon } from './NavIcon'
import { MOCK_BADGE } from 'common/mock'

export default observer(function StatusBar() {
  const { device } = store
  const disconnected = !!store.disconnectedDeviceId
  const adbLabel = !device
    ? 'ADB —'
    : disconnected
      ? 'ADB ' + t('deviceOffline')
      : device.type === 'unauthorized'
        ? 'ADB ' + t('deviceUnauthorized')
        : 'ADB OK'

  return (
    <footer className={Style.status} data-testid="app-statusbar">
      {store.mockEnabled && (
        <span
          className={Style.mockBadge}
          data-testid="mock-badge-statusbar"
          title="AYA_MOCK_DEVICE：模拟设备模式"
        >
          {MOCK_BADGE}
        </span>
      )}
      <span className={Style.metaItem}>
        <NavIcon name={store.deviceLocked ? 'lock' : 'usb'} size={12} />
        {device
          ? deviceLabel(device.name, device.serialno || device.id)
          : t('deviceNotConnected')}
      </span>
      <span>{adbLabel}</span>
      {store.panel === 'shell' && <span>{t('shell')} · root</span>}
      {store.panel === 'logcat' && <span>{t('logcat')}</span>}
      {store.panel === 'file' && <span>{t('file')}</span>}
      {logSession.exportDrawerOpen && logSession.exportLockedDeviceId && (
        <span title={logSession.exportLockedDeviceId}>
          {t('exportScene')} · 锁定目标
        </span>
      )}
      {store.statusMessage && (
        <span className={Style.navLabel} title={store.statusMessage}>
          {store.statusMessage}
        </span>
      )}
      <span className={Style.statusSpacer} />
      <span className={Style.mono}>UTF-8</span>
    </footer>
  )
})
