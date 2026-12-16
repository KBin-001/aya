import LunaModal from 'luna-modal/react'
import LunaSetting, {
  LunaSettingButton,
  LunaSettingCheckbox,
  LunaSettingMarkdown,
  LunaSettingSelect,
  LunaSettingSeparator,
  LunaSettingTitle,
} from 'luna-setting/react'
import { notify } from 'share/renderer/lib/util'
import { t } from 'common/util'
import Style from './SettingsModal.module.scss'
import { createPortal } from 'react-dom'
import { observer } from 'mobx-react-lite'
import contain from 'licia/contain'
import debounce from 'licia/debounce'
import SettingPath from 'share/renderer/components/SettingPath'
import store from '../../store'
import { IModalProps } from 'share/common/types'
import { IConfigImportMode } from 'common/types'

const notifyRequireReload = debounce(() => {
  notify(t('requireReload'), { icon: 'info' })
}, 1000)

export default observer(function SettingsModal(props: IModalProps) {
  function onChange(key, val) {
    if (contain(['language', 'useNativeTitlebar'], key)) {
      notifyRequireReload()
    }
    store.settings.set(key, val)
  }

  async function handleExport() {
    try {
      const result = await main.exportConfig()
      if (!result.filePath) {
        return
      }
      notify(t('exportConfigDone', { path: result.filePath }), {
        icon: 'success',
      })
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), {
        icon: 'error',
      })
    }
  }

  async function handleImport(mode: IConfigImportMode) {
    try {
      const result = await main.importConfig(mode)
      if (result.cancelled) {
        return
      }
      notify(t('importConfigDone', { count: result.imported }), {
        icon: 'success',
      })
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), {
        icon: 'error',
      })
    }
  }

  return createPortal(
    <LunaModal
      title={t('settings')}
      width={520}
      visible={props.visible}
      onClose={props.onClose}
    >
      <LunaSetting className={Style.settings} onChange={onChange}>
        <LunaSettingTitle title={t('appearance')} />
        <LunaSettingSelect
          keyName="theme"
          value={store.settings.theme}
          title={t('theme')}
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
          options={{
            [t('sysPreference')]: 'system',
            ['العربية']: 'ar',
            English: 'en-US',
            ['Français']: 'fr',
            ['Português']: 'pt',
            ['Español']: 'es',
            ['Русский']: 'ru',
            ['Türkçe']: 'tr',
            ['中文']: 'zh-CN',
            ['繁體中文']: 'zh-TW',
          }}
        />
        <LunaSettingCheckbox
          keyName="useNativeTitlebar"
          value={store.settings.useNativeTitlebar}
          description={t('useNativeTitlebar')}
        />
        <LunaSettingSeparator />
        <LunaSettingTitle title="ADB" />
        <SettingPath
          title={t('adbPath')}
          value={store.settings.adbPath}
          onChange={(val) => {
            notifyRequireReload()
            store.settings.set('adbPath', val)
          }}
          options={{
            properties: ['openFile'],
          }}
        />
        <LunaSettingCheckbox
          keyName="killAdbWhenExit"
          value={store.settings.killAdbWhenExit}
          description={t('killAdbWhenExit')}
        />
        <LunaSettingButton
          description={t('restartAya')}
          onClick={async () => {
            // 等待设置写入队列和主进程 FileStore 的 300ms 防抖落盘后再重启。
            await store.settings.flush()
            await new Promise((resolve) => window.setTimeout(resolve, 400))
            await main.relaunch()
          }}
        />
        <LunaSettingSeparator />
        <LunaSettingSeparator />
        <LunaSettingTitle title="终端" />
        <LunaSettingMarkdown
          markdown="终端字体、历史与快捷命令可在终端页内调整；同屏调试开关保存在本地。"
        />
        <LunaSettingSeparator />
        <LunaSettingTitle title="日志" />
        <LunaSettingMarkdown
          markdown="Logcat 与内核日志共享筛选关键字与导出场锁定设备。现场导出从日志页右侧抽屉发起。"
        />
        <LunaSettingSeparator />
        <LunaSettingTitle title="性能采集" />
        <LunaSettingMarkdown
          markdown="性能页按概览 / CPU / 电池 / 显示等子页采样；无设备时不发起采集。"
        />
        <LunaSettingSeparator />
        <LunaSettingTitle title="文件传输" />
        <LunaSettingMarkdown
          markdown="文件页左侧提供常用路径；传输队列显示在底部。"
        />
        <LunaSettingSeparator />
        <LunaSettingTitle title="快捷键" />
        <LunaSettingMarkdown
          markdown="Ctrl/Cmd+K 命令面板。终端内可开关同屏调试与命令抽屉。"
        />
        <LunaSettingSeparator />
        <LunaSettingTitle title={t('data')} />
        <LunaSettingMarkdown markdown={t('exportManifest')} />
        <LunaSettingButton
          description={t('exportConfig')}
          onClick={() => void handleExport()}
        />
        <LunaSettingButton
          description={t('importConfigMerge')}
          onClick={() => void handleImport('merge')}
        />
        <LunaSettingButton
          description={t('importConfigReplace')}
          onClick={() => void handleImport('replace')}
        />
      <LunaSettingSeparator />
        <LunaSettingTitle title="关于" />
        <LunaSettingMarkdown markdown="AYA 重制版 · 面向 Android BSP / 驱动调试。" />
        </LunaSetting>
    </LunaModal>,
    document.body
  )
})
