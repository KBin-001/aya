import { observer } from 'mobx-react-lite'
import { useState } from 'react'
import className from 'licia/className'
import { t } from 'common/util'
import store from '../../store'
import logSession from '../../store/logSession'
import Style from './Logcat.module.scss'
import { serialTail } from '../appshell/nav'

export default observer(function LogSceneExportDrawer() {
  const device = store.device
  const lockedId = logSession.exportLockedDeviceId
  const [includeKernel, setIncludeKernel] = useState(true)
  const [includeLogcat, setIncludeLogcat] = useState(true)
  const [includeProps, setIncludeProps] = useState(true)
  const [includeDir, setIncludeDir] = useState(false)
  const [range, setRange] = useState('5m')
  const [note, setNote] = useState('')
  const [outputDir, setOutputDir] = useState(
    () => localStorage.getItem('aya.v2.exportDir') || ''
  )
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const progress = logSession.exportState

  if (!logSession.exportDrawerOpen) return null

  const label = device
    ? device.name + ' ···' + serialTail(device.serialno || device.id)
    : lockedId && lockedId !== 'unconnected'
      ? lockedId
      : t('deviceNotConnected')

  async function startExport() {
    if (!device && !lockedId) return
    setBusy(true)
    setStatus('准备导出…')
    try {
      localStorage.setItem('aya.v2.exportDir', outputDir)
      // Prefer shell export panel flow for full MTK/path export when available.
      try {
        sessionStorage.setItem('aya.v2.openLogExport', '1')
        sessionStorage.setItem('aya.v2.runLogExport', '1')
        logSession.requestExportRun()
      } catch {
        /* ignore */
      }
      store.selectPanel('shell')
      setStatus('已转到终端导出面板')
    } catch (err) {
      setStatus(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <aside className={Style.exportDrawer} data-testid="log-scene-export">
      <div className={Style.exportHeader}>
        <div>
          <h2>导出现场</h2>
          <p className={Style.exportDevice}>{label}</p>
          {lockedId && lockedId !== 'unconnected' && (
            <p className={Style.exportLock}>已锁定设备 {serialTail(lockedId)}</p>
          )}
        </div>
        <button
          type="button"
          className={Style.exportClose}
          onClick={() => logSession.closeExportDrawer()}
          aria-label="关闭"
        >
          ×
        </button>
      </div>

      <div className={Style.exportSection}>
        <div className={Style.exportLabel}>采集内容</div>
        <label className={Style.exportCheck}>
          <input
            type="checkbox"
            checked={includeKernel}
            onChange={(e) => setIncludeKernel(e.target.checked)}
          />
          内核日志
        </label>
        <label className={Style.exportCheck}>
          <input
            type="checkbox"
            checked={includeLogcat}
            onChange={(e) => setIncludeLogcat(e.target.checked)}
          />
          Logcat
        </label>
        <label className={Style.exportCheck}>
          <input
            type="checkbox"
            checked={includeProps}
            onChange={(e) => setIncludeProps(e.target.checked)}
          />
          设备属性
        </label>
        <label className={Style.exportCheck}>
          <input
            type="checkbox"
            checked={includeDir}
            onChange={(e) => setIncludeDir(e.target.checked)}
          />
          指定目录
        </label>
      </div>

      <div className={Style.exportSection}>
        <div className={Style.exportLabel}>日志范围</div>
        <select
          className={Style.exportSelect}
          value={range}
          onChange={(e) => setRange(e.target.value)}
        >
          <option value="5m">最近 5 分钟</option>
          <option value="15m">最近 15 分钟</option>
          <option value="1h">最近 1 小时</option>
          <option value="all">全部缓冲</option>
        </select>
      </div>

      <div className={Style.exportSection}>
        <div className={Style.exportLabel}>问题备注</div>
        <input
          className={Style.exportInput}
          value={note}
          placeholder="例如：待机唤醒异常"
          onChange={(e) => setNote(e.target.value)}
        />
      </div>

      <div className={Style.exportSection}>
        <div className={Style.exportLabel}>保存到</div>
        <input
          className={Style.exportInput}
          value={outputDir}
          placeholder="选择或输入目录"
          onChange={(e) => setOutputDir(e.target.value)}
        />
      </div>

      {!device && (
        <p className={Style.exportStatus}>无真实设备时仅预览导出面板，不会写入假设备数据。</p>
      )}
      {status && <p className={Style.exportStatus}>{status}</p>}
      <div className={Style.exportMetaBox}>
        <div data-testid="export-progress">
          进度：
          {progress.phase === 'idle'
            ? '空闲（连接设备并开始导出后显示真实进度）'
            : progress.message || '…'}
        </div>
        <div data-testid="export-error">失败原因：{progress.error || '—'}</div>
        <div className={Style.exportMetaActions}>
          <button
            type="button"
            className={Style.exportSecBtn}
            disabled={
              busy || !device || (progress.phase !== 'failed' && progress.phase !== 'cancelled')
            }
            onClick={() => void startExport()}
          >
            重试
          </button>
          <button
            type="button"
            className={Style.exportSecBtn}
            disabled={!(progress.outputDir || outputDir)}
            onClick={() => main.openPath(progress.outputDir || outputDir)}
          >
            打开目录
          </button>
        </div>
      </div>


      <button
        type="button"
        className={className(Style.exportStart, { [Style.exportStartBusy]: busy })}
        disabled={busy || !device || progress.phase === 'running'}
        onClick={() => void startExport()}
      >
        开始导出
      </button>
    </aside>
  )
})
