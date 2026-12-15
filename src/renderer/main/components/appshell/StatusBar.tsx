import { observer } from 'mobx-react-lite'
import { t } from 'common/util'
import store from '../../store'
import Style from './AppShell.module.scss'
import { deviceLabel } from './nav'
import { NavIcon } from './NavIcon'

export default observer(function StatusBar() {
  const { device } = store
  const adbOk = !!device && device.type !== 'offline' && device.type !== 'unauthorized'

  return (
    <footer className={Style.status}>
      <span className={Style.metaItem}>
        <NavIcon name={store.deviceLocked ? 'lock' : 'usb'} size={12} />
        {device
          ? deviceLabel(device.name, device.serialno || device.id)
          : t('deviceNotConnected')}
      </span>
      <span>
        ADB {adbOk ? 'OK' : (device ? t('deviceOffline') : '—')}
      </span>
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
