import { useMemo, useState } from 'react'
import copyText from 'licia/copy'
import { Activity, Copy, Cpu, Gauge } from 'lucide-react'
import { t } from 'common/util'
import type { IDevice } from 'common/types'
import type { IMetricsSnapshot } from 'common/metrics'
import { notify } from 'share/renderer/lib/util'
import Style from './Performance.module.scss'
import FrequencyChart, { StepSparkline } from './FrequencyChart'
import {
  clockSeconds,
  copy,
  finite,
  missingReason,
  rangeLabel,
  windowedSamples,
} from './performanceModel'
import {
  buildResidency,
  ddrFrequency,
  formatDwell,
  formatMhz,
  formatShare,
  frequencyTicks,
  gpuFrequency,
  gpuLoad,
  residencyNote,
  type FreqDomain,
  type ResidencySort,
} from './frequenciesPageModel'

export interface PerformanceFrequenciesProps {
  device: IDevice | null
  connected: boolean
  unauthorized: boolean
  failed: boolean
  displayPaused: boolean
  windowMs: number
  intervalMs: number
  samples: IMetricsSnapshot[]
  marks: number[]
}

function copyValue(text: string) {
  try {
    copyText(text)
    notify(t('copied'), { icon: 'success' })
  } catch {
    notify(t('commonErr'), { icon: 'error' })
  }
}

export default function PerformanceFrequencies({
  device,
  connected,
  unauthorized,
  failed,
  displayPaused,
  windowMs,
  intervalMs,
  samples,
  marks,
}: PerformanceFrequenciesProps) {
  const [hoverTime, setHoverTime] = useState<number | null>(null)
  const [sort, setSort] = useState<ResidencySort>('freq')
  const windowed = useMemo(
    () => windowedSamples(samples, windowMs),
    [samples, windowMs],
  )
  const latest = samples.length ? samples[samples.length - 1] : undefined
  const emptyFlags = {
    hasDevice: !!device,
    connected,
    unauthorized,
    failed,
    hasSamples: samples.length > 0,
  }
  const ddrMhz = ddrFrequency(latest)
  const gpuMhz = gpuFrequency(latest)
  const loadPct = gpuLoad(latest)
  const governor = latest?.gpu?.governor || null
  const ddrTicks = frequencyTicks(windowed.samples, 'ddr')
  const gpuTicks = frequencyTicks(windowed.samples, 'gpu')
  const ddrTable = useMemo(
    () => buildResidency(windowed.samples, 'ddr', intervalMs, sort),
    [windowed.samples, intervalMs, sort],
  )
  const gpuTable = useMemo(
    () => buildResidency(windowed.samples, 'gpu', intervalMs, sort),
    [windowed.samples, intervalMs, sort],
  )
  const frozenLabel = displayPaused
    ? copy('frozenPaused')
    : device && !connected && windowed.samples.length
      ? `${copy('frozenOffline')} · ${clockSeconds(windowed.end)}`
      : null

  function metricReason(
    value: number | string | null,
    status: IMetricsSnapshot['ddr']['status'] | undefined,
    reason: string | undefined,
  ) {
    if (value !== null && value !== undefined && value !== '') return null
    if (!latest) return missingReason(undefined, undefined, emptyFlags)
    return missingReason(status, reason, { ...emptyFlags, hasSamples: true })
  }

  const ddrReason = metricReason(ddrMhz, latest?.ddr.status, latest?.ddr.reason)
  const gpuReason = metricReason(gpuMhz, latest?.gpu.status, latest?.gpu.reason)
  const loadReason =
    loadPct === null
      ? latest
        ? latest.gpu.status === 'supported'
          ? copy('freqLoadMissing')
          : missingReason(latest.gpu.status, latest.gpu.reason, {
              ...emptyFlags,
              hasSamples: true,
            })
        : missingReason(undefined, undefined, emptyFlags)
      : null
  const governorReason = metricReason(
    governor,
    latest?.gpu.status,
    latest?.gpu.reason,
  )

  function chartEmpty(domain: FreqDomain) {
    const reading = domain === 'ddr' ? latest?.ddr : latest?.gpu
    if (!windowed.samples.length) {
      return missingReason(undefined, undefined, {
        ...emptyFlags,
        hasSamples: false,
      })
    }
    const hasFreq = windowed.samples.some((sample) =>
      finite(domain === 'ddr' ? ddrFrequency(sample) : gpuFrequency(sample)),
    )
    if (hasFreq) return null
    return missingReason(reading?.status, reading?.reason, {
      ...emptyFlags,
      hasSamples: true,
    })
  }

  const metrics = [
    {
      key: 'ddr',
      label: copy('freqDdr'),
      icon: Cpu,
      value: ddrMhz,
      text: ddrMhz === null ? null : String(Math.round(ddrMhz)),
      unit: 'MHz',
      reason: ddrReason,
      spark: (
        <StepSparkline
          samples={windowed.samples}
          read={ddrFrequency}
          color="#2563EB"
          label={copy('freqDdr')}
        />
      ),
    },
    {
      key: 'gpu',
      label: copy('freqGpu'),
      icon: Gauge,
      value: gpuMhz,
      text: gpuMhz === null ? null : String(Math.round(gpuMhz)),
      unit: 'MHz',
      reason: gpuReason,
      spark: (
        <StepSparkline
          samples={windowed.samples}
          read={gpuFrequency}
          color="#14B8A6"
          label={copy('freqGpu')}
        />
      ),
    },
    {
      key: 'load',
      label: copy('freqGpuLoad'),
      icon: Activity,
      value: loadPct,
      text: loadPct === null ? copy('freqNoData') : String(Math.round(loadPct)),
      unit: loadPct === null ? '' : '%',
      reason: loadReason,
      spark: null,
    },
    {
      key: 'governor',
      label: copy('freqGovernor'),
      icon: Gauge,
      value: governor,
      text: governor,
      unit: '',
      reason: governorReason,
      spark: null,
    },
  ] as const

  return (
    <div className={Style.freqPage} data-testid="freq-page">
      <div className={Style.freqMetrics} role="group" aria-label={copy('frequencies')}>
        {metrics.map((item) => {
          const Icon = item.icon
          return (
            <div
              key={item.key}
              className={Style.freqMetric}
              data-testid={`freq-metric-${item.key}`}
              title={item.reason || undefined}
            >
              <span className={Style.metricLabel}>
                <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
                {item.label}
              </span>
              <span className={Style.metricBody}>
                <span
                  className={Style.metricValue}
                  data-empty={item.reason ? true : undefined}
                >
                  <strong>{item.reason && item.key !== 'load' ? '—' : item.text}</strong>
                  {!item.reason && item.unit ? (
                    <span className={Style.metricUnit}>{item.unit}</span>
                  ) : null}
                </span>
                {item.key === 'governor' && governor ? (
                  <button
                    type="button"
                    className={Style.freqCopy}
                    data-testid="freq-copy-governor"
                    title={copy('freqCopyGovernor')}
                    onClick={() => copyValue(governor)}
                  >
                    <Copy size={14} aria-hidden="true" />
                  </button>
                ) : item.reason ? (
                  <span className={Style.metricMissing}>{item.reason}</span>
                ) : (
                  item.spark && <span className={Style.sparkWrap}>{item.spark}</span>
                )}
              </span>
            </div>
          )
        })}
      </div>

      <div className={Style.freqMainRow}>
        {(['ddr', 'gpu'] as FreqDomain[]).map((domain) => {
          const current = domain === 'ddr' ? ddrMhz : gpuMhz
          const color = domain === 'ddr' ? '#2563EB' : '#14B8A6'
          return (
            <section
              key={domain}
              className={Style.chartCard}
              data-testid={`freq-chart-${domain}`}
            >
              <div className={Style.chartTitleRow}>
                <h2>{copy(domain === 'ddr' ? 'freqDdrTrend' : 'freqGpuTrend')}</h2>
                <div className={Style.chartTitleMeta}>
                  {frozenLabel && (
                    <span className={Style.frozenPill}>{frozenLabel}</span>
                  )}
                  <span className={Style.freqCurrent} data-tone={domain}>
                    <i style={{ background: color }} />
                    {formatMhz(current)}
                  </span>
                </div>
              </div>
              <FrequencyChart
                samples={samples}
                windowMs={windowMs}
                read={domain === 'ddr' ? ddrFrequency : gpuFrequency}
                ticks={domain === 'ddr' ? ddrTicks : gpuTicks}
                color={color}
                fill={
                  domain === 'ddr'
                    ? 'rgba(37, 99, 235, 0.12)'
                    : 'rgba(20, 184, 166, 0.14)'
                }
                cursorTime={hoverTime}
                marks={marks.filter(
                  (time) => time >= windowed.start && time <= windowed.end,
                )}
                emptyText={chartEmpty(domain)}
                hint={chartEmpty(domain) ? copy('chartEmptyHint') : null}
                frozenNote={frozenLabel}
                ariaLabel={copy(
                  domain === 'ddr' ? 'freqDdrChartAria' : 'freqGpuChartAria',
                )}
                testId={`freq-canvas-${domain}`}
                onHover={setHoverTime}
              />
            </section>
          )
        })}
      </div>

      <div className={Style.freqTableRow}>
        {(['ddr', 'gpu'] as FreqDomain[]).map((domain) => {
          const table = domain === 'ddr' ? ddrTable : gpuTable
          const note = residencyNote(table)
          const empty = chartEmpty(domain)
          return (
            <section
              key={domain}
              className={Style.freqTableCard}
              data-testid={`freq-table-${domain}`}
            >
              <div className={Style.chartTitleRow}>
                <h2>
                  {copy(domain === 'ddr' ? 'freqDdrDwell' : 'freqGpuDwell')}
                </h2>
                <div className={Style.chartTitleMeta}>
                  <span className={Style.freqRangeLabel}>{rangeLabel(windowMs)}</span>
                  <button
                    type="button"
                    className={Style.freqSort}
                    data-testid={`freq-sort-${domain}`}
                    aria-pressed={sort === 'dwell'}
                    onClick={() =>
                      setSort((previous) => (previous === 'dwell' ? 'freq' : 'dwell'))
                    }
                  >
                    {copy(sort === 'dwell' ? 'freqSortFreq' : 'freqSortDwell')}
                  </button>
                </div>
              </div>
              {note && <p className={Style.freqNote}>{note}</p>}
              <div className={Style.freqTableHead}>
                <span>{copy('freqColPoint')}</span>
                <span>{copy('freqColDwell')}</span>
                <span>{copy('freqColShare')}</span>
              </div>
              <div className={Style.freqTableBody}>
                {table.rows.length === 0 ? (
                  <p className={Style.freqEmpty}>{empty || copy('reasonNoData')}</p>
                ) : (
                  table.rows.map((row) => (
                    <div
                      key={row.mhz}
                      className={Style.freqTableItem}
                      data-current={row.current || undefined}
                      data-testid={`freq-row-${domain}-${row.mhz}`}
                    >
                      <span>{row.mhz} MHz</span>
                      <span>{formatDwell(row.dwellMs)}</span>
                      <span className={Style.freqShareCell}>
                        <i
                          style={{
                            width: `${Math.max(4, Math.min(100, row.sharePct))}%`,
                            background: domain === 'ddr' ? '#2563EB' : '#14B8A6',
                          }}
                        />
                        <strong>{formatShare(row.sharePct)}</strong>
                      </span>
                    </div>
                  ))
                )}
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
