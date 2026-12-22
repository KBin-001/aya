import { useMemo, useState } from 'react'
import {
  Activity,
  BatteryCharging,
  Bookmark,
  ChevronRight,
  CircleDot,
  Cpu,
  Gauge,
  Inbox,
  Layers,
  MemoryStick,
  Monitor,
  Pin,
  Power,
  Sun,
  Thermometer,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react'
import { t } from 'common/util'
import type { IDevice } from 'common/types'
import type { IMetricsSnapshot, MetricStatus } from 'common/metrics'
import Style from './Performance.module.scss'
import OverviewChart, { Sparkline, type ChartSeries } from './OverviewChart'
import {
  batteryPower,
  clockSeconds,
  copy,
  coreLoad,
  cpuLoad,
  cpuTemperature,
  finite,
  formatNumber,
  gpuTemperature,
  memoryPercent,
  memoryTotalMB,
  memoryUsedMB,
  missingReason,
  PerformanceEvent,
  PerformanceView,
  rangeLabel,
  refreshRate,
  seriesPoints,
  summarizeSeries,
  temperatureScale,
  windowedSamples,
} from './performanceModel'

const COLORS = {
  blue: '#2563EB',
  cyan: '#14B8A6',
  orange: '#F59E0B',
  indigo: '#6366F1',
}

export interface PerformanceOverviewProps {
  device: IDevice | null
  connected: boolean
  unauthorized: boolean
  failed: boolean
  displayPaused: boolean
  recording: boolean
  windowMs: number
  samples: IMetricsSnapshot[]
  events: PerformanceEvent[]
  marks: number[]
  pinnedTime: number | null
  tempVisible: { cpu: boolean; gpu: boolean }
  onPinTime: (time: number | null) => void
  onToggleTemp: (key: 'cpu' | 'gpu') => void
  openView: (view: PerformanceView) => void
  openCore: (index: number) => void
  openEventLog: (event: PerformanceEvent) => void
}

type MetricKey =
  | 'load'
  | 'cpuTemp'
  | 'gpuTemp'
  | 'power'
  | 'memory'
  | 'refresh'

interface MetricDefinition {
  key: MetricKey
  label: string
  icon: LucideIcon
  color: string
  unit: string
  digits: number
  target: PerformanceView
  read: (sample: IMetricsSnapshot) => number | null | undefined
  status: (sample: IMetricsSnapshot) => { status: MetricStatus; reason?: string }
  extra?: (sample: IMetricsSnapshot) => string
}

const METRICS: MetricDefinition[] = [
  {
    key: 'load',
    label: copy('cpuLoadShort'),
    icon: Gauge,
    color: COLORS.blue,
    unit: '%',
    digits: 0,
    target: 'cpu',
    read: cpuLoad,
    status: (sample) => ({
      status: sample.cpu.status,
      reason: sample.cpu.reason,
    }),
  },
  {
    key: 'cpuTemp',
    label: copy('cpuTempShort'),
    icon: Thermometer,
    color: COLORS.blue,
    unit: '°C',
    digits: 1,
    target: 'thermal',
    read: cpuTemperature,
    status: (sample) => ({
      status: sample.cpu.status,
      reason: sample.cpu.reason,
    }),
  },
  {
    key: 'gpuTemp',
    label: copy('gpuTempShort'),
    icon: Cpu,
    color: COLORS.cyan,
    unit: '°C',
    digits: 1,
    target: 'thermal',
    read: gpuTemperature,
    status: (sample) => ({
      status: sample.thermal.status,
      reason: sample.thermal.reason,
    }),
  },
  {
    key: 'power',
    label: copy('batteryPowerShort'),
    icon: Power,
    color: COLORS.orange,
    unit: 'W',
    digits: 2,
    target: 'battery',
    read: batteryPower,
    status: (sample) => ({
      status: sample.battery.status,
      reason: sample.battery.reason,
    }),
  },
  {
    key: 'memory',
    label: copy('memoryShort'),
    icon: MemoryStick,
    color: COLORS.indigo,
    unit: '%',
    digits: 0,
    target: 'cpu',
    read: memoryPercent,
    status: (sample) => ({
      status: sample.memory.status,
      reason: sample.memory.reason,
    }),
    extra: (sample) =>
      t('performancePage.memDetail', {
        used: formatNumber(memoryUsedMB(sample), 0),
        total: formatNumber(memoryTotalMB(sample), 0),
      }) +
      ' · ' +
      copy('memDefinition'),
  },
  {
    key: 'refresh',
    label: copy('refreshRateShort'),
    icon: Monitor,
    color: COLORS.blue,
    unit: 'Hz',
    digits: 0,
    target: 'display',
    read: refreshRate,
    status: (sample) => ({
      status: sample.display.status,
      reason: sample.display.reason,
    }),
  },
]

const TARGET_LABEL: Record<PerformanceView, () => string> = {
  overview: () => copy('overview'),
  cpu: () => copy('cpu'),
  thermal: () => copy('thermal'),
  battery: () => copy('battery'),
  frequencies: () => copy('frequencies'),
  display: () => copy('display'),
}

/** Shared "why is it empty" message for the overview charts. */
function emptyChartText(
  kind: 'cpu' | 'temp',
  latest: IMetricsSnapshot | undefined,
  windowedLength: number,
  flags: {
    hasDevice: boolean
    connected: boolean
    unauthorized: boolean
    failed: boolean
  },
  hasVisibleData: boolean,
  bothTempHidden: boolean,
): string | null {
  if (kind === 'temp' && bothTempHidden) return copy('chartAllHidden')
  if (!windowedLength) {
    return missingReason(
      undefined,
      undefined,
      { ...flags, hasSamples: false },
    )
  }
  if (hasVisibleData) return null
  if (!latest) return copy('chartWaiting')
  if (kind === 'cpu') {
    return missingReason(latest.cpu.status, latest.cpu.reason, {
      ...flags,
      hasSamples: true,
    })
  }
  if (latest.thermal.status === 'error' || latest.thermal.status === 'unsupported') {
    return missingReason(latest.thermal.status, latest.thermal.reason, {
      ...flags,
      hasSamples: true,
    })
  }
  return copy('chartNoTemperature')
}

interface ChartsProps {
  samples: IMetricsSnapshot[]
  windowMs: number
  latest?: IMetricsSnapshot
  pinnedTime: number | null
  marks: number[]
  tempVisible: { cpu: boolean; gpu: boolean }
  onPinTime: (time: number | null) => void
  onToggleTemp: (key: 'cpu' | 'gpu') => void
  frozenLabel: string | null
  emptyFlags: {
    hasDevice: boolean
    connected: boolean
    unauthorized: boolean
    failed: boolean
  }
  showEmptyHint: boolean
}

function OverviewCharts({
  samples,
  windowMs,
  latest,
  pinnedTime,
  marks,
  tempVisible,
  onPinTime,
  onToggleTemp,
  frozenLabel,
  emptyFlags,
  showEmptyHint,
}: ChartsProps) {
  const [hoverTime, setHoverTime] = useState<number | null>(null)
  const cursorTime = hoverTime ?? pinnedTime
  const windowed = useMemo(
    () => windowedSamples(samples, windowMs),
    [samples, windowMs],
  )
  const loadPoints = useMemo(
    () => seriesPoints(windowed.samples, cpuLoad),
    [windowed.samples],
  )
  const cpuPoints = useMemo(
    () => seriesPoints(windowed.samples, cpuTemperature),
    [windowed.samples],
  )
  const gpuPoints = useMemo(
    () => seriesPoints(windowed.samples, gpuTemperature),
    [windowed.samples],
  )
  const loadSummary = summarizeSeries(loadPoints)
  const cpuSummary = summarizeSeries(cpuPoints)
  const gpuSummary = summarizeSeries(gpuPoints)
  const peak = loadSummary.peak
  const loadHasData = loadSummary.count > 0
  const cpuHasData = cpuSummary.count > 0
  const gpuHasData = gpuSummary.count > 0

  const bothHidden = !tempVisible.cpu && !tempVisible.gpu
  const tempValues: number[] = []
  if (tempVisible.cpu)
    tempValues.push(
      ...cpuPoints
        .map((point) => point.value)
        .filter((value): value is number => finite(value)),
    )
  if (tempVisible.gpu)
    tempValues.push(
      ...gpuPoints
        .map((point) => point.value)
        .filter((value): value is number => finite(value)),
    )
  const tempHasData =
    (tempVisible.cpu && cpuHasData) || (tempVisible.gpu && gpuHasData)
  const scale = temperatureScale(tempValues)

  const cpuEmpty = emptyChartText(
    'cpu',
    latest,
    windowed.samples.length,
    emptyFlags,
    loadHasData,
    false,
  )
  const tempEmpty = emptyChartText(
    'temp',
    latest,
    windowed.samples.length,
    emptyFlags,
    tempHasData,
    bothHidden,
  )

  const cpuSeries: ChartSeries[] = useMemo(
    () => [
      {
        key: 'load',
        label: copy('cpuLoadShort'),
        color: COLORS.blue,
        value: cpuLoad,
        fill: true,
      },
    ],
    [],
  )
  const tempSeries: ChartSeries[] = useMemo(() => {
    const list: ChartSeries[] = []
    if (tempVisible.cpu) {
      list.push({
        key: 'cpu',
        label: copy('seriesCpuTemp'),
        color: COLORS.blue,
        value: cpuTemperature,
      })
    }
    if (tempVisible.gpu) {
      list.push({
        key: 'gpu',
        label: copy('seriesGpuTemp'),
        color: COLORS.cyan,
        value: gpuTemperature,
      })
    }
    return list
  }, [tempVisible.cpu, tempVisible.gpu])

  const loadTicks = useMemo(
    () => Array.from({ length: 11 }, (_, index) => index * 10),
    [],
  )
  const formatPercentTick = (value: number) => `${value}%`
  const formatPercentValue = (value: number) => `${Math.round(value)}%`
  const formatTempTick = (value: number) =>
    `${Number(value.toFixed(1))} °C`
  const formatTempValue = (value: number) => `${value.toFixed(1)} °C`

  const peakPinned =
    peak !== null && pinnedTime !== null && pinnedTime === peak.time

  return (
    <div className={Style.chartsRow} data-testid="perf-charts-row">
      <section className={Style.chartCard} data-testid="perf-chart-load">
        <div className={Style.chartTitleRow}>
          <h2>{copy('cpuLoadShort')}</h2>
          <div className={Style.chartTitleMeta}>
            {frozenLabel && (
              <span className={Style.frozenPill}>{frozenLabel}</span>
            )}
          </div>
        </div>
        <div className={Style.chartStats}>
          <span className={Style.statItem}>
            {copy('average')}{' '}
            <strong data-testid="perf-load-avg">
              {loadSummary.average !== null
                ? `${Math.round(loadSummary.average)}%`
                : '—'}
            </strong>
          </span>
          <i className={Style.statSep} aria-hidden="true" />
          <span className={Style.statItem}>
            {copy('peak')}{' '}
            <button
              type="button"
              className={Style.peakButton}
              data-testid="perf-peak-button"
              disabled={!peak}
              aria-pressed={peakPinned}
              title={
                peak
                  ? `${copy('peakHint')} · ${clockSeconds(peak.time)}`
                  : undefined
              }
              onClick={() => peak && onPinTime(peak.time)}
            >
              <strong data-testid="perf-load-peak">
                {peak ? `${Math.round(peak.value)}%` : '—'}
              </strong>
            </button>
          </span>
        </div>
        <OverviewChart
          samples={samples}
          windowMs={windowMs}
          series={cpuSeries}
          yMin={0}
          yMax={100}
          yTicks={loadTicks}
          formatYTick={formatPercentTick}
          formatValue={formatPercentValue}
          cursorTime={cursorTime}
          marks={marks}
          onHover={setHoverTime}
          onPin={onPinTime}
          emptyText={cpuEmpty}
          hint={showEmptyHint ? copy('chartEmptyHint') : null}
          ariaLabel={copy('chartAriaCpu')}
          testId="perf-canvas-load"
        />
      </section>

      <section className={Style.chartCard} data-testid="perf-chart-temp">
        <div className={Style.chartTitleRow}>
          <h2>{copy('temperatureTrend')}</h2>
          <div className={Style.chartTitleMeta}>
            {frozenLabel && (
              <span className={Style.frozenPill}>{frozenLabel}</span>
            )}
            {pinnedTime !== null && (
              <button
                type="button"
                className={Style.pinChip}
                data-testid="perf-pin-chip"
                title={copy('cursorHint')}
                onClick={() => onPinTime(null)}
              >
                <Pin size={12} aria-hidden="true" />
                {t('performancePage.pinnedAt', {
                  time: clockSeconds(pinnedTime),
                })}
                <span>· {copy('escToClear')}</span>
              </button>
            )}
          </div>
        </div>
        <div className={Style.legendRow} role="group" aria-label={copy('temperatureTrend')}>
          <button
            type="button"
            className={Style.legendToggle}
            data-testid="perf-legend-cpu"
            data-off={!tempVisible.cpu || undefined}
            aria-pressed={tempVisible.cpu}
            title={copy('legendToggleHint')}
            onClick={() => onToggleTemp('cpu')}
          >
            <i style={{ background: COLORS.blue }} aria-hidden="true" />
            <span>{copy('seriesCpuTemp')}</span>
            <small>{copy('average')}</small>
            <strong>
              {cpuSummary.average !== null
                ? `${cpuSummary.average.toFixed(1)} °C`
                : '—'}
            </strong>
          </button>
          <button
            type="button"
            className={Style.legendToggle}
            data-testid="perf-legend-gpu"
            data-off={!tempVisible.gpu || undefined}
            aria-pressed={tempVisible.gpu}
            title={copy('legendToggleHint')}
            onClick={() => onToggleTemp('gpu')}
          >
            <i style={{ background: COLORS.cyan }} aria-hidden="true" />
            <span>{copy('seriesGpuTemp')}</span>
            <small>{copy('average')}</small>
            <strong>
              {gpuSummary.average !== null
                ? `${gpuSummary.average.toFixed(1)} °C`
                : '—'}
            </strong>
          </button>
        </div>
        <OverviewChart
          samples={samples}
          windowMs={windowMs}
          series={tempSeries}
          yMin={scale.min}
          yMax={scale.max}
          yTicks={scale.ticks}
          formatYTick={formatTempTick}
          formatValue={formatTempValue}
          cursorTime={cursorTime}
          marks={marks}
          onHover={setHoverTime}
          onPin={onPinTime}
          emptyText={tempEmpty}
          hint={showEmptyHint ? copy('chartEmptyHint') : null}
          ariaLabel={copy('chartAriaTemp')}
          testId="perf-canvas-temp"
        />
      </section>
    </div>
  )
}

const EVENT_ICON: Record<
  PerformanceEvent['kind'],
  { icon: LucideIcon; color: string }
> = {
  'cpu-peak': { icon: Activity, color: '#2563EB' },
  screen: { icon: Sun, color: '#F59E0B' },
  brightness: { icon: Sun, color: '#F59E0B' },
  start: { icon: Layers, color: '#0D9488' },
  thermal: { icon: Thermometer, color: '#EA580C' },
  battery: { icon: BatteryCharging, color: '#16A34A' },
  ddr: { icon: TriangleAlert, color: '#D97706' },
  gpu: { icon: TriangleAlert, color: '#D97706' },
  zone: { icon: TriangleAlert, color: '#D97706' },
  mark: { icon: Bookmark, color: '#7C3AED' },
  record: { icon: CircleDot, color: '#DC2626' },
}

export default function PerformanceOverview({
  device,
  connected,
  unauthorized,
  failed,
  displayPaused,
  windowMs,
  samples,
  events,
  marks,
  pinnedTime,
  tempVisible,
  onPinTime,
  onToggleTemp,
  openView,
  openCore,
  openEventLog,
}: PerformanceOverviewProps) {
  const windowed = useMemo(
    () => windowedSamples(samples, windowMs),
    [samples, windowMs],
  )
  const latest = samples.length ? samples[samples.length - 1] : undefined
  const hasDevice = !!device
  const emptyFlags = {
    hasDevice,
    connected,
    unauthorized,
    failed,
    hasSamples: samples.length > 0,
  }
  const frozenLabel = displayPaused
    ? copy('frozenPaused')
    : device && !connected && windowed.samples.length
      ? `${copy('frozenOffline')} · ${clockSeconds(windowed.end)}`
      : null
  const showEmptyHint = connected && !failed && windowed.samples.length === 0

  const rangeEvents = useMemo(
    () =>
      events
        .filter(
          (event) =>
            windowed.samples.length > 0 &&
            event.time >= windowed.start &&
            event.time <= windowed.end,
        )
        .sort((a, b) => b.time - a.time),
    [events, windowed.start, windowed.end, windowed.samples.length],
  )

  const rangeMarks = useMemo(
    () => marks.filter((time) => time >= windowed.start && time <= windowed.end),
    [marks, windowed.start, windowed.end],
  )

  const cores = latest?.cpu.status === 'supported' ? latest.cpu.cpus : []
  const coreCount = cores.length
  const coreRows = Math.ceil(coreCount / 2)

  return (
    <>
      <div className={Style.metricsBar} role="group" aria-label={copy('overview')}>
        {METRICS.map((metric) => {
          const { key, label, icon: Icon, color, unit, digits, target, read, status, extra } =
            metric
          const value = latest ? read(latest) : null
          const numeric = finite(value) ? value : null
          let text = '—'
          if (numeric !== null) {
            if (key === 'refresh') {
              text = Number.isInteger(numeric)
                ? String(numeric)
                : String(Number(numeric.toFixed(1)))
            } else {
              text = numeric.toFixed(digits)
            }
          }
          const statusInfo = latest ? status(latest) : null
          const reason =
            numeric === null
              ? missingReason(
                  statusInfo?.status,
                  statusInfo?.reason,
                  emptyFlags,
                )
              : null
          const extraText =
            latest && numeric !== null && extra ? extra(latest) : ''
          const valueWithUnit =
            numeric !== null ? `${text} ${unit}`.trim() : reason
          const tooltip = `${label}：${valueWithUnit}${
            extraText ? ' · ' + extraText : ''
          }。${copy('details')} → ${TARGET_LABEL[target]()}`
          return (
            <button
              type="button"
              key={key}
              className={Style.metricButton}
              data-testid={`perf-metric-${key}`}
              title={tooltip}
              onClick={() => openView(target)}
            >
              <span className={Style.metricLabel}>
                <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
                {label}
              </span>
              <span className={Style.metricBody}>
                <span
                  className={Style.metricValue}
                  data-empty={numeric === null || undefined}
                >
                  <strong>{numeric === null ? '—' : text}</strong>
                  {numeric !== null && unit && (
                    <span className={Style.metricUnit}>{unit}</span>
                  )}
                </span>
                {numeric === null ? (
                  <span className={Style.metricMissing} data-testid={`perf-missing-${key}`}>
                    {reason}
                  </span>
                ) : (
                  <span className={Style.sparkWrap}>
                    <Sparkline
                      samples={windowed.samples}
                      read={read}
                      color={color}
                      label={`${label} ${text}${unit}`}
                    />
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>

      <OverviewCharts
        samples={samples}
        windowMs={windowMs}
        latest={latest}
        pinnedTime={pinnedTime}
        marks={rangeMarks}
        tempVisible={tempVisible}
        onPinTime={onPinTime}
        onToggleTemp={onToggleTemp}
        frozenLabel={frozenLabel}
        emptyFlags={emptyFlags}
        showEmptyHint={showEmptyHint}
      />

      <div className={Style.bottomRow}>
        <section className={Style.bottomCard} data-testid="perf-events-card">
          <div className={Style.cardTitleRow}>
            <h2>{copy('recentEvents')}</h2>
            <span className={Style.rangeHint}>{rangeLabel(windowMs)}</span>
          </div>
          {rangeEvents.length === 0 ? (
            <div className={Style.emptyBlock} data-testid="perf-events-empty">
              <Inbox size={20} aria-hidden="true" />
              <span>{copy('noEventsInRange')}</span>
            </div>
          ) : (
            <div className={Style.eventTable}>
              <div className={Style.eventHead} aria-hidden="true">
                <span>{copy('eventTimeCol')}</span>
                <span>{copy('eventCol')}</span>
                <span>{copy('detailCol')}</span>
                <span />
              </div>
              <div className={Style.eventRows} data-testid="perf-event-list">
                {rangeEvents.map((event) => {
                  const { icon: Icon, color } = EVENT_ICON[event.kind]
                  return (
                    <div
                      className={Style.eventRow}
                      key={event.id}
                      data-event-kind={event.kind}
                      data-event-time={event.time}
                    >
                      <time className={Style.eventTime}>
                        {clockSeconds(event.time)}
                      </time>
                      <span className={Style.eventName} title={event.label}>
                        <Icon
                          size={16}
                          strokeWidth={1.9}
                          style={{ color }}
                          aria-hidden="true"
                        />
                        <span>{event.label}</span>
                      </span>
                      <span className={Style.eventDetailText} title={event.detail}>
                        {event.detail}
                      </span>
                      <button
                        type="button"
                        className={Style.eventLink}
                        data-testid="perf-event-log"
                        title={copy('viewEventLogHint')}
                        aria-label={`${t('viewLogs')}：${event.label} ${clockSeconds(event.time)}`}
                        onClick={() => openEventLog(event)}
                      >
                        {t('viewLogs')}
                        <ChevronRight size={14} aria-hidden="true" />
                      </button>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </section>

        <section className={Style.bottomCard} data-testid="perf-cores-card">
          <div className={Style.cardTitleRow}>
            <h2>{copy('coreLoadTitle')}</h2>
            {coreCount > 0 && (
              <span className={Style.rangeHint}>
                {t('performancePage.coreCount', { count: coreCount })}
              </span>
            )}
          </div>
          {coreCount === 0 ? (
            <div className={Style.emptyBlock} data-testid="perf-cores-empty">
              <Cpu size={20} aria-hidden="true" />
              <span>
                {latest
                  ? missingReason(latest.cpu.status, latest.cpu.reason, emptyFlags)
                  : latest === undefined && hasDevice && !connected
                    ? missingReason(undefined, undefined, emptyFlags)
                    : copy('noCoreData')}
              </span>
            </div>
          ) : (
            <div
              className={Style.coreGrid}
              data-testid="perf-core-list"
              data-core-count={coreCount}
              style={{
                gridTemplateRows: `repeat(${coreRows}, minmax(30px, 38px))`,
                gridAutoFlow: 'column',
              }}
            >
              {cores.map((_, index) => {
                const load = latest ? coreLoad(latest, index) : null
                const pctText = load !== null ? `${Math.round(load)}%` : '—'
                return (
                  <button
                    type="button"
                    key={index}
                    className={Style.coreButton}
                    data-testid="perf-core-row"
                    data-core-index={index}
                    data-load={load === null ? '' : load.toFixed(1)}
                    title={`${t('performancePage.coreOpenHint', { index })} · CPU${index} ${pctText}`}
                    aria-label={`CPU${index} ${pctText}`}
                    onClick={() => openCore(index)}
                  >
                    <span className={Style.coreName}>CPU{index}</span>
                    <span className={Style.coreTrack} aria-hidden="true">
                      <span
                        className={Style.coreFill}
                        style={{ width: `${load === null ? 0 : Math.min(100, Math.max(0, load))}%` }}
                      />
                    </span>
                    <span
                      className={Style.corePct}
                      data-empty={load === null || undefined}
                    >
                      {pctText}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </section>
      </div>
    </>
  )
}
