import className from 'licia/className'
import { observer } from 'mobx-react-lite'
import { useCallback, useEffect, useRef, useState } from 'react'
import store from '../../store'
import LunaDataGrid from 'luna-data-grid/react'
import Style from './Process.module.scss'
import fileSize from 'licia/fileSize'
import has from 'licia/has'
import isEmpty from 'licia/isEmpty'
import { t } from 'common/util'
import LunaModal from 'luna-modal'
import singleton from 'licia/singleton'
import map from 'licia/map'
import defaultIcon from '../../../assets/default-icon.png'
import toEl from 'licia/toEl'
import contain from 'licia/contain'
import find from 'licia/find'
import DataGrid from 'luna-data-grid'
import { useWindowResize } from 'share/renderer/lib/hooks'

export default observer(function Process() {
  const [processes, setProcesses] = useState<any[]>([])
  const packagesRef = useRef<string[]>([])
  const packageInfosRef = useRef<any[]>([])
  const dataGridRef = useRef<DataGrid>(null)
  const [selected, setSelected] = useState<any>(null)
  const [filter, setFilter] = useState('')

  const { device } = store

  const getPackageInfos = useCallback(
    singleton(async function () {
      if (!device) {
        return
      }
      packagesRef.current = await main.getPackages(device.id)
      packageInfosRef.current = await main.getPackageInfos(
        device.id,
        packagesRef.current
      )
    }),
    []
  )

  const getProcesses = useCallback(
    singleton(async function () {
      if (device) {
        if (isEmpty(packageInfosRef.current)) {
          getPackageInfos()
        }
        const allProcesses = await main.getProcesses(device.id)
        let processes = map(allProcesses, (process: any) => {
          const info = find(packageInfosRef.current, (info) => {
            const match = process.name.match(/^[\w.]+/)
            if (!match) {
              return false
            }

            return match[0] === info.packageName
          })

          if (info) {
            const icon = info.icon || defaultIcon
            const name = toEl(
              `<span><img src="${icon}" />${process.name.replace(
                info.packageName,
                info.label
              )}</span>`
            )
            return {
              ...process,
              packageName: info.packageName,
              label: info.label,
              name,
            }
          } else {
            return process
          }
        })
        if (!isEmpty(packagesRef.current) && store.process.onlyPackage) {
          processes = processes.filter((process) => {
            if (process.packageName) {
              return true
            }

            const match = process.name.match(/^[\w.]+/)
            if (match) {
              return contain(packagesRef.current, match[0])
            }

            return false
          })
        }
        setProcesses(processes)
      }
    }),
    []
  )

  useEffect(() => {
    let destroyed = false

    async function refresh() {
      if (store.panel === 'process') {
        await getProcesses()
      }
      if (!destroyed) {
        setTimeout(refresh, 5000)
      }
    }
    refresh()

    return () => {
      destroyed = true
    }
  }, [])

  useWindowResize(() => dataGridRef.current?.fit())

  async function stop() {
    if (!selected || !has(selected, 'packageName')) {
      return
    }
    const result = await LunaModal.confirm(
      t('stopPackageConfirm', { name: selected.label })
    )
    if (result) {
      await main.stopPackage(device!.id, selected.packageName)
      await getProcesses()
    }
  }

  return (
    <div className={className('panel-with-toolbar', Style.v2Tools, Style.v2Process)} data-testid="process-page">
      <div className={Style.v2PageHead}>
        <h2>{t('process')}</h2>
        <span>{device ? device.name || device.id : '未连接设备'}</span>
      </div>
      <div className={Style.v2ProcessChrome}>
        <input
          className={Style.v2ProcessSearch}
          value={filter}
          placeholder={t('filter')}
          onChange={(e) => setFilter(e.target.value)}
          aria-label={t('filter')}
        />
        <label className={Style.v2ProcessCheck}>
          <input
            type="checkbox"
            checked={!!store.process.onlyPackage}
            onChange={(e) => {
              store.process.set('onlyPackage', e.target.checked)
              getProcesses()
            }}
          />
          <span>{t('onlyPackage')}</span>
        </label>
        <span className={Style.v2ProcessMeta}>
          {t('totalProcess', { total: processes.length })}
        </span>
        <div className={Style.v2ProcessActions}>
          <button
            type="button"
            className={Style.v2ProcessBtn}
            disabled={selected === null || !has(selected, 'packageName')}
            onClick={stop}
            title={t('stop')}
          >
            {t('stop')}
          </button>
          <button
            type="button"
            className={Style.v2ProcessBtn}
            disabled={!device}
            onClick={() => getProcesses()}
            title={t('refresh')}
          >
            {t('refresh')}
          </button>
        </div>
      </div>
      <LunaDataGrid
        onSelect={(node) => setSelected(node.data)}
        onDeselect={() => setSelected(null)}
        filter={filter}
        className={Style.processes}
        data={processes}
        columns={columns}
        selectable={true}
        uniqueId="pid"
        onCreate={(dataGrid) => {
          dataGridRef.current = dataGrid
          dataGrid.fit()
        }}
      />
    </div>
  )
})

const columns = [
  {
    id: 'name',
    title: t('processName'),
    sortable: true,
    weight: 30,
  },
  {
    id: '%cpu',
    title: '% CPU',
    sortable: true,
    weight: 10,
  },
  {
    id: 'time+',
    title: t('cpuTime'),
    sortable: true,
    weight: 10,
  },
  {
    id: 'res',
    title: t('memory'),
    sortable: true,
    comparator: (a: string, b: string) => fileSize(a) - fileSize(b),
    weight: 10,
  },
  {
    id: 'pid',
    title: 'PID',
    sortable: true,
    weight: 10,
  },
  {
    id: 'user',
    title: t('user'),
    sortable: true,
    weight: 10,
  },
]
