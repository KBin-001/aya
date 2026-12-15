import { observer } from 'mobx-react-lite'
import Style from './Overview.module.scss'
import { useEffect, useState } from 'react'
import isEmpty from 'licia/isEmpty'
import fileSize from 'licia/fileSize'
import types from 'licia/types'
import { notify } from 'share/renderer/lib/util'
import { t } from 'common/util'
import store from '../../store'
import copy from 'licia/copy'
import { PannelLoading } from '../common/loading'
import className from 'licia/className'
import FontAdjustModal from './FontAdjustModal'
import PortMappingModal from './PortMappingModal'
import RemoteControllerModal from './RemoteControllerModal'
import { serialTail } from '../appshell/nav'
import { NavIcon } from '../appshell/NavIcon'
import { openUnlockRemount } from '../unlockRemount/UnlockRemount'
import { DISPLAY_NAME, DISPLAY_SUBTITLE } from 'common/brand'

interface HistorySnapshot {
  command?: string
  logFilter?: string
  filePath?: string
  at?: string
}

function loadDeviceHistory(deviceId: string): HistorySnapshot {
  try {
    const raw = localStorage.getItem('aya.v2.deviceHistory.' + deviceId)
    if (!raw) return {}
    return JSON.parse(raw)
  } catch {
    return {}
  }
}

export default observer(function Overview() {
  const [portModalVisible, setPortModalVisible] = useState(false)
  const [remoteControllerModalVisible, setRemoteControllerModalVisible] =
    useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [overview, setOverview] = useState<
    types.PlainObj<string | number | boolean>
  >({})
  const [fontAdjustModalVisible, setFontAdjustModalVisible] = useState(false)
  const [history, setHistory] = useState<HistorySnapshot>({})

  const { device, devices } = store

  useEffect(() => {
    refresh()
  }, [device?.id])

  useEffect(() => {
    if (device?.id) setHistory(loadDeviceHistory(device.id))
  }, [device?.id])

  async function refresh() {
    if (!device || isLoading) return
    try {
      setIsLoading(true)
      const data = await main.getOverview(device.id)
      setOverview(data)
      const platform =
        (data.processor as string) ||
        (data.model as string) ||
        ''
      if (platform) store.setDevicePlatformHint(String(platform))
    } catch {
      notify(t('commonErr'), { icon: 'error' })
    }
    setIsLoading(false)
  }

  function copyText(text: string) {
    copy(text)
    notify(t('copied'), { icon: 'success' })
  }

  function copyAll() {
    if (!device) return
    const lines = [
      'name: ' + (overview.name || device.name),
      'serial: ' + (overview.serialno || device.serialno || device.id),
      'android: ' + device.androidVersion + ' (API ' + device.sdkVersion + ')',
      'kernel: ' + (overview.kernelVersion || 'n/a'),
      'abi: ' + (overview.abi || 'n/a'),
      'processor: ' + (overview.processor || 'n/a'),
      'memory: ' + (overview.memTotal ? fileSize(overview.memTotal as number) : 'n/a'),
      'storage: ' +
        (overview.storageTotal
          ? fileSize(overview.storageUsed as number) +
            ' / ' +
            fileSize(overview.storageTotal as number)
          : 'n/a'),
      'resolution: ' + (overview.physicalResolution || overview.resolution || 'n/a'),
    ]
    copyText(lines.join('\n'))
  }

  function go(panel: string) {
    store.selectPanel(panel)
  }

  function backfillCommand() {
    if (!history.command) return
    // Only backfill — never auto-execute (design review #7).
    try {
      sessionStorage.setItem('aya.v2.pendingShellFill', history.command)
    } catch {
      /* ignore */
    }
    store.selectPanel('shell')
    notify(t('commandBackfilled'), { icon: 'info' })
  }

  if (!device) {
    return (
      <div className={className('panel-body', Style.home)} data-testid="device-home">
        <div className={Style.brandLine} data-testid="home-brand">
          <span className={Style.brandLineName}>{DISPLAY_NAME}</span>
          <span className={Style.brandLineSub}>{DISPLAY_SUBTITLE}</span>
        </div>
        <div className={Style.emptyPro}>
          <div className={Style.emptyHero}>
            <div className={Style.deviceArt} aria-hidden>
              <div className={Style.deviceArtScreen} />
            </div>
            <div>
              <h1>{t('deviceHome')}</h1>
              <p className={Style.emptyLead}>
                尚未连接调试设备。用 USB 或无线 ADB 连接后，这里会显示设备信息、快捷操作与上次调试现场。
              </p>
              <div className={Style.emptyActions}>
                <button type="button" className={Style.primaryBtn} onClick={() => main.showDevices()}>
                  {t('deviceManager')}
                </button>
                <button
                  type="button"
                  className={Style.ghostBtn}
                  onClick={() => store.selectPanel('shell')}
                >
                  打开终端（待连接）
                </button>
              </div>
              <ul className={Style.emptyHints}>
                <li>确认设备已开启 USB 调试，并授权本机。</li>
                <li>无线调试需先在设备管理器中配对 IP:端口。</li>
                <li>锁定设备可防止多设备时误切换目标。</li>
              </ul>
            </div>
          </div>
          <section className={Style.card}>
            <div className={Style.cardHead}>
              <h2>快捷操作</h2>
              <span className={Style.muted}>连接设备后可用</span>
            </div>
            <div className={Style.quickRow} style={{ justifyContent: 'flex-start' }}>
              <button type="button" className={Style.quickBtn} disabled>
                打开终端
              </button>
              <button type="button" className={Style.quickBtn} disabled>
                查看日志
              </button>
              <button type="button" className={Style.quickBtn} disabled>
                拉取文件
              </button>
              <button type="button" className={Style.quickBtn} disabled>
                截屏
              </button>
              <button type="button" className={Style.quickBtn} disabled>
                导出现场
              </button>
            </div>
          </section>
          <section className={Style.card}>
            <div className={Style.cardHead}>
              <h2>{t('lastDebug')}</h2>
              <span className={Style.muted}>无设备时不显示历史</span>
            </div>
            <p className={Style.muted} style={{ margin: 0 }}>
              不会填充虚假命令或日志筛选。连接真实设备后，这里会恢复该设备的上次调试摘要。
            </p>
          </section>
        </div>
      </div>
    )
  }

  if (isLoading && isEmpty(overview)) {
    return <PannelLoading />
  }

  const online =
    device.type !== 'offline' && device.type !== 'unauthorized' && !store.disconnectedDeviceId

  return (
    <div className={className('panel-body', Style.home)}>
      <div className={Style.brandLine} data-testid="home-brand">
        <span className={Style.brandLineName}>{DISPLAY_NAME}</span>
        <span className={Style.brandLineSub}>{DISPLAY_SUBTITLE}</span>
      </div>
      <div className={Style.layout}>
        <aside className={Style.deviceRail}>
          <div className={Style.railTitle}>{t('connectedDevices')}</div>
          <div className={Style.railList}>
            {devices.map((d) => (
              <button
                key={d.id}
                type="button"
                className={className(Style.railItem, {
                  [Style.railItemActive]: d.id === device.id,
                })}
                disabled={store.deviceLocked && d.id !== device.id}
                onClick={() => store.selectDevice(d)}
              >
                <div className={Style.railName}>{d.name || d.id}</div>
                <div className={Style.railSub}>
                  {serialTail(d.serialno || d.id)}
                  {store.deviceLocked && d.id === device.id ? ' · lock' : ''}
                </div>
              </button>
            ))}
          </div>
          <button
            type="button"
            className={Style.railManage}
            onClick={() => main.showDevices()}
          >
            {t('deviceManager')}
          </button>
        </aside>

        <div className={Style.mainCol}>
          <section className={Style.hero}>
            <div className={Style.heroLeft}>
              <div className={Style.deviceArt} aria-hidden>
                <div className={Style.deviceArtScreen} />
              </div>
              <div className={Style.heroInfo}>
                <h1 className={Style.deviceTitle}>{device.name || device.id}</h1>
                <div className={Style.heroMeta}>
                  <span className={className(Style.pill, online ? Style.pillOk : Style.pillBad)}>
                    {online ? t('deviceOnline') : t('deviceOffline')}
                  </span>
                  {store.deviceLocked && (
                    <span className={Style.pill}>
                      <NavIcon name="lock" size={12} /> {t('deviceLocked')}
                    </span>
                  )}
                  <span className={Style.mono}>
                    {(overview.processor as string) || t('unknown')}
                  </span>
                  <button
                    type="button"
                    className={Style.linkBtn}
                    onClick={() =>
                      copyText(String(overview.serialno || device.serialno || device.id))
                    }
                  >
                    SN {serialTail(String(overview.serialno || device.serialno || device.id))}
                    <NavIcon name="search" size={12} />
                  </button>
                </div>
              </div>
            </div>
            <div className={Style.heroActions}>
              <button type="button" className={Style.primaryBtn} onClick={() => go('shell')}>
                <NavIcon name="terminal" size={15} /> {t('openTerminal')}
              </button>
              <div className={Style.quickRow}>
                <Quick icon="scrollText" label={t('viewLogs')} onClick={() => go('logcat')} />
                <Quick icon="folder" label={t('pullFiles')} onClick={() => go('file')} />
                <Quick icon="monitor" label={t('screenshot')} onClick={() => go('screenshot')} />
                <Quick
                  icon="monitor"
                  label={t('screencast')}
                  onClick={() => main.showScreencast()}
                />
                <Quick
                  icon="wrench"
                  label={t('exportScene')}
                  onClick={() => {
                    try {
                      sessionStorage.setItem('aya.v2.openLogExport', '1')
                    } catch {
                      /* ignore */
                    }
                    go('shell')
                  }}
                />
              </div>
            </div>
          </section>

          <section className={Style.card}>
            <div className={Style.cardHead}>
              <h2>{t('lastDebug')}</h2>
              <span className={Style.muted}>{history.at || t('noRecentDebug')}</span>
            </div>
            <div className={Style.historyGrid}>
              <HistoryRow
                label={t('shell')}
                value={history.command || '—'}
                onClick={history.command ? backfillCommand : undefined}
              />
              <HistoryRow
                label={t('shellChrome.kernelLog')}
                value={history.logFilter || '—'}
                onClick={
                  history.logFilter
                    ? () => {
                        try {
                          sessionStorage.setItem(
                            'aya.v2.pendingLogFilter',
                            history.logFilter || ''
                          )
                        } catch {
                          /* ignore */
                        }
                        go('logcat')
                      }
                    : undefined
                }
              />
              <HistoryRow
                label={t('file')}
                value={history.filePath || '—'}
                onClick={history.filePath ? () => go('file') : undefined}
              />
            </div>
          </section>

          <section className={Style.card}>
            <div className={Style.cardHead}>
              <h2>{t('deviceInfo')}</h2>
              <div className={Style.cardActions}>
                <button type="button" className={Style.ghostBtn} onClick={refresh}>
                  {t('refresh')}
                </button>
                <button type="button" className={Style.ghostBtn} onClick={copyAll}>
                  {t('copyAll')}
                </button>
              </div>
            </div>
            <div className={Style.props}>
              <Prop label={t('androidVersion')} value={'Android ' + device.androidVersion + ' (API ' + device.sdkVersion + ')'} />
              <Prop label={t('kernelVersion')} value={str(overview.kernelVersion)} />
              <Prop
                label={t('processor')}
                value={
                  (overview.processor || t('unknown')) +
                  (overview.cpuNum ? ' · ' + t('cpuNum', { count: overview.cpuNum }) : '')
                }
              />
              <Prop label={t('abi') || 'ABI'} value={str(overview.abi)} />
              <Prop
                label={t('physicalResolution')}
                value={
                  overview.physicalResolution
                    ? overview.physicalResolution +
                      (overview.physicalDensity ? ' · ' + overview.physicalDensity + ' dpi' : '')
                    : null
                }
              />
              <Prop
                label={t('memory')}
                value={overview.memTotal ? fileSize(overview.memTotal as number) : null}
              />
              <Prop
                label={t('storage')}
                value={
                  overview.storageTotal
                    ? fileSize(overview.storageUsed as number) +
                      ' / ' +
                      fileSize(overview.storageTotal as number)
                    : null
                }
              />
              <Prop label="Wi-Fi" value={str(overview.wifi)} />
              <Prop label={t('ipAddress')} value={str(overview.ip)} />
              <Prop label={t('macAddress')} value={str(overview.mac)} />
              <Prop
                label={t('fontScale')}
                value={overview.fontScale ? overview.fontScale + 'x' : '1x'}
                onClick={
                  overview.fontScale
                    ? () => setFontAdjustModalVisible(true)
                    : undefined
                }
              />
              <Prop label={t('serialno')} value={str(overview.serialno || device.serialno || device.id)} />
            </div>
            <div className={Style.extraActions}>
              <button type="button" className={Style.ghostBtn} onClick={() => setPortModalVisible(true)}>
                {t('portMapping')}
              </button>
              <button
                type="button"
                className={Style.ghostBtn}
                onClick={() => setRemoteControllerModalVisible(true)}
              >
                {t('remoteController') || 'Remote'}
              </button>
              <button type="button" className={Style.ghostBtn} onClick={openUnlockRemount}>
                Unlock Remount
              </button>
            </div>
          </section>
        </div>
      </div>

      <FontAdjustModal
        visible={fontAdjustModalVisible}
        initialScale={(overview.fontScale as number) || 1}
        onClose={() => setFontAdjustModalVisible(false)}
      />
      <PortMappingModal
        visible={portModalVisible}
        onClose={() => setPortModalVisible(false)}
      />
      <RemoteControllerModal
        visible={remoteControllerModalVisible}
        onClose={() => setRemoteControllerModalVisible(false)}
      />
    </div>
  )
})

function str(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null
  return String(v)
}

function Quick(props: { icon: string; label: string; onClick: () => void }) {
  return (
    <button type="button" className={Style.quickBtn} onClick={props.onClick} title={props.label}>
      <NavIcon name={props.icon} size={15} />
      <span>{props.label}</span>
    </button>
  )
}

function HistoryRow(props: { label: string; value: string; onClick?: () => void }) {
  return (
    <button
      type="button"
      className={Style.historyRow}
      onClick={props.onClick}
      disabled={!props.onClick}
    >
      <span className={Style.historyLabel}>{props.label}</span>
      <span className={Style.historyValue}>{props.value}</span>
    </button>
  )
}

function Prop(props: { label: string; value: string | null; onClick?: () => void }) {
  const unavailable = !props.value
  return (
    <button
      type="button"
      className={Style.prop}
      disabled={!props.onClick && unavailable}
      onClick={() => {
        if (props.onClick) props.onClick()
        else if (props.value) {
          copy(props.value)
          notify(t('copied'), { icon: 'success' })
        }
      }}
    >
      <div className={Style.propLabel}>{props.label}</div>
      <div className={className(Style.propValue, { [Style.unavailable]: unavailable })}>
        {unavailable ? t('unavailable') : props.value}
      </div>
    </button>
  )
}
