import { observer } from 'mobx-react-lite'
import { useState } from 'react'
import className from 'licia/className'
import contain from 'licia/contain'
import debounce from 'licia/debounce'
import LunaSetting, {
  LunaSettingButton,
  LunaSettingCheckbox,
  LunaSettingMarkdown,
  LunaSettingSelect,
  LunaSettingSeparator,
  LunaSettingTitle,
} from 'luna-setting/react'
import SettingPath from 'share/renderer/components/SettingPath'
import { notify } from 'share/renderer/lib/util'
import { t } from 'common/util'
import store from '../../store'
import logSession from '../../store/logSession'
import Style from './SettingsPage.module.scss'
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

export default observer(function SettingsPage(props: { onClose: () => void }) {
  const [section, setSection] = useState<SectionId>('appearance')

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
              <LunaSettingCheckbox
                keyName="killAdbWhenExit"
                value={store.settings.killAdbWhenExit}
                description={t('killAdbWhenExit')}
              />
            </>
          )}
          {section === 'appearance' && (
            <>
              <LunaSettingTitle title={t('appearance')} />
              <LunaSettingSelect
                keyName="theme"
                value={store.settings.theme}
                title={t('theme')}
                description="界面配色。跟随系统时与操作系统外观保持一致。"
                options={{
                  [t('sysPreference')]: 'system',
                  [t('light')]: 'light',
                  [t('dark')]: 'dark',
                }}
              />
              <LunaSettingSelect
                keyName="language"
                value={store.settings.language}
                title={t('language')}
                description="界面语言。修改后需要重新加载应用。"
                options={{
                  [t('sysPreference')]: 'system',
                  English: 'en-US',
                  ['中文']: 'zh-CN',
                  ['繁體中文']: 'zh-TW',
                }}
              />
              <LunaSettingCheckbox
                keyName="useNativeTitlebar"
                value={store.settings.useNativeTitlebar}
                description={t('useNativeTitlebar')}
              />
            </>
          )}
          {section === 'adb' && (
            <>
              <LunaSettingTitle title="设备与 ADB" />
              <SettingPath
                title={t('adbPath')}
                value={store.settings.adbPath}
                onChange={(val) => {
                  notifyRequireReload()
                  store.settings.set('adbPath', val)
                }}
                options={{ properties: ['openFile'] }}
              />
              <LunaSettingCheckbox
                keyName="killAdbWhenExit"
                value={store.settings.killAdbWhenExit}
                description={t('killAdbWhenExit')}
              />
              <LunaSettingButton
                description={t('restartAya')}
                onClick={() => main.relaunch()}
              />
            </>
          )}
          {section === 'shell' && (
            <>
              <LunaSettingTitle title="终端" />
              <LunaSettingCheckbox
                keyName="shellDualDebug"
                value={store.shellDualDebug}
                description="同屏调试：终端底部显示日志面板"
                onChange={(val) => store.setShellDualDebug(val)}
              />
              <LunaSettingMarkdown markdown="字体、历史与快捷命令在终端页内调整。历史命令只回填，不会自动执行。" />
            </>
          )}
          {section === 'logs' && (
            <>
              <LunaSettingTitle title="日志" />
              <LunaSettingCheckbox
                keyName="logFollow"
                value={logSession.follow}
                description="日志自动跟随最新一行"
                onChange={(val) => logSession.setFollow(val)}
              />
              <LunaSettingMarkdown markdown="Logcat 与内核日志共享筛选关键字。现场导出从日志页右侧抽屉发起；打开抽屉时锁定当时目标设备。" />
            </>
          )}
          {section === 'perf' && (
            <>
              <LunaSettingTitle title="性能采集" />
              <LunaSettingMarkdown markdown="性能页按概览 / CPU / 电池 / 显示等子页采样；无设备时不发起采集。" />
            </>
          )}
          {section === 'files' && (
            <>
              <LunaSettingTitle title="文件传输" />
              <LunaSettingCheckbox
                keyName="fileShowPreview"
                value={store.file.showPreview}
                description="选中文件时显示预览"
                onChange={(val) => store.file.set('showPreview', val)}
              />
              <LunaSettingCheckbox
                keyName="fileListView"
                value={store.file.listView}
                description="文件列表使用列表视图"
                onChange={(val) => store.file.set('listView', val)}
              />
              <LunaSettingMarkdown markdown="文件页左侧提供常用路径；未选中文件时预览栏收起。" />
            </>
          )}
          {section === 'shortcuts' && (
            <>
              <LunaSettingTitle title="快捷键" />
              <LunaSettingMarkdown markdown="Ctrl/Cmd + K：打开命令面板。" />
              <LunaSettingMarkdown markdown="Esc：关闭命令抽屉或弹层。" />
            </>
          )}
          {section === 'config' && (
            <>
              <LunaSettingTitle title="配置导入导出" />
              <LunaSettingButton description={t('exportConfig')} onClick={handleExport} />
              <LunaSettingButton
                description={t('importConfigMerge')}
                onClick={() => handleImport('merge')}
              />
              <LunaSettingButton
                description={t('importConfigReplace')}
                onClick={() => handleImport('replace')}
              />
            </>
          )}
          {section === 'about' && (
            <>
              <LunaSettingTitle title="关于" />
              <LunaSettingMarkdown markdown={DISPLAY_NAME} />
              <LunaSettingMarkdown markdown={DISPLAY_SUBTITLE} />
              <LunaSettingMarkdown markdown="基于开源项目 AYA（liriliri / surunzi），遵循 AGPL-3.0 许可证。" />
            </>
          )}
        </LunaSetting>
      </main>
    </div>
  )
})
