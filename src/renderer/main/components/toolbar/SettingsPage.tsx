import { observer } from 'mobx-react-lite'
import { useEffect, useState } from 'react'
import className from 'licia/className'
import contain from 'licia/contain'
import debounce from 'licia/debounce'
import LunaSetting, {
  LunaSettingMarkdown,
  LunaSettingTitle,
} from 'luna-setting/react'
import { notify } from 'share/renderer/lib/util'
import { t } from 'common/util'
import store from '../../store'
import logSession from '../../store/logSession'
import Style from './SettingsPage.module.scss'
import AppSelect from './AppSelect'
import AppSwitch from './AppSwitch'
import { IConfigImportMode } from 'common/types'
import { DISPLAY_NAME, DISPLAY_SUBTITLE } from 'common/brand'

const notifyRequireReload = debounce(() => {
  notify(t('requireReload'), { icon: 'info' })
}, 1000)

const SECTIONS = [
  { id: 'general', title: '通用' },
  { id: 'appearance', title: '外观' },
  { id: 'adb', title: '设备与 ADB' },
  { id: 'shell', title: '终端' },
  { id: 'logs', title: '日志' },
  { id: 'perf', title: '性能采集' },
  { id: 'files', title: '文件传输' },
  { id: 'shortcuts', title: '快捷键' },
  { id: 'config', title: '配置导入导出' },
  { id: 'about', title: '关于' },
] as const

type SectionId = (typeof SECTIONS)[number]['id']

interface IAdbPathStatus {
  configured: string
  effective: string
  source: 'configured' | 'bundled' | 'path'
  configuredValid: boolean
}

export default observer(function SettingsPage(props: { onClose: () => void }) {
  void props
  const [section, setSection] = useState<SectionId>('appearance')
  const [adbStatus, setAdbStatus] = useState<IAdbPathStatus | null>(null)

  // 进入 ADB 分区或修改路径时，向主进程查询路径是否有效及当前回退结果。
  useEffect(() => {
    if (section !== 'adb') {
      return
    }
    let cancelled = false
    main
      .getAdbPathStatus()
      .then((status: IAdbPathStatus) => {
        if (!cancelled) {
          setAdbStatus(status)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAdbStatus(null)
        }
      })
    return () => {
      cancelled = true
    }
  }, [section, store.settings.adbPath])

  async function handleRestart() {
    // 先等待设置 IPC 全部送达，再等待主进程 FileStore 的 300ms 防抖落盘，
    // 否则改完 ADB 路径立刻重启可能丢失最后一次修改。
    await store.settings.flush()
    await new Promise((resolve) => window.setTimeout(resolve, 400))
    await main.relaunch()
  }

  function onChange(key: string, val: any) {
    if (
      !contain(
        ['language', 'theme', 'adbPath', 'killAdbWhenExit', 'useNativeTitlebar'],
        key
      )
    ) {
      return
    }
    if (contain(['language', 'useNativeTitlebar'], key)) {
      notifyRequireReload()
    }
    store.settings.set(key, val)
  }

  async function handleExport() {
    try {
      const result = await main.exportConfig()
      if (!result.filePath) return
      notify(t('exportConfigDone', { path: result.filePath }), { icon: 'success' })
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), { icon: 'error' })
    }
  }

  async function handleImport(mode: IConfigImportMode) {
    try {
      const result = await main.importConfig(mode)
      if (result.cancelled) return
      notify(t('importConfigDone', { count: result.imported }), { icon: 'success' })
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), { icon: 'error' })
    }
  }

  return (
    <div className={Style.page} data-testid="settings-page">
      <aside className={Style.nav}>
        <div className={Style.navHead}>
          <h1>设置</h1>
          <p className={Style.navSub}>偏好与运行选项</p>
        </div>
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            className={className(Style.navItem, {
              [Style.navItemActive]: section === s.id,
            })}
            onClick={() => setSection(s.id)}
          >
            {s.title}
          </button>
        ))}
      </aside>
      <main className={Style.body}>
        <LunaSetting className={Style.settings} onChange={onChange}>
          {section === 'general' && (
            <>
              <LunaSettingTitle title="通用" />
              <LunaSettingMarkdown markdown="设备锁定、语言与启动行为。更多终端/日志选项见对应分区。" />
              <div className={Style.customRow}>
                <div className={Style.customText}>
                  <div className={Style.customTitle}>{t('killAdbWhenExit')}</div>
                  <div className={Style.customDesc}>退出应用时结束本机 ADB 服务。</div>
                </div>
                <div className={Style.controlSlot}>
                <AppSwitch
                  ariaLabel={t('killAdbWhenExit')}
                  checked={!!store.settings.killAdbWhenExit}
                  onChange={(val) => onChange('killAdbWhenExit', val)}
                />
              </div>
              </div>
            </>
          )}
          {section === 'appearance' && (
            <>
              <LunaSettingTitle title={t('appearance')} />
              <div className={Style.customRow}>
                <div className={Style.customText}>
                  <div className={Style.customTitle}>{t('theme')}</div>
                  <div className={Style.customDesc}>
                    界面配色。跟随系统时与操作系统外观保持一致。
                  </div>
                </div>
                <div className={Style.controlSlot}>
                <AppSelect
                  ariaLabel={t('theme')}
                  value={store.settings.theme}
                  options={[
                    { label: t('sysPreference'), value: 'system' },
                    { label: t('light'), value: 'light' },
                    { label: t('dark'), value: 'dark' },
                  ]}
                  onChange={(val) => onChange('theme', val)}
                />
              </div>
              </div>
              <div className={Style.customRow}>
                <div className={Style.customText}>
                  <div className={Style.customTitle}>{t('language')}</div>
                  <div className={Style.customDesc}>
                    界面语言。修改后需要重新加载应用。
                  </div>
                </div>
                <div className={Style.controlSlot}>
                <AppSelect
                  ariaLabel={t('language')}
                  value={store.settings.language}
                  options={[
                    { label: t('sysPreference'), value: 'system' },
                    { label: 'English', value: 'en-US' },
                    { label: '中文', value: 'zh-CN' },
                    { label: '繁體中文', value: 'zh-TW' },
                  ]}
                  onChange={(val) => onChange('language', val)}
                />
              </div>
              </div>
              <div className={Style.customRow}>
                <div className={Style.customText}>
                  <div className={Style.customTitle}>{t('useNativeTitlebar')}</div>
                  <div className={Style.customDesc}>
                    使用系统原生窗口标题栏。修改后需要重新加载应用。
                  </div>
                </div>
                <div className={Style.controlSlot}>
                <AppSwitch
                  ariaLabel={t('useNativeTitlebar')}
                  checked={!!store.settings.useNativeTitlebar}
                  onChange={(val) => onChange('useNativeTitlebar', val)}
                />
              </div>
              </div>
            </>
          )}
          {section === 'adb' && (
            <>
              <LunaSettingTitle title="设备与 ADB" />
              <div className={Style.customRow}>
                <div className={Style.customText}>
                  <div className={Style.customTitle}>{t('adbPath')}</div>
                  <div className={Style.customDesc}>本机 adb 可执行文件路径。修改后需要重新加载应用。</div>
                  {adbStatus && (
                    <div
                      className={Style.customDesc}
                      style={
                        adbStatus.configuredValid
                          ? undefined
                          : { color: '#d92d20' }
                      }
                    >
                      {adbStatus.configuredValid
                        ? `路径有效；重新加载后将使用：${adbStatus.effective}`
                        : `路径无效，将被忽略；当前回退到：${adbStatus.effective}`}
                    </div>
                  )}
                </div>
                <div className={Style.controlSlot}>
                  <input
                    type="text"
                    className={Style.pathInput}
                    /* round2g-path-inline */
                    style={{
                      width: 420,
                      minWidth: 320,
                      height: 34,
                      boxSizing: 'border-box',
                      padding: '0 12px',
                      border: '1px solid #d0d5dd',
                      borderRadius: 8,
                      background: '#f7f8fa',
                      color: '#181d25',
                      fontSize: 13.5,
                    }}
                    value={store.settings.adbPath || ''}
                    placeholder="/usr/bin/adb 或 adb.exe 路径"
                    spellCheck={false}
                    aria-label={t('adbPath')}
                    onChange={(e) => {
                      notifyRequireReload()
                      store.settings.set('adbPath', e.target.value)
                    }}
                  />
                  <button
                    type="button"
                    className={Style.rowAction}
                    onClick={async () => {
                      const { filePaths } = await main.showOpenDialog({
                        properties: ['openFile'],
                      })
                      if (filePaths && filePaths[0]) {
                        notifyRequireReload()
                        store.settings.set('adbPath', filePaths[0])
                      }
                    }}
                  >
                    {t('browse')}
                  </button>
                </div>
              </div>
              <div className={Style.customRow}>
                <div className={Style.customText}>
                  <div className={Style.customTitle}>{t('killAdbWhenExit')}</div>
                  <div className={Style.customDesc}>退出应用时结束本机 ADB 服务。</div>
                </div>
                <div className={Style.controlSlot}>
                <AppSwitch
                  ariaLabel={t('killAdbWhenExit')}
                  checked={!!store.settings.killAdbWhenExit}
                  onChange={(val) => onChange('killAdbWhenExit', val)}
                />
              </div>
              </div>
              <div className={Style.customRow}>
                <div className={Style.customText}>
                  <div className={Style.customTitle}>{t('restartAya')}</div>
                  <div className={Style.customDesc}>重新加载应用以应用路径与语言等改动。</div>
                </div>
                <div className={Style.controlSlot}>
                <button
                  type="button"
                  className={Style.rowAction}
                  onClick={() => void handleRestart()}
                >
                  {t('restartAya')}
                </button>
              </div>
              </div>

            </>
          )}
          {section === 'shell' && (
            <>
              <LunaSettingTitle title="终端" />
              <div className={Style.customRow}>
                <div className={Style.customText}>
                  <div className={Style.customTitle}>同屏调试</div>
                  <div className={Style.customDesc}>终端底部显示日志面板，便于边敲命令边看日志。</div>
                </div>
                <div className={Style.controlSlot}>
                <AppSwitch
                  ariaLabel="同屏调试"
                  checked={!!store.shellDualDebug}
                  onChange={(val) => store.setShellDualDebug(val)}
                />
              </div>
              </div>
              <LunaSettingMarkdown markdown="字体、历史与快捷命令在终端页内调整。历史命令只回填，不会自动执行。" />
            </>
          )}
          {section === 'logs' && (
            <>
              <LunaSettingTitle title="日志" />
              <div className={Style.customRow}>
                <div className={Style.customText}>
                  <div className={Style.customTitle}>自动跟随</div>
                  <div className={Style.customDesc}>日志自动滚动到最新一行。</div>
                </div>
                <div className={Style.controlSlot}>
                <AppSwitch
                  ariaLabel="自动跟随"
                  checked={!!logSession.follow}
                  onChange={(val) => logSession.setFollow(val)}
                />
              </div>
              </div>
              <LunaSettingMarkdown markdown="Logcat 与内核日志共享筛选关键字。现场导出从日志页右侧抽屉发起；打开抽屉时锁定当时目标设备。" />
            </>
          )}
          {section === 'perf' && (
            <>
              <LunaSettingTitle title="性能采集" />
              <div className={Style.customRow}>
                <div className={Style.customText}>
                  <div className={Style.customTitle}>采样范围</div>
                  <div className={Style.customDesc}>性能页按概览 / CPU / 电池 / 显示等子页采样；无设备时不发起采集。</div>
                </div>
                <div className={Style.controlSlot}>
                  <span className={Style.kbd}>页面内控制</span>
                </div>
              </div>
            </>
          )}
          {section === 'files' && (
            <>
              <LunaSettingTitle title="文件传输" />
              <div className={Style.customRow}>
                <div className={Style.customText}>
                  <div className={Style.customTitle}>文件预览</div>
                  <div className={Style.customDesc}>选中文件时显示预览面板。</div>
                </div>
                <div className={Style.controlSlot}>
                <AppSwitch
                  ariaLabel="文件预览"
                  checked={!!store.file.showPreview}
                  onChange={(val) => store.file.set('showPreview', val)}
                />
              </div>
              </div>
              <div className={Style.customRow}>
                <div className={Style.customText}>
                  <div className={Style.customTitle}>列表视图</div>
                  <div className={Style.customDesc}>文件页默认使用列表视图（行高更易读）。</div>
                </div>
                <div className={Style.controlSlot}>
                <AppSwitch
                  ariaLabel="列表视图"
                  checked={!!store.file.listView}
                  onChange={(val) => store.file.set('listView', val)}
                />
              </div>
              </div>
            </>
          )}
          {section === 'shortcuts' && (
            <>
              <LunaSettingTitle title="快捷键" />
              <div className={Style.customRow}>
                <div className={Style.customText}>
                  <div className={Style.customTitle}>打开命令面板</div>
                  <div className={Style.customDesc}>在任意页面快速搜索并执行已有命令。</div>
                </div>
                <div className={Style.controlSlot}>
                  <kbd className={Style.kbd}>Ctrl / Cmd + K</kbd>
                </div>
              </div>
              <div className={Style.customRow}>
                <div className={Style.customText}>
                  <div className={Style.customTitle}>关闭弹层</div>
                  <div className={Style.customDesc}>关闭命令面板、命令抽屉或其他弹层。</div>
                </div>
                <div className={Style.controlSlot}>
                  <kbd className={Style.kbd}>Esc</kbd>
                </div>
              </div>
            </>
          )}
          {section === 'config' && (
            <>
              <LunaSettingTitle title="配置导入导出" />
              <div className={Style.customRow}>
                <div className={Style.customText}>
                  <div className={Style.customTitle}>{t('exportConfig')}</div>
                  <div className={Style.customDesc}>导出当前配置到本地文件。</div>
                </div>
                <div className={Style.controlSlot}>
                  <button type="button" className={Style.rowAction} onClick={handleExport}>
                    导出
                  </button>
                </div>
              </div>
              <div className={Style.customRow}>
                <div className={Style.customText}>
                  <div className={Style.customTitle}>{t('importConfigMerge')}</div>
                  <div className={Style.customDesc}>与现有配置合并导入。</div>
                </div>
                <div className={Style.controlSlot}>
                <button
                  type="button"
                  className={Style.rowAction}
                  onClick={() => handleImport('merge')}
                >
                  合并导入
                </button>
              </div>
              </div>
              <div className={Style.customRow}>
                <div className={Style.customText}>
                  <div className={Style.customTitle}>{t('importConfigReplace')}</div>
                  <div className={Style.customDesc}>用导入文件替换现有配置。</div>
                </div>
                <div className={Style.controlSlot}>
                <button
                  type="button"
                  className={Style.rowAction}
                  onClick={() => handleImport('replace')}
                >
                  替换导入
                </button>
              </div>
              </div>
            </>
          )}
          {section === 'about' && (
            <>
              <LunaSettingTitle title="关于" />
              <div className={Style.customRow}>
                <div className={Style.customText}>
                  <div className={Style.customTitle}>{DISPLAY_NAME}</div>
                  <div className={Style.customDesc}>{DISPLAY_SUBTITLE}</div>
                </div>
                <div className={Style.controlSlot}>
                  <span className={Style.kbd}>基于 AYA</span>
                </div>
              </div>
              <div className={Style.customRow}>
                <div className={Style.customText}>
                  <div className={Style.customTitle}>开源许可</div>
                  <div className={Style.customDesc}>基于开源项目 AYA（liriliri / surunzi），遵循 AGPL-3.0 许可证。</div>
                </div>
                <div className={Style.controlSlot} />
              </div>
            </>
          )}
        </LunaSetting>
      </main>
    </div>
  )
})
