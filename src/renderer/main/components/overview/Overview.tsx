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
import { serialTail, displayDeviceName } from '../appshell/nav'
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

  const hasHistory = !!(history.command || history.logFilter || history.filePath)

  return (
    <div className={className('panel-body', Style.home)} data-testid="device-home">
      <div className={Style.page}>
        <section className={Style.hero}>
          <div className={Style.heroLeft}>
            <div className={Style.deviceArt} aria-hidden>
              <svg viewBox="0 0 88 118" className={Style.deviceArtSvg} fill="none" aria-hidden="true">
                <rect x="5" y="3" width="78" height="112" rx="14" stroke="#667085" strokeWidth="2.4" fill="#F8FAFC" />
                <rect x="13" y="14" width="62" height="84" rx="5" fill="url(#ayaDeviceGrad)" stroke="#A5B4FC" strokeWidth="1.2" />
                <rect x="36" y="7" width="16" height="3" rx="1.5" fill="#D0D5DD" />
                <circle cx="44" cy="108" r="4.5" fill="#98A2B3" />
                <defs>
                  <linearGradient id="ayaDeviceGrad" x1="13" y1="14" x2="75" y2="98" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#DBEAFE" />
                    <stop offset="0.55" stopColor="#F8FAFC" />
                    <stop offset="1" stopColor="#EEF2FF" />
                  </linearGradient>
                </defs>
              </svg>
            </div>
            <div className={Style.heroInfo}>
              <h1 className={Style.deviceTitle}>{displayDeviceName(device.name, device.serialno || device.id)}</h1>
              <div className={Style.heroMeta}>
                <span className={className(Style.pill, online ? Style.pillOk : Style.pillBad)}>
                  {online ? t('deviceOnline') : t('deviceOffline')}
                </span>
                {store.deviceLocked && (
                  <span className={Style.pill}>
                    <NavIcon name="lock" size={12} /> {t('deviceLocked')}
                  </span>
                )}
                {(overview.processor as string) && (
                  <span className={Style.mono}>{String(overview.processor)}</span>
                )}
                <button
                  type="button"
                  className={Style.linkBtn}
                  onClick={() =>
                    copyText(String(overview.serialno || device.serialno || device.id))
                  }
                >
                  SN {serialTail(String(overview.serialno || device.serialno || device.id))}
                </button>
                {device.androidVersion && (
                  <span className={Style.metaSoft}>Android {device.androidVersion}</span>
                )}
              </div>
            </div>
          </div>
          <div className={Style.heroPrimary}>
            <button type="button" className={Style.primaryBtn} onClick={() => go('shell')}>
              <NavIcon name="terminal" size={16} /> {t('openTerminal')}
            </button>
          </div>
        </section>

        <div className={Style.actionBar} role="toolbar" aria-label="device actions">
          <Quick icon="scrollText" label={t('viewLogs')} onClick={() => go('logcat')} />
          <Quick icon="folder" label={t('pullFiles')} onClick={() => go('file')} />
          <Quick icon="monitor" label={t('screenshot')} onClick={() => go('screenshot')} />
          <Quick icon="monitor" label={t('screencast')} onClick={() => main.showScreencast()} />
          <Quick
            icon="package"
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

        <section className={Style.section}>
          <div className={Style.sectionHead}>
            <h2>{t('lastDebug')}</h2>
            <span className={Style.muted}>{hasHistory ? history.at || '' : t('noRecentDebug')}</span>
          </div>
          {hasHistory ? (
            <div className={Style.historyGrid}>
              <HistoryRow
                label={t('shell')}
                value={history.command || '—'}
                actionLabel={history.command ? t('loadCommand') || '载入命令' : undefined}
                onClick={history.command ? backfillCommand : undefined}
              />
              <HistoryRow
                label={t('shellChrome.kernelLog')}
                value={history.logFilter || '—'}
                actionLabel={history.logFilter ? '恢复筛选' : undefined}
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
                actionLabel={history.filePath ? '打开目录' : undefined}
                onClick={history.filePath ? () => go('file') : undefined}
              />
            </div>
          ) : (
            <div className={Style.historyEmpty}>暂无上次调试记录</div>
          )}
        </section>

        <section className={Style.section}>
          <div className={Style.sectionHead}>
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

          <div className={Style.propGroups}>
            <div className={Style.propGroup}>
              <h3 className={Style.propGroupTitle}>系统信息</h3>
              <div className={Style.propList}>
                <Prop label={t('androidVersion')} value={'Android ' + device.androidVersion + ' (API ' + device.sdkVersion + ')'} />
                <Prop label={t('kernelVersion')} value={str(overview.kernelVersion)} />
                <Prop label={t('serialno')} value={str(overview.serialno || device.serialno || device.id)} />
                <Prop
                  label={t('fontScale')}
                  value={overview.fontScale ? overview.fontScale + 'x' : '1x'}
                  onClick={
                    overview.fontScale ? () => setFontAdjustModalVisible(true) : undefined
                  }
                />
              </div>
            </div>
            <div className={Style.propGroup}>
              <h3 className={Style.propGroupTitle}>硬件信息</h3>
              <div className={Style.propList}>
                <Prop
                  label={t('processor')}
                  value={
                    (overview.processor || t('unknown')) +
                    (overview.cpuNum ? ' · ' + t('cpuNum', { count: overview.cpuNum }) : '')
                  }
                />
                <Prop label={t('abi') || 'ABI'} value={str(overview.abi)} />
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
              </div>
            </div>
            <div className={Style.propGroup}>
              <h3 className={Style.propGroupTitle}>显示信息</h3>
              <div className={Style.propList}>
                <Prop
                  label={t('physicalResolution')}
                  value={
                    overview.physicalResolution
                      ? String(overview.physicalResolution) +
                        (overview.physicalDensity ? ' · ' + overview.physicalDensity + ' dpi' : '')
                      : null
                  }
                />
                <Prop label={t('resolution') || '分辨率'} value={str(overview.resolution)} />
              </div>
            </div>
            <div className={Style.propGroup}>
              <h3 className={Style.propGroupTitle}>网络信息</h3>
              <div className={Style.propList}>
                <Prop label="Wi-Fi" value={str(overview.wifi)} />
                <Prop label={t('ipAddress')} value={str(overview.ip)} />
                <Prop label={t('macAddress')} value={str(overview.mac)} />
              </div>
            </div>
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
            {devices.length > 1 && (
              <button type="button" className={Style.ghostBtn} onClick={() => main.showDevices()}>
                {t('deviceManager')}
              </button>
            )}
          </div>
        </section>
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

function HistoryRow(props: {
  label: string
  value: string
  actionLabel?: string
  onClick?: () => void
}) {
  return (
    <div className={Style.historyRow}>
      <span className={Style.historyLabel}>{props.label}</span>
      <span className={Style.historyValue} title={props.value}>
        {props.value}
      </span>
      {props.onClick && props.actionLabel ? (
        <button type="button" className={Style.historyAction} onClick={props.onClick}>
          {props.actionLabel}
        </button>
      ) : null}
    </div>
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
