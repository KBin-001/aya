import { useEffect, useMemo, useRef, useState } from 'react'
import copyText from 'licia/copy'
import {
  Activity,
  ArrowLeft,
  Copy,
  Cpu,
  Gauge,
  Layers,
  Thermometer,
} from 'lucide-react'
import { t } from 'common/util'
import type { IDevice } from 'common/types'
import type { IMetricsSnapshot } from 'common/metrics'
import { notify } from 'share/renderer/lib/util'
import Style from './Performance.module.scss'
import OverviewChart, { Sparkline, type ChartSeries } from './OverviewChart'
import {
  clockMinutes,
  clockSeconds,
  copy,
  coreColumns,
  coreLoad,
  coreOnline,
  coreSpeed,
  cpuCoreSummary,
  cpuLoad,
  cpuTemperature,
  CpuProcessRow,
  finite,
  frequencyScale,
  missingReason,
  rankCpuProcesses,
  seriesPoints,
  summarizeSeries,
  windowedSamples,
} from './performanceModel'

const LOAD_TICKS = [0, 20, 40, 60, 80, 100]
const PROCESS_LIMIT = 5

export interface PerformanceCpuProps {
  device: IDevice | null
  connected: boolean
  unauthorized: boolean
  failed: boolean
  displayPaused: boolean
  windowMs: number
  intervalMs: number
  samples: IMetricsSnapshot[]
  marks: number[]
  pinnedTime: number | null
  focusedCore: number | null
  onPinTime: (time: number | null) => void
  onFocusCore: (index: number | null) => void
}

type CoreMode = 'load' | 'freq'

function copyValue(text: string) {
  try {
    copyText(text)
    notify(t('copied'), { icon: 'success' })
  } catch {
    notify(t('commonErr'), { icon: 'error' })
  }
}

function processErrorReason(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return /permission|denied|not permitted/i.test(message)
    ? copy('reasonPermission')
    : copy('processReadFailed')
}

export default function PerformanceCpu({
  device,
  connected,
  unauthorized,
  failed,
  displayPaused,
  windowMs,
  intervalMs,
  samples,
  marks,
  pinnedTime,
  focusedCore,
  onPinTime,
  onFocusCore,
}: PerformanceCpuProps) {
  const deviceId = device?.id
  const [hoverTime, setHoverTime] = useState<number | null>(null)
  const [coreMode, setCoreMode] = useState<CoreMode>('load')
  const [processes, setProcesses] = useState<CpuProcessRow[]>([])
  const [processError, setProcessError] = useState('')
  const [processReady, setProcessReady] = useState(false)
  const previousRows = useRef<CpuProcessRow[]>([])
  const pausedRef = useRef(displayPaused)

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
  const cursorTime = hoverTime ?? pinnedTime
  const summary = cpuCoreSummary(latest)
  const loadPoints = useMemo(
    () => seriesPoints(windowed.samples, cpuLoad),
    [windowed.samples],
  )
  const loadSummary = summarizeSeries(loadPoints)
  const peak = loadSummary.peak
  const frozenLabel = displayPaused
    ? copy('frozenPaused')
    : device && !connected && windowed.samples.length
      ? `${copy('frozenOffline')} · ${clockSeconds(windowed.end)}`
      : null

  useEffect(() => {
    pausedRef.current = displayPaused
  }, [displayPaused])

  useEffect(() => {
    previousRows.current = []
    setProcesses([])
    setProcessError('')
    setProcessReady(false)
  }, [deviceId])

  useEffect(() => {
    if (!deviceId || !connected) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined

    async function poll() {
      const started = Date.now()
      try {
        const raw = (await main.getProcesses(deviceId)) as Array<
          Record<string, unknown>
        >
        if (stopped || pausedRef.current) return
        const ranked = rankCpuProcesses(raw, previousRows.current, PROCESS_LIMIT)
        previousRows.current = ranked.filter((row) => !row.exited)
        setProcesses(ranked)
        setProcessError('')
        setProcessReady(true)
      } catch (error) {
        if (!stopped && !pausedRef.current) {
          setProcessError(processErrorReason(error))
          setProcessReady(true)
        }
      } finally {
        if (!stopped) {
          timer = setTimeout(
            poll,
            Math.max(0, intervalMs - (Date.now() - started)),
          )
        }
      }
    }

    poll()
    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
    }
  }, [deviceId, connected, intervalMs])

  const loadEmpty = !windowed.samples.length
    ? missingReason(undefined, undefined, emptyFlags)
    : loadSummary.count
      ? null
      : missingReason(latest?.cpu.status, latest?.cpu.reason, {
          ...emptyFlags,
          hasSamples: true,
        })

  const loadSeries: ChartSeries[] = useMemo(
    () => [
      {
        key: 'load',
        label: copy('cpuLoad'),
        color: '#2563EB',
        value: cpuLoad,
        fill: true,
      },
    ],
    [],
  )

  const freqValues: number[] = []
  for (const sample of windowed.samples) {
    const count = sample.cpu?.cpus.length ?? 0
    for (let index = 0; index < count; index++) {
      const speed = coreSpeed(sample, index)
      if (speed !== null) freqValues.push(speed)
    }
  }
  const freqScale = frequencyScale(freqValues)
  const coreCount = latest?.cpu.status === 'supported' ? latest.cpu.cpus.length : 0
  const columns = coreColumns(coreCount)

  const focused =
    focusedCore !== null && focusedCore >= 0 && focusedCore < coreCount
      ? focusedCore
      : null

  function metricValue(
    value: number | null,
    digits: number,
    unit: string,
    reason: string | null,
  ) {
    if (value === null) {
      return (
        <span className={Style.metricValue} data-empty="true">
          <strong>—</strong>
          <span className={Style.metricMissing}>{reason}</span>
        </span>
      )
    }
    return (
      <span className={Style.metricValue}>
        <strong>{value.toFixed(digits)}</strong>
        {unit && <span className={Style.metricUnit}>{unit}</span>}
      </span>
    )
  }

  const loadNow = latest ? cpuLoad(latest) : null
  const tempNow = latest ? cpuTemperature(latest) : null
  const freqHint = t('performancePage.avgFrequencyHint', {
    count: summary.frequencyCount,
  })

  const kpis = [
    {
      key: 'load',
      label: copy('cpuLoad'),
      icon: Gauge,
      color: '#2563EB',
      value: loadNow,
      digits: 0,
      unit: '%',
      reason:
        loadNow === null
          ? missingReason(latest?.cpu.status, latest?.cpu.reason, emptyFlags)
          : null,
      read: cpuLoad,
      title: copy('cpuLoad'),
    },
    {
      key: 'freq',
      label: copy('avgFrequency'),
      icon: Activity,
      color: '#14B8A6',
      value: summary.frequencyAvg,
      digits: 0,
      unit: 'MHz',
      reason:
        summary.frequencyAvg === null
          ? missingReason(latest?.cpu.status, latest?.cpu.reason, emptyFlags)
          : null,
      read: (sample: IMetricsSnapshot) => cpuCoreSummary(sample).frequencyAvg,
      title: freqHint,
    },
    {
      key: 'online',
      label: copy('onlineCores'),
      icon: Layers,
      color: '#2563EB',
      value: summary.total ? summary.online : null,
      digits: 0,
      unit: summary.total ? `/ ${summary.total}` : '',
      reason:
        summary.total === 0
          ? missingReason(latest?.cpu.status, latest?.cpu.reason, emptyFlags)
          : null,
      read: (sample: IMetricsSnapshot) => {
        const next = cpuCoreSummary(sample)
        return next.total ? next.online : null
      },
      title: copy('onlineCores'),
    },
    {
      key: 'temp',
      label: copy('cpuTempShort'),
      icon: Thermometer,
      color: '#F59E0B',
      value: tempNow,
      digits: 1,
      unit: '°C',
      reason:
        tempNow === null
          ? missingReason(latest?.cpu.status, latest?.cpu.reason, emptyFlags)
          : null,
      read: cpuTemperature,
      title: copy('cpuTempShort'),
    },
  ]

  const focusedSeries: ChartSeries[] = useMemo(() => {
    if (focused === null) return []
    if (coreMode === 'freq') {
      return [
        {
          key: 'freq',
          label: `CPU${focused}`,
          color: '#2563EB',
          value: (sample) => coreSpeed(sample, focused),
          fill: true,
        },
      ]
    }
    return [
      {
        key: 'load',
        label: `CPU${focused}`,
        color: '#2563EB',
        value: (sample) => coreLoad(sample, focused),
        fill: true,
      },
    ]
  }, [focused, coreMode])

  const focusedEmpty =
    focused === null
      ? null
      : latest && coreOnline(latest, focused) === false
        ? copy('coreOffline')
        : coreMode === 'freq'
          ? windowed.samples.some((sample) => coreSpeed(sample, focused) !== null)
            ? null
            : copy('noFreqData')
          : windowed.samples.some((sample) => coreLoad(sample, focused) !== null)
            ? null
            : missingReason(latest?.cpu.status, latest?.cpu.reason, emptyFlags)

  const processEmpty = !device
    ? copy('reasonNoDevice')
    : !connected
      ? unauthorized
        ? copy('reasonUnauthorized')
        : copy('reasonOffline')
      : processError
        ? processError
        : !processReady
          ? copy('processWaiting')
          : processes.length
            ? null
            : copy('processEmpty')

  const maxProcessCpu = Math.max(
    0,
    ...processes
      .filter((row) => !row.exited && finite(row.cpu))
      .map((row) => row.cpu as number),
  )

  return (
    <div className={Style.cpuPage} data-testid="perf-cpu-page">
      <div
        className={Style.cpuMetrics}
        role="group"
        aria-label={copy('cpu')}
      >
        {kpis.map((metric) => {
          const Icon = metric.icon
          return (
            <div
              key={metric.key}
              className={Style.cpuMetric}
              data-testid={`perf-cpu-metric-${metric.key}`}
              title={metric.title}
            >
              <span className={Style.metricLabel}>
                <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
                {metric.label}
              </span>
              <span className={Style.metricBody}>
                {metric.key === 'online' && metric.value !== null ? (
                  <span className={Style.metricValue}>
                    <strong>
                      {metric.value} / {summary.total}
                    </strong>
                  </span>
                ) : (
                  metricValue(
                    metric.value,
                    metric.digits,
                    metric.unit,
                    metric.reason,
                  )
                )}
                {metric.value !== null && (
                  <span className={Style.sparkWrap}>
                    <Sparkline
                      samples={windowed.samples}
                      read={metric.read}
                      color={metric.color}
                      label={metric.label}
                      yMin={metric.key === 'load' ? 0 : undefined}
                      yMax={metric.key === 'load' ? 100 : undefined}
                    />
                  </span>
                )}
              </span>
            </div>
          )
        })}
      </div>

      <div className={Style.cpuMainRow}>
        <section className={Style.chartCard} data-testid="perf-cpu-chart-card">
          <div className={Style.chartTitleRow}>
            <h2>
              {focused === null
                ? copy('cpuLoad')
                : t('performancePage.coreFocusTitle', { index: focused })}
            </h2>
            <div className={Style.chartTitleMeta}>
              {focused !== null && (
                <>
                  <div
                    className={Style.modeSwitch}
                    role="group"
                    aria-label={copy('coreLoadTitle')}
                  >
                    <button
                      type="button"
                      className={
                        coreMode === 'load' ? Style.modeActive : Style.modeButton
                      }
                      data-testid="perf-cpu-mode-load"
                      aria-pressed={coreMode === 'load'}
                      onClick={() => setCoreMode('load')}
                    >
                      {copy('coreModeLoad')}
                    </button>
                    <button
                      type="button"
                      className={
                        coreMode === 'freq' ? Style.modeActive : Style.modeButton
                      }
                      data-testid="perf-cpu-mode-freq"
                      aria-pressed={coreMode === 'freq'}
                      onClick={() => setCoreMode('freq')}
                    >
                      {copy('coreModeFreq')}
                    </button>
                  </div>
                  <button
                    type="button"
                    className={Style.coreBack}
                    data-testid="perf-cpu-core-back"
                    onClick={() => onFocusCore(null)}
                  >
                    <ArrowLeft size={14} aria-hidden="true" />
                    {copy('coreBack')}
                  </button>
                </>
              )}
              {frozenLabel && (
                <span className={Style.frozenPill}>{frozenLabel}</span>
              )}
            </div>
          </div>
          {focused === null ? (
            <>
              <div className={Style.chartStats}>
                <span className={Style.statItem}>
                  {copy('average')}{' '}
                  <strong>
                    {loadSummary.average === null
                      ? '—'
                      : `${Math.round(loadSummary.average)}%`}
                  </strong>
                </span>
                <span className={Style.statSep} />
                <button
                  type="button"
                  className={Style.peakButton}
                  data-testid="perf-cpu-peak-button"
                  disabled={!peak}
                  title={copy('peakHint')}
                  onClick={() => peak && onPinTime(peak.time)}
                >
                  {copy('peak')}{' '}
                  <strong>
                    {peak
                      ? `${Math.round(peak.value)}% · ${clockSeconds(peak.time)}`
                      : '—'}
                  </strong>
                </button>
              </div>
              <OverviewChart
                samples={samples}
                windowMs={windowMs}
                series={loadSeries}
                yMin={0}
                yMax={100}
                yTicks={LOAD_TICKS}
                formatYTick={(value) => `${value}%`}
                formatValue={(value) => `${Math.round(value)}%`}
                cursorTime={cursorTime}
                marks={marks}
                onHover={setHoverTime}
                onPin={onPinTime}
                emptyText={loadEmpty}
                hint={
                  connected && !failed && !windowed.samples.length
                    ? copy('chartEmptyHint')
                    : null
                }
                ariaLabel={copy('chartAriaCpu')}
                testId="perf-cpu-canvas-load"
                frozenNote={frozenLabel}
                peak={
                  peak
                    ? {
                        time: peak.time,
                        value: peak.value,
                        label: `${Math.round(peak.value)}%`,
                      }
                    : null
                }
              />
            </>
          ) : (
            <OverviewChart
              samples={samples}
              windowMs={windowMs}
              series={focusedSeries}
              yMin={coreMode === 'freq' ? freqScale.min : 0}
              yMax={coreMode === 'freq' ? freqScale.max : 100}
              yTicks={coreMode === 'freq' ? freqScale.ticks : LOAD_TICKS}
              formatYTick={(value) =>
                coreMode === 'freq' ? `${value}` : `${value}%`
              }
              formatValue={(value) =>
                coreMode === 'freq'
                  ? `${Math.round(value)} MHz`
                  : `${Math.round(value)}%`
              }
              cursorTime={cursorTime}
              marks={marks}
              onHover={setHoverTime}
              onPin={onPinTime}
              emptyText={focusedEmpty}
              ariaLabel={t('performancePage.coreFocusTitle', { index: focused })}
              testId="perf-cpu-canvas-core"
              frozenNote={frozenLabel}
            />
          )}
        </section>

        <section
          className={Style.chartCard}
          data-testid="perf-cpu-process-card"
        >
          <div className={Style.chartTitleRow}>
            <h2>{copy('processRanking')}</h2>
            <span
              className={Style.rangeHint}
              title={copy('processShareHint')}
              data-testid="perf-cpu-process-scope"
            >
              {copy('processRankingCurrent')}
            </span>
          </div>
          <p className={Style.processHint} title={copy('processShareHint')}>
            {copy('processShareHint')}
          </p>
          {processEmpty ? (
            <div className={Style.emptyBlock} data-testid="perf-cpu-process-empty">
              <Cpu size={20} aria-hidden="true" />
              <span>{processEmpty}</span>
            </div>
          ) : (
            <div className={Style.processTable}>
              <div className={Style.processHead} aria-hidden="true">
                <span>{copy('processName')}</span>
                <span>{copy('processPid')}</span>
                <span>{copy('processCpu')} ↓</span>
              </div>
              <div className={Style.processRows} data-testid="perf-cpu-process-list">
                {processes.map((row) => {
                  const width =
                    row.exited || !finite(row.cpu) || maxProcessCpu <= 0
                      ? 0
                      : Math.max(4, (row.cpu / maxProcessCpu) * 100)
                  return (
                    <div
                      key={`${row.pid}-${row.exited ? 'exited' : 'live'}`}
                      className={Style.processRow}
                      data-testid="perf-cpu-process-row"
                      data-pid={row.pid}
                      data-exited={row.exited || undefined}
                      data-cpu={row.cpu === null ? '' : String(row.cpu)}
                    >
                      <button
                        type="button"
                        className={Style.processName}
                        title={row.name}
                        onClick={() => copyValue(row.name)}
                      >
                        <span>{row.name}</span>
                        <Copy size={12} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className={Style.processPid}
                        title={copy('copyProcessPid')}
                        onClick={() => copyValue(row.pid)}
                      >
                        {row.pid}
                      </button>
                      <div className={Style.processLoad}>
                        {row.exited ? (
                          <span className={Style.processExited}>
                            {copy('processExited')}
                          </span>
                        ) : (
                          <>
                            <span className={Style.processTrack} aria-hidden="true">
                              <span
                                className={Style.processFill}
                                style={{ width: `${width}%` }}
                              />
                            </span>
                            <strong>
                              {row.cpu === null
                                ? '—'
                                : `${row.cpu.toFixed(1)}%`}
                            </strong>
                          </>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </section>
      </div>

      {focused === null && (
        <section className={Style.coreBoard} data-testid="perf-cpu-cores-card">
          <div className={Style.chartTitleRow}>
            <h2>{copy('coreLoadTitle')}</h2>
            <div
              className={Style.modeSwitch}
              role="group"
              aria-label={copy('coreLoadTitle')}
            >
              <button
                type="button"
                className={
                  coreMode === 'load' ? Style.modeActive : Style.modeButton
                }
                data-testid="perf-cpu-mode-load"
                aria-pressed={coreMode === 'load'}
                onClick={() => setCoreMode('load')}
              >
                {copy('coreModeLoad')}
              </button>
              <button
                type="button"
                className={
                  coreMode === 'freq' ? Style.modeActive : Style.modeButton
                }
                data-testid="perf-cpu-mode-freq"
                aria-pressed={coreMode === 'freq'}
                onClick={() => setCoreMode('freq')}
              >
                {copy('coreModeFreq')}
              </button>
            </div>
          </div>
          {coreCount === 0 ? (
            <div className={Style.emptyBlock} data-testid="perf-cpu-cores-empty">
              <Cpu size={20} aria-hidden="true" />
              <span>
                {missingReason(
                  latest?.cpu.status,
                  latest?.cpu.reason,
                  emptyFlags,
                )}
              </span>
            </div>
          ) : (
            <div
              className={Style.coreBoardGrid}
              data-testid="perf-cpu-core-list"
              data-core-count={coreCount}
              data-core-mode={coreMode}
              style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
            >
              {Array.from({ length: coreCount }, (_, index) => {
                const online = latest ? coreOnline(latest, index) : null
                const offline = online === false
                const load = latest ? coreLoad(latest, index) : null
                const speed = latest ? coreSpeed(latest, index) : null
                return (
                  <button
                    type="button"
                    key={index}
                    className={Style.coreTile}
                    data-testid="perf-cpu-core-tile"
                    data-core-index={index}
                    data-core-view="true"
                    data-offline={offline || undefined}
                    data-load={load === null ? '' : load.toFixed(1)}
                    data-freq={speed === null ? '' : String(speed)}
                    onClick={() => onFocusCore(index)}
                    title={
                      offline
                        ? `CPU${index} ${copy('coreOffline')}`
                        : `CPU${index} ${
                            speed === null ? '—' : `${Math.round(speed)} MHz`
                          } · ${load === null ? '—' : `${Math.round(load)}%`}`
                    }
                  >
                    <span className={Style.coreTileHead}>
                      <span>
                        <strong>CPU{index}</strong>
                        <em>
                          {offline
                            ? copy('coreOffline')
                            : coreMode === 'freq'
                              ? load === null
                                ? '—'
                                : `${Math.round(load)}%`
                              : speed === null
                                ? '—'
                                : `${Math.round(speed)} MHz`}
                        </em>
                      </span>
                      <b data-empty={offline || (coreMode === 'freq' ? speed === null : load === null) || undefined}>
                        {offline
                          ? copy('coreOffline')
                          : coreMode === 'freq'
                            ? speed === null
                              ? '—'
                              : `${Math.round(speed)}`
                            : load === null
                              ? '—'
                              : `${Math.round(load)}%`}
                        {coreMode === 'freq' && !offline && speed !== null && (
                          <small> MHz</small>
                        )}
                      </b>
                    </span>
                    {offline ? (
                      <span className={Style.coreOfflineNote}>
                        {copy('coreOffline')}
                      </span>
                    ) : (
                      <Sparkline
                        samples={windowed.samples}
                        read={(sample) =>
                          coreMode === 'freq'
                            ? coreSpeed(sample, index)
                            : coreLoad(sample, index)
                        }
                        color="#2563EB"
                        label={`CPU${index}`}
                        yMin={coreMode === 'freq' ? freqScale.min : 0}
                        yMax={coreMode === 'freq' ? freqScale.max : 100}
                        width={220}
                        height={56}
                      />
                    )}
                    {!offline && (
                      <span className={Style.coreAxis} aria-hidden="true">
                        <span>
                          {coreMode === 'freq' ? `${freqScale.max}` : '100%'}
                        </span>
                        <span>
                          {coreMode === 'freq' ? `${Math.round(freqScale.max / 2)}` : '50%'}
                        </span>
                        <span>{coreMode === 'freq' ? '0' : '0%'}</span>
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )}
          {coreCount > 0 && windowed.samples.length > 0 && (
            <div className={Style.coreTimeAxis} aria-hidden="true">
              <span>{clockMinutes(windowed.start)}</span>
              <span>{clockMinutes(windowed.end)}</span>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
