import className from 'licia/className'
import { observer } from 'mobx-react-lite'
import Style from './Webview.module.scss'
import { useEffect, useRef, useState } from 'react'
import { t } from 'common/util'
import toEl from 'licia/toEl'
import LunaDataGrid from 'luna-data-grid/react'
import map from 'licia/map'
import store from '../../store'
import DataGrid from 'luna-data-grid'
import { useWindowResize } from 'share/renderer/lib/hooks'
import { IWebview } from 'common/types'

export default observer(function Webview() {
  const [webviews, setWebviews] = useState<IWebview[]>([])
  const [selected, setSelected] = useState<IWebview | null>(null)
  const [topPackage, setTopPackage] = useState({
    name: '',
    label: '',
    pid: 0,
  })
  const dataGridRef = useRef<DataGrid>(null)
  const [filter, setFilter] = useState('')

  const { device } = store

  useEffect(() => {
    let destroyed = false

    async function getWebviews() {
      if (device) {
        if (store.panel === 'webview') {
          try {
            const topPackage = await main.getTopPackage(device.id)
            if (topPackage.name) {
              const packageInfos = await main.getPackageInfos(device.id, [
                topPackage.name,
              ])
              setTopPackage({
                ...topPackage,
                label: packageInfos[0].label,
              })
            }
            if (topPackage.pid) {
              const webviews = await main.getWebviews(device.id, topPackage.pid)
              setWebviews(
                map(webviews, (webview: any) => {
                  const title = webview.faviconUrl
                    ? toEl(
                        `<span><img src="${webview.faviconUrl}" />${webview.title}</span>`
                      )
                    : webview.title

                  return {
                    ...webview,
                    title,
                  }
                })
              )
            }
          } catch {
            // ignore
          }
        }
      }
      if (!destroyed) {
        setTimeout(getWebviews, 2000)
      }
    }

    getWebviews()

    return () => {
      destroyed = true
    }
  }, [])

  useWindowResize(() => dataGridRef.current?.fit())

  return (
    <div className={className("panel-with-toolbar", Style.v2Web)} data-testid="webview-page">
      <div className={Style.v2WebChrome}>
        <input
          className={Style.v2WebSearch}
          value={filter}
          placeholder={t('filter')}
          onChange={(e) => setFilter(e.target.value)}
          aria-label={t('filter')}
        />
        <span className={Style.v2WebMeta}>{topPackage ? topPackage.label : ''}</span>
        <label className={Style.v2WebCheck}>
          <input
            type="checkbox"
            checked={!!store.webview.useLocalInspector}
            onChange={(e) => store.webview.set('useLocalInspector', e.target.checked)}
          />
          <span>{t('useLocalInspector')}</span>
        </label>
        <div className={Style.v2WebActions}>
          <button
            type="button"
            className={Style.v2WebBtn}
            disabled={selected === null}
            title={t('inspect')}
            onClick={() => {
              let url = selected!.devtoolsFrontendUrl
              if (store.webview.useLocalInspector) {
                url = 'devtools://devtools/bundled/inspector.html'
                url += `?ws=${selected!.webSocketDebuggerUrl.replace('ws://', '')}`
              }
              main.openWindow(url, 'devtools')
            }}
          >
            {t('inspect')}
          </button>
          <button
            type="button"
            className={Style.v2WebBtn}
            disabled={selected === null}
            title={t('openWithBrowser')}
            onClick={() => main.openExternal(selected!.url)}
          >
            {t('openWithBrowser')}
          </button>
        </div>
      </div>
      {webviews.length === 0 ? (
        <div className={Style.v2WebEmpty}>
          <h3>暂无 WebView</h3>
          <p>当前设备没有可调试的 WebView。</p>
        </div>
      ) : (
      <LunaDataGrid
        onSelect={async (node) => setSelected(node.data as any)}
        onDeselect={() => setSelected(null)}
        className={Style.webviews}
        filter={filter}
        columns={columns}
        data={webviews}
        selectable={true}
        uniqueId="id"
        onCreate={(dataGrid) => {
          dataGridRef.current = dataGrid
          dataGrid.fit()
        }}
      />
      )}
    </div>
  )
})

const columns = [
  {
    id: 'title',
    title: t('title'),
    sortable: true,
    weight: 20,
  },
  {
    id: 'url',
    title: 'URL',
    sortable: true,
  },
  {
    id: 'type',
    title: t('type'),
    sortable: true,
    weight: 10,
  },
]
