import { useEffect, useMemo, useState } from 'react'
import download from 'licia/download'
import {
  Activity,
  Battery,
  Gauge,
  Save,
  Thermometer,
  Upload,
  Zap,
} from 'lucide-react'
import type { IDevice } from 'common/types'
import type { IMetricsSnapshot } from 'common/metrics'
import { t } from 'common/util'
import { notify } from 'share/renderer/lib/util'
import Style from './Performance.module.scss'
import BatteryChart from './BatteryChart'
import {
  batteryStateLabel,
  clockSeconds,
  copy,
  finite,
  missingReason,
  rangeLabel,
  windowedSamples,
} from './performanceModel'
import {
  batteryPowerAbsW,
  buildBatteryExport,
  compareRanges,
  currentMagnitudeA,
  currentScale,
  currentTooltip,
  defaultRangeName,
  formatChangePct,
  formatCurrent,
  formatDeltaCurrent,
  formatDeltaPower,
  formatDuration,
  formatPower,
  levelTooltip,
  powerTooltip,
  rangeStats,
  readRangeState,
  screenMarks,
  stateTooltip,
  tempTooltip,
  toDisplayCurrent,
  voltageTooltip,
  writeRangeState,
  type BatteryRangeState,
  type CurrentUnit,
  type RangeSlot,
  type TimeRange,
} from './batteryPageModel'

export interface PerformanceBatteryProps {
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

function metricReason(
  value: number | string | null,
  latest: IMetricsSnapshot | undefined,
  flags: {
    hasDevice: boolean
    connected: boolean
    unauthorized: boolean
    failed: boolean
    hasSamples: boolean
  },
) {
  if (value !== null && value !== undefined && value !== '') return null
  if (!latest) return missingReason(undefined, undefined, flags)
  return missingReason(latest.battery.status, latest.battery.reason, {
    ...flags,
    hasSamples: true,
  })
}

export default function PerformanceBattery({
  device,
  connected,
  unauthorized,
  failed,
  displayPaused,
  windowMs,
  intervalMs,
  samples,
  marks,
}: PerformanceBatteryProps) {
  const deviceId = device?.id
  const [state, setState] = useState<BatteryRangeState>(() =>
    readRangeState(deviceId),
  )
  const [renaming, setRenaming] = useState<RangeSlot | null>(null)
  const [renameValue, setRenameValue] = useState('')

  useEffect(() => {
    setState(readRangeState(deviceId))
  }, [deviceId])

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
  const unit = state.unit
  const statsA = useMemo(
    () => rangeStats(samples, state.a, intervalMs),
    [samples, state.a, intervalMs],
  )
  const statsB = useMemo(
    () => rangeStats(samples, state.b, intervalMs),
    [samples, state.b, intervalMs],
  )
  const compare = useMemo(
    () => compareRanges(statsA, statsB),
    [statsA, statsB],
  )
  const activeRange = state.active === 'a' ? state.a : state.b
  const activeStats = state.active === 'a' ? statsA : statsB
  const currentValues = windowed.samples
    .map((sample) => currentMagnitudeA(sample))
    .filter((value): value is number => finite(value))
  const scale = currentScale(currentValues, unit)
  const screens = useMemo(
    () => screenMarks(windowed.samples),
    [windowed.samples],
  )
  const screenReadable = windowed.samples.some(
    (sample) => sample.display?.screenOn !== null && sample.display?.screenOn !== undefined,
  )

  const currentA = currentMagnitudeA(latest)
  const voltageV = finite(latest?.battery.voltageV) ? latest!.battery.voltageV : null
  const powerW = batteryPowerAbsW(latest)
  const levelPct = finite(latest?.battery.levelPct) ? latest!.battery.levelPct : null
  const tempC = finite(latest?.battery.temperatureC)
    ? latest!.battery.temperatureC
    : null
  const chargeState = latest?.battery.state ?? null

  const frozenLabel = displayPaused
    ? copy('frozenPaused')
    : device && !connected && windowed.samples.length
      ? `${copy('frozenOffline')} · ${clockSeconds(windowed.end)}`
      : null

  const chartEmpty = !windowed.samples.length
    ? missingReason(undefined, undefined, { ...emptyFlags, hasSamples: false })
    : currentValues.length
      ? null
      : missingReason(latest?.battery.status, latest?.battery.reason, {
          ...emptyFlags,
          hasSamples: true,
        })

  function commit(
    next: BatteryRangeState | ((previous: BatteryRangeState) => BatteryRangeState),
  ) {
    setState(next)
  }

  function setUnit(next: CurrentUnit) {
    commit((previous) => ({ ...previous, unit: next }))
  }

  function changeRange(slot: RangeSlot, range: TimeRange) {
    commit((previous) => ({ ...previous, [slot]: range, active: slot }))
  }

  function rename(slot: RangeSlot) {
    const current = slot === 'a' ? state.a : state.b
    if (!current) return
    setRenaming(slot)
    setRenameValue(current.name)
  }

  function applyRename() {
    if (!renaming) return
    const trimmed = renameValue.trim()
    if (!trimmed) {
      notify(copy('batteryRenameEmpty'), { icon: 'info' })
      return
    }
    const slot = renaming
    commit((previous) => {
      const range = slot === 'a' ? previous.a : previous.b
      if (!range) return previous
      return { ...previous, [slot]: { ...range, name: trimmed } }
    })
    setRenaming(null)
  }

  const saveReason = !deviceId
    ? copy('disabledNoDevice')
    : !activeRange
      ? copy('batteryNeedRange')
      : !activeStats || activeStats.sampleCount === 0
        ? copy('batteryRangeEmpty')
        : null

  function saveRange() {
    if (saveReason || !deviceId) {
      notify(saveReason || copy('disabledNoDevice'), { icon: 'info' })
      return
    }
    writeRangeState(deviceId, state)
    notify(
      t('performancePage.batteryRangeSaved', {
        name: activeRange?.name || defaultRangeName(state.active),
      }),
      { icon: 'success' },
    )
  }

  const exportReason =
    !statsA || !statsB
      ? copy('batteryNeedBoth')
      : statsA.sampleCount === 0 || statsB.sampleCount === 0
        ? copy('batteryRangeEmpty')
        : null

  function exportCompare() {
    if (exportReason) {
      notify(exportReason, { icon: 'info' })
      return
    }
    const payload = buildBatteryExport({
      deviceName: device?.name,
      deviceId,
      windowMs,
      intervalMs,
      unit,
      rangeLabel: rangeLabel(windowMs),
      samples: windowed.samples,
      a: state.a,
      b: state.b,
      statsA,
      statsB,
      compare,
    })
    const now = new Date()
    download(
      new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      }),
      `aya-battery-ab-${now.toISOString().replace(/[:.]/g, '-')}.json`,
      'application/json',
    )
    notify(copy('batteryExported'), { icon: 'success' })
  }

  const metrics = [
    {
      key: 'current',
      label: copy('batteryCurrent'),
      icon: Zap,
      value: currentA,
      text: currentA === null ? null : String(Math.round(toDisplayCurrent(currentA, 'mA'))),
      unit: 'mA',
      title: currentTooltip(latest),
    },
    {
      key: 'voltage',
      label: copy('voltage'),
      icon: Gauge,
      value: voltageV,
      text: voltageV === null ? null : voltageV.toFixed(2),
      unit: 'V',
      title: voltageTooltip(latest),
    },
    {
      key: 'power',
      label: copy('batteryPowerSide'),
      icon: Activity,
      value: powerW,
      text: powerW === null ? null : powerW.toFixed(3),
      unit: 'W',
      title: powerTooltip(latest),
    },
    {
      key: 'level',
      label: copy('batteryLevelShort'),
      icon: Battery,
      value: levelPct,
      text: levelPct === null ? null : String(Math.round(levelPct)),
      unit: '%',
      title: levelTooltip(latest),
    },
    {
      key: 'temp',
      label: copy('batteryTempShort'),
      icon: Thermometer,
      value: tempC,
      text: tempC === null ? null : tempC.toFixed(1),
      unit: '°C',
      title: tempTooltip(latest),
    },
    {
      key: 'state',
      label: copy('batteryStateShort'),
      icon: Activity,
      value: chargeState,
      text: chargeState ? batteryStateLabel(chargeState) : null,
      unit: '',
      title: stateTooltip(latest),
    },
  ] as const

  return (
    <div className={Style.batteryPage} data-testid="battery-page">
      <div
        className={Style.batteryMetrics}
        role="group"
        aria-label={copy('battery')}
      >
        {metrics.map((item) => {
          const Icon = item.icon
          const missing = metricReason(item.value, latest, emptyFlags)
          return (
            <div
              key={item.key}
              className={Style.batteryMetric}
              data-testid={`battery-metric-${item.key}`}
              title={item.title}
            >
              <span className={Style.metricLabel}>
                <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
                {item.label}
              </span>
              <span className={Style.metricBody}>
                <span
                  className={Style.metricValue}
                  data-empty={missing ? true : undefined}
                >
                  <strong>
                    {missing
                      ? '—'
                      : item.key === 'state'
                        ? item.text
                        : item.text}
                  </strong>
                  {!missing && item.unit ? (
                    <span className={Style.metricUnit}>{item.unit}</span>
                  ) : null}
                </span>
                {missing ? (
                  <span className={Style.metricMissing}>{missing}</span>
                ) : item.key === 'current' && latest?.battery.state ? (
                  <span className={Style.metricMissing}>
                    {batteryStateLabel(latest.battery.state)}
                  </span>
                ) : null}
              </span>
            </div>
          )
        })}
      </div>

      <div className={Style.batteryMainRow}>
        <section className={Style.chartCard} data-testid="battery-chart-card">
          <div className={Style.chartTitleRow}>
            <h2>{copy('batteryCurrentTrend')}</h2>
            <div className={Style.chartTitleMeta}>
              {frozenLabel && (
                <span className={Style.frozenPill}>{frozenLabel}</span>
              )}
              <div className={Style.modeSwitch} role="group" aria-label={copy('batteryUnit')}>
                {(['mA', 'A'] as CurrentUnit[]).map((item) => (
                  <button
                    type="button"
                    key={item}
                    className={unit === item ? Style.modeActive : Style.modeButton}
                    data-testid={`battery-unit-${item}`}
                    aria-pressed={unit === item}
                    onClick={() => setUnit(item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <p className={Style.batteryHint}>
            {copy('batterySelectHint')}
            {!screenReadable && windowed.samples.length
              ? ` · ${copy('batteryScreenUnavailable')}`
              : ''}
          </p>
          <BatteryChart
            samples={samples}
            windowMs={windowMs}
            unit={unit}
            yMin={scale.min}
            yMax={scale.max}
            yTicks={scale.ticks}
            rangeA={state.a}
            rangeB={state.b}
            active={state.active}
            screenMarks={screens}
            marks={marks.filter(
              (time) => time >= windowed.start && time <= windowed.end,
            )}
            emptyText={chartEmpty}
            hint={chartEmpty ? copy('chartEmptyHint') : null}
            frozenNote={frozenLabel}
            ariaLabel={copy('batteryChartAria')}
            onActivate={(slot) =>
              commit((previous) => ({ ...previous, active: slot }))
            }
            onChangeRange={changeRange}
            onRename={rename}
          />
        </section>

        <section
          className={Style.batteryStatsCard}
          data-testid="battery-stats-card"
        >
          <div className={Style.chartTitleRow}>
            <h2>{copy('batteryRangeStats')}</h2>
            {renaming ? (
              <form
                className={Style.batteryRenameForm}
                onSubmit={(event) => {
                  event.preventDefault()
                  applyRename()
                }}
              >
                <input
                  data-testid="battery-rename-input"
                  value={renameValue}
                  aria-label={copy('batteryRename')}
                  onChange={(event) => setRenameValue(event.target.value)}
                  autoFocus
                />
                <button type="submit" data-testid="battery-rename-apply">
                  {copy('batteryRename')}
                </button>
              </form>
            ) : activeRange ? (
              <button
                type="button"
                className={Style.batteryActivePill}
                data-slot={state.active}
                data-testid="battery-active-range"
                title={copy('batteryRename')}
                onClick={() => rename(state.active)}
              >
                {state.active.toUpperCase()} {activeRange.name}
              </button>
            ) : (
              <span className={Style.batteryActivePill} data-empty="true">
                {copy('batteryNoRange')}
              </span>
            )}
          </div>
          <dl className={Style.batteryStatList}>
            <div>
              <dt>{copy('batteryDuration')}</dt>
              <dd data-testid="battery-stat-duration">
                {formatDuration(activeStats?.durationMs ?? null)}
              </dd>
            </div>
            <div>
              <dt>{copy('batteryAvgCurrent')}</dt>
              <dd data-testid="battery-stat-avg-current">
                {formatCurrent(activeStats?.avgCurrentA ?? null, unit)}
              </dd>
            </div>
            <div>
              <dt>{copy('batteryMaxCurrent')}</dt>
              <dd>{formatCurrent(activeStats?.maxCurrentA ?? null, unit)}</dd>
            </div>
            <div>
              <dt>{copy('batteryMinCurrent')}</dt>
              <dd>{formatCurrent(activeStats?.minCurrentA ?? null, unit)}</dd>
            </div>
            <div>
              <dt>{copy('batteryAvgPower')}</dt>
              <dd data-testid="battery-stat-avg-power">
                {formatPower(activeStats?.avgPowerW ?? null)}
              </dd>
            </div>
          </dl>
          {activeRange && (
            <p className={Style.batteryRangeTimes} data-testid="battery-range-times">
              {clockSeconds(activeRange.start)} – {clockSeconds(activeRange.end)}
              {' · '}
              {copy('batterySelectSpan')}{' '}
              {formatDuration(activeRange.end - activeRange.start)}
            </p>
          )}
          <span title={saveReason ?? copy('batterySaveHint')}>
            <button
              type="button"
              className={Style.batterySaveButton}
              data-testid="battery-save-range"
              disabled={!!saveReason}
              onClick={saveRange}
            >
              <Save size={15} aria-hidden="true" />
              {copy('batterySaveRange')}
            </button>
          </span>
        </section>
      </div>

      <section className={Style.batteryCompareCard} data-testid="battery-compare-card">
        <div className={Style.chartTitleRow}>
          <h2>{copy('batteryCompare')}</h2>
          <span title={exportReason ?? copy('batteryExportHint')}>
            <button
              type="button"
              className={Style.toolButton}
              data-testid="battery-export-compare"
              disabled={!!exportReason}
              onClick={exportCompare}
            >
              <Upload size={15} aria-hidden="true" />
              {copy('batteryExportCompare')}
            </button>
          </span>
        </div>
        <div className={Style.batteryTableWrap}>
          <table className={Style.batteryTable}>
            <thead>
              <tr>
                <th>{copy('batteryColMetric')}</th>
                <th>
                  <i data-slot="a" />
                  {state.a ? `A ${state.a.name}` : copy('batteryRangeA')}
                </th>
                <th>
                  <i data-slot="b" />
                  {state.b ? `B ${state.b.name}` : copy('batteryRangeB')}
                </th>
                <th>{copy('batteryColDelta')}</th>
                <th>{copy('batteryColChange')}</th>
              </tr>
            </thead>
            <tbody>
              <tr data-testid="battery-compare-current">
                <td>{copy('batteryAvgCurrent')}</td>
                <td>{formatCurrent(compare.current.a, unit)}</td>
                <td>{formatCurrent(compare.current.b, unit)}</td>
                <td>{formatDeltaCurrent(compare.current.delta, unit)}</td>
                <td
                  data-tone={
                    compare.current.changePct === null
                      ? undefined
                      : compare.current.changePct < 0
                        ? 'down'
                        : 'up'
                  }
                  title={compare.current.reason ?? undefined}
                >
                  {compare.current.changePct === null &&
                  compare.current.reason &&
                  compare.current.reason !== copy('batteryNeedBoth')
                    ? compare.current.reason
                    : formatChangePct(compare.current.changePct)}
                </td>
              </tr>
              <tr data-testid="battery-compare-power">
                <td>{copy('batteryAvgPower')}</td>
                <td>{formatPower(compare.power.a)}</td>
                <td>{formatPower(compare.power.b)}</td>
                <td>{formatDeltaPower(compare.power.delta)}</td>
                <td
                  data-tone={
                    compare.power.changePct === null
                      ? undefined
                      : compare.power.changePct < 0
                        ? 'down'
                        : 'up'
                  }
                  title={compare.power.reason ?? undefined}
                >
                  {compare.power.changePct === null &&
                  compare.power.reason &&
                  compare.power.reason !== copy('batteryNeedBoth')
                    ? compare.power.reason
                    : formatChangePct(compare.power.changePct)}
                </td>
              </tr>
              <tr data-testid="battery-compare-duration">
                <td>{copy('batteryDuration')}</td>
                <td>{formatDuration(compare.duration.a)}</td>
                <td>{formatDuration(compare.duration.b)}</td>
                <td>
                  {compare.duration.delta === null
                    ? '—'
                    : formatDuration(compare.duration.delta)}
                </td>
                <td title={compare.duration.reason ?? undefined}>—</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
