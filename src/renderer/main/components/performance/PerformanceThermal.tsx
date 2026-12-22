import { useEffect, useMemo, useState } from 'react'
import copyText from 'licia/copy'
import {
  Battery,
  Check,
  Copy,
  Cpu,
  Search,
  Smartphone,
  Star,
  Thermometer,
  Terminal,
} from 'lucide-react'
import { t } from 'common/util'
import type { IDevice } from 'common/types'
import type { IMetricsSnapshot } from 'common/metrics'
import { notify } from 'share/renderer/lib/util'
import store from '../../store'
import Style from './Performance.module.scss'
import OverviewChart, { Sparkline, type ChartSeries } from './OverviewChart'
import {
  clockSeconds,
  copy,
  finite,
  missingReason,
  temperatureScale,
  windowedSamples,
  type PerformanceEvent,
} from './performanceModel'
import {
  buildNodeRows,
  deviceModelKey,
  readFavoriteIds,
  readThermalSensors,
  sensorValue,
  thermalStatusLabel,
  visiblePeak,
  writeFavoriteIds,
  type ThermalSensorKey,
} from './thermalPageModel'

const COLORS: Record<ThermalSensorKey, string> = {
  cpu: '#2563EB',
  gpu: '#14B8A6',
  battery: '#F59E0B',
  skin: '#8B5CF6',
}

const SENSOR_META: Record<
  ThermalSensorKey,
  { label: string; icon: typeof Cpu }
> = {
  cpu: { label: 'cpuTempShort', icon: Cpu },
  gpu: { label: 'gpuTempShort', icon: Cpu },
  battery: { label: 'batteryTempShort', icon: Battery },
  skin: { label: 'skinTempShort', icon: Smartphone },
}

const COOLER_PREVIEW = 6

export interface PerformanceThermalProps {
  device: IDevice | null
  connected: boolean
  unauthorized: boolean
  failed: boolean
  displayPaused: boolean
  windowMs: number
  samples: IMetricsSnapshot[]
  events: PerformanceEvent[]
  marks: number[]
  pinnedTime: number | null
  onPinTime: (time: number | null) => void
}

function copyValue(text: string) {
  try {
    copyText(text)
    notify(t('copied'), { icon: 'success' })
  } catch {
    notify(t('commonErr'), { icon: 'error' })
  }
}

function openTerminal(command: string | null, reason: string | null) {
  if (!command) {
    notify(reason || copy('thermalNoCommand'), { icon: 'info' })
    return
  }
  try {
    sessionStorage.setItem('aya.v2.pendingShellFill', command)
  } catch {
    /* ignore */
  }
  store.selectPanel('shell')
  window.dispatchEvent(new Event('aya-pending-shell-fill'))
  notify(t('commandBackfilled'), { icon: 'info' })
}

export default function PerformanceThermal({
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
  onPinTime,
}: PerformanceThermalProps) {
  const [hoverTime, setHoverTime] = useState<number | null>(null)
  const [visible, setVisible] = useState<Record<ThermalSensorKey, boolean>>({
    cpu: true,
    gpu: true,
    battery: true,
    skin: true,
  })
  const [query, setQuery] = useState('')
  const [favoritesOnly, setFavoritesOnly] = useState(false)
  const [sortTemp, setSortTemp] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [coolersOpen, setCoolersOpen] = useState(false)
  const model = deviceModelKey(device)
  const [favorites, setFavorites] = useState<string[]>(() =>
    readFavoriteIds(model),
  )

  useEffect(() => {
    setFavorites(readFavoriteIds(model))
    setSelectedId(null)
  }, [model])

  const windowed = useMemo(
    () => windowedSamples(samples, windowMs),
    [samples, windowMs],
  )
  const latest = samples.length ? samples[samples.length - 1] : undefined
  const sensors = readThermalSensors(latest)
  const emptyFlags = {
    hasDevice: !!device,
    connected,
    unauthorized,
    failed,
    hasSamples: samples.length > 0,
  }
  const cursorTime = hoverTime ?? pinnedTime
  const rows = useMemo(
    () => buildNodeRows(latest, windowed.samples),
    [latest, windowed.samples],
  )

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    let list = rows.filter((row) => {
      if (favoritesOnly && !favorites.includes(row.id)) return false
      if (!needle) return true
      return (
        row.name.toLowerCase().includes(needle) ||
        (row.path || '').toLowerCase().includes(needle)
      )
    })
    if (sortTemp) {
      list = [...list].sort((a, b) => (b.current ?? -Infinity) - (a.current ?? -Infinity))
    }
    return list
  }, [rows, query, favoritesOnly, favorites, sortTemp])

  const selected = rows.find((row) => row.id === selectedId) || null

  const series: ChartSeries[] = useMemo(() => {
    const list: ChartSeries[] = (
      ['cpu', 'gpu', 'battery', 'skin'] as ThermalSensorKey[]
    )
      .filter((key) => visible[key])
      .map((key) => ({
        key,
        label: copy(SENSOR_META[key].label),
        color: COLORS[key],
        value: (sample) => sensorValue(sample, key),
      }))
    if (selected) {
      list.push({
        key: selected.id,
        label: selected.name,
        color: '#0F172A',
        value: (sample) => {
          const source = sample.thermal?.source || ''
          const zone = sample.thermal?.zones?.find(
            (item) =>
              (typeof item.index === 'number'
                ? `sysfs:${item.index}:${item.name}`
                : `${source || 'hal'}:${item.name}`) === selected.id,
          )
          return zone && finite(zone.temperatureC) ? zone.temperatureC : null
        },
      })
    }
    return list
  }, [visible, selected])

  const scaleValues = windowed.samples.flatMap((sample) =>
    series
      .map((item) => item.value(sample))
      .filter((value): value is number => finite(value)),
  )
  const scale = temperatureScale(scaleValues)
  const peak = visiblePeak(
    windowed.samples,
    series.map((item) => ({
      label: item.label,
      read: (sample) => {
        const value = item.value(sample)
        return finite(value) ? value : null
      },
    })),
  )

  const thermal = latest?.thermal
  const thermalReadable =
    !!thermal &&
    thermal.status === 'supported' &&
    (thermal.thermalStatus !== null || thermal.zones.length > 0)
  const thermalEvents = events.filter(
    (event) =>
      (event.kind === 'thermal' || event.kind === 'zone') &&
      windowed.samples.length > 0 &&
      event.time >= windowed.start &&
      event.time <= windowed.end,
  )
  const coolers = thermal?.coolingDevices ?? []
  const shownCoolers = coolersOpen ? coolers : coolers.slice(0, COOLER_PREVIEW)

  const chartEmpty = !windowed.samples.length
    ? missingReason(undefined, undefined, { ...emptyFlags, hasSamples: false })
    : series.length === 0
      ? copy('chartAllHidden')
      : scaleValues.length
        ? null
        : missingReason(thermal?.status, thermal?.reason, {
            ...emptyFlags,
            hasSamples: true,
          })

  function toggleFavorite(id: string) {
    setFavorites((previous) => {
      const next = previous.includes(id)
        ? previous.filter((item) => item !== id)
        : [...previous, id]
      writeFavoriteIds(model, next)
      return next
    })
  }

  const frozenLabel = displayPaused
    ? copy('frozenPaused')
    : device && !connected && windowed.samples.length
      ? `${copy('frozenOffline')} · ${clockSeconds(windowed.end)}`
      : null

  return (
    <>
      <div
        className={Style.thermalMetrics}
        role="group"
        aria-label={copy('thermal')}
      >
        {(['cpu', 'gpu', 'battery', 'skin'] as ThermalSensorKey[]).map((key) => {
          const sensor = sensors[key]
          const Icon = SENSOR_META[key].icon
          const numeric = finite(sensor.value) ? sensor.value : null
          const reason =
            numeric === null
              ? latest
                ? copy('thermalUnmapped')
                : missingReason(undefined, undefined, emptyFlags)
              : null
          const tooltip = [
            copy(SENSOR_META[key].label),
            numeric !== null ? `${numeric.toFixed(1)} °C` : reason,
            sensor.sensorName
              ? `${copy('thermalSensor')} ${sensor.sensorName}`
              : copy('thermalUnmapped'),
            sensor.path
              ? `${copy('thermalPath')} ${sensor.path}`
              : sensor.source
                ? `${copy('thermalSource')} ${sensor.source}`
                : null,
          ]
            .filter(Boolean)
            .join(' · ')
          return (
            <div
              key={key}
              className={Style.thermalMetric}
              data-testid={`thermal-metric-${key}`}
              title={tooltip}
            >
              <span className={Style.metricLabel}>
                <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
                {copy(SENSOR_META[key].label)}
              </span>
              <span className={Style.metricBody}>
                <span
                  className={Style.metricValue}
                  data-empty={numeric === null || undefined}
                >
                  <strong>{numeric === null ? '—' : numeric.toFixed(1)}</strong>
                  {numeric !== null && (
                    <span className={Style.metricUnit}>°C</span>
                  )}
                </span>
                {numeric === null ? (
                  <span className={Style.metricMissing}>{reason}</span>
                ) : (
                  <span className={Style.sparkWrap}>
                    <Sparkline
                      samples={windowed.samples}
                      read={(sample) => sensorValue(sample, key)}
                      color={COLORS[key]}
                      label={`${copy(SENSOR_META[key].label)} ${numeric.toFixed(1)}°C`}
                    />
                  </span>
                )}
              </span>
            </div>
          )
        })}
      </div>

      <div className={Style.thermalMainRow}>
        <section className={Style.chartCard} data-testid="thermal-chart-card">
          <div className={Style.chartTitleRow}>
            <h2>{copy('temperatureTrend')}</h2>
            {frozenLabel && (
              <span className={Style.frozenPill}>{frozenLabel}</span>
            )}
          </div>
          <div className={Style.legendRow} role="group">
            {(['cpu', 'gpu', 'battery', 'skin'] as ThermalSensorKey[]).map(
              (key) => (
                <button
                  type="button"
                  key={key}
                  className={Style.legendToggle}
                  data-testid={`thermal-legend-${key}`}
                  data-off={!visible[key] || undefined}
                  aria-pressed={visible[key]}
                  onClick={() =>
                    setVisible((previous) => ({
                      ...previous,
                      [key]: !previous[key],
                    }))
                  }
                >
                  <i
                    className={Style.thermalLegendCheck}
                    style={{
                      background: visible[key] ? COLORS[key] : 'transparent',
                      borderColor: COLORS[key],
                    }}
                    aria-hidden="true"
                  />
                  <span>{copy(SENSOR_META[key].label)}</span>
                </button>
              ),
            )}
            {selected && (
              <span className={Style.thermalNodeChip}>
                {selected.name}
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  aria-label={copy('thermalClearNode')}
                >
                  ×
                </button>
              </span>
            )}
          </div>
          <OverviewChart
            samples={samples}
            windowMs={windowMs}
            series={series}
            yMin={scale.min}
            yMax={scale.max}
            yTicks={scale.ticks}
            formatYTick={(value) => `${Number(value.toFixed(1))} °C`}
            formatValue={(value) => `${value.toFixed(1)} °C`}
            cursorTime={cursorTime}
            marks={marks.filter(
              (time) => time >= windowed.start && time <= windowed.end,
            )}
            onHover={setHoverTime}
            onPin={onPinTime}
            emptyText={chartEmpty}
            ariaLabel={copy('thermalChartAria')}
            testId="thermal-canvas"
            peak={peak}
          />
        </section>

        <section className={Style.thermalStatusCard} data-testid="thermal-status-card">
          <h2>{copy('thermalStatusTitle')}</h2>
          {!thermalReadable ? (
            <p className={Style.thermalStatusMissing} data-testid="thermal-status-missing">
              {latest
                ? missingReason(thermal?.status, thermal?.reason, {
                    ...emptyFlags,
                    hasSamples: true,
                  })
                : missingReason(undefined, undefined, emptyFlags)}
            </p>
          ) : (
            <>
              <div className={Style.thermalLevelRow}>
                <span>{copy('thermalLevel')}</span>
                <strong data-testid="thermal-level">
                  {thermal?.thermalStatus ?? '—'}
                </strong>
                <span
                  className={Style.thermalStatePill}
                  data-ok={
                    thermal?.thermalStatus === 0 && !thermal.throttling
                      ? 'true'
                      : undefined
                  }
                  data-testid="thermal-state-text"
                >
                  {thermal?.thermalStatus === 0 && !thermal.throttling
                    ? copy('thermalStatusNone')
                    : thermal?.throttling
                      ? copy('thermalThrottling')
                      : thermalStatusLabel(thermal?.thermalStatus ?? null)}
                </span>
              </div>
              <div className={Style.thermalCoolers}>
                <div className={Style.thermalBlockTitle}>{copy('coolingDevices')}</div>
                {coolers.length === 0 ? (
                  <p className={Style.thermalMuted}>{copy('thermalNoCoolers')}</p>
                ) : (
                  shownCoolers.map((cooler) => (
                    <div className={Style.thermalCoolerRow} key={cooler.name}>
                      <span title={cooler.name}>{cooler.name}</span>
                      <strong>{cooler.value}</strong>
                    </div>
                  ))
                )}
                {coolers.length > COOLER_PREVIEW && (
                  <button
                    type="button"
                    className={Style.thermalExpand}
                    onClick={() => setCoolersOpen((open) => !open)}
                  >
                    {coolersOpen
                      ? copy('thermalCollapse')
                      : copy('thermalExpand')}
                  </button>
                )}
              </div>
              <div className={Style.thermalEvents}>
                {thermalEvents.length === 0 ? (
                  <p
                    className={Style.thermalNoEvents}
                    data-testid="thermal-no-events"
                  >
                    <Check size={16} aria-hidden="true" />
                    {copy('thermalNoEvents')}
                  </p>
                ) : (
                  thermalEvents.slice(0, 6).map((event) => (
                    <div className={Style.thermalEventRow} key={event.id}>
                      <time>{clockSeconds(event.time)}</time>
                      <span>{event.label}</span>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </section>
      </div>

      <section className={Style.thermalTableCard} data-testid="thermal-nodes-card">
        <div className={Style.thermalTableHead}>
          <h2>
            {copy('thermalNodes')}
            {rows.length ? ` (${rows.length})` : ''}
          </h2>
          <div className={Style.thermalTableTools}>
            <label className={Style.thermalSearch}>
              <Search size={14} aria-hidden="true" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={copy('thermalSearch')}
                data-testid="thermal-search"
              />
            </label>
            <button
              type="button"
              className={Style.toolButton}
              aria-pressed={favoritesOnly}
              data-testid="thermal-fav-only"
              onClick={() => setFavoritesOnly((value) => !value)}
            >
              <Star size={14} aria-hidden="true" />
              {copy('thermalFavOnly')}
            </button>
            <button
              type="button"
              className={Style.toolButton}
              aria-pressed={sortTemp}
              data-testid="thermal-sort"
              onClick={() => setSortTemp((value) => !value)}
            >
              {copy('thermalSortTemp')}
            </button>
          </div>
        </div>
        {rows.length === 0 ? (
          <div className={Style.emptyBlock} data-testid="thermal-nodes-empty">
            <Thermometer size={20} aria-hidden="true" />
            <span>
              {latest
                ? missingReason(thermal?.status, thermal?.reason, {
                    ...emptyFlags,
                    hasSamples: true,
                  })
                : missingReason(undefined, undefined, emptyFlags)}
            </span>
          </div>
        ) : filtered.length === 0 ? (
          <div className={Style.emptyBlock}>{copy('thermalNoMatch')}</div>
        ) : (
          <div className={Style.thermalTableWrap}>
            <div className={Style.thermalTableHeader}>
              <span />
              <span>{copy('thermalColName')}</span>
              <span>{copy('thermalColNow')}</span>
              <span>{copy('thermalColMax')}</span>
              <span>{copy('thermalColAvg')}</span>
              <span>{copy('thermalColTrend')}</span>
              <span>{copy('thermalColOps')}</span>
            </div>
            {filtered.map((row) => {
              const fav = favorites.includes(row.id)
              const copyReason = row.path
                ? null
                : copy('thermalNoPath')
              const termReason = !device
                ? copy('disabledNoDevice')
                : !connected
                  ? unauthorized
                    ? copy('disabledUnauthorized')
                    : copy('disabledOffline')
                  : row.command
                    ? null
                    : copy('thermalNoCommand')
              return (
                <div
                  key={row.id}
                  className={Style.thermalTableRow}
                  data-selected={selectedId === row.id || undefined}
                  data-testid="thermal-node-row"
                  data-node-id={row.id}
                  data-node-path={row.path || ''}
                >
                  <button
                    type="button"
                    className={Style.thermalStar}
                    aria-pressed={fav}
                    aria-label={copy('thermalFavorite')}
                    onClick={() => toggleFavorite(row.id)}
                  >
                    <Star
                      size={15}
                      fill={fav ? '#F59E0B' : 'none'}
                      color={fav ? '#F59E0B' : '#94A3B8'}
                    />
                  </button>
                  <button
                    type="button"
                    className={Style.thermalNodeName}
                    onClick={() =>
                      setSelectedId((current) =>
                        current === row.id ? null : row.id,
                      )
                    }
                  >
                    {row.name}
                  </button>
                  <span>
                    {row.current === null
                      ? row.invalid
                        ? copy('invalid')
                        : '—'
                      : `${row.current.toFixed(1)} °C`}
                  </span>
                  <span>
                    {row.max === null ? '—' : `${row.max.toFixed(1)} °C`}
                  </span>
                  <span>
                    {row.average === null ? '—' : `${row.average.toFixed(1)} °C`}
                  </span>
                  <span className={Style.thermalSparkCell}>
                    <Sparkline
                      samples={windowed.samples}
                      read={(sample) => {
                        const source = sample.thermal?.source || ''
                        const zone = sample.thermal?.zones?.find(
                          (item) =>
                            (typeof item.index === 'number'
                              ? `sysfs:${item.index}:${item.name}`
                              : `${source || 'hal'}:${item.name}`) === row.id,
                        )
                        return zone && finite(zone.temperatureC)
                          ? zone.temperatureC
                          : null
                      }}
                      color="#2563EB"
                      label={row.name}
                    />
                  </span>
                  <span className={Style.thermalOps}>
                    <button
                      type="button"
                      className={Style.eventLink}
                      data-testid="thermal-copy-path"
                      disabled={!row.path}
                      title={copyReason || row.path || undefined}
                      onClick={() => row.path && copyValue(row.path)}
                    >
                      {copy('thermalCopyPath')}
                      <Copy size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className={Style.thermalTermBtn}
                      data-testid="thermal-open-term"
                      disabled={!!termReason}
                      title={termReason || row.command || undefined}
                      onClick={() => openTerminal(row.command, termReason)}
                    >
                      <Terminal size={14} aria-hidden="true" />
                    </button>
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </>
  )
}
