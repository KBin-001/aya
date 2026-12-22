import { useMemo, useState } from 'react'
import copyText from 'licia/copy'
import {
  Activity,
  Copy,
  Monitor,
  Sun,
  Terminal,
  Zap,
} from 'lucide-react'
import { t } from 'common/util'
import type { IDevice } from 'common/types'
import type { IMetricsSnapshot } from 'common/metrics'
import { notify } from 'share/renderer/lib/util'
import store from '../../store'
import Style from './Performance.module.scss'
import FrequencyChart from './FrequencyChart'
import DisplayTrendChart from './DisplayTrendChart'
import {
  batteryPower,
  clockSeconds,
  copy,
  finite,
  missingReason,
  windowedSamples,
  type PerformanceEvent,
} from './performanceModel'
import {
  backlightCommand,
  backlightPath,
  brightnessModeLabel,
  brightnessPct,
  brightnessRaw,
  displayEvents,
  refreshHz,
  refreshTicks,
  screenLabel,
} from './displayPageModel'

export interface PerformanceDisplayProps {
  device: IDevice | null
  connected: boolean
  unauthorized: boolean
  failed: boolean
  displayPaused: boolean
  windowMs: number
  samples: IMetricsSnapshot[]
  marks: number[]
  openEventLog: (event: PerformanceEvent) => void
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
    notify(reason || copy('displayNoCommand'), { icon: 'info' })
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

export default function PerformanceDisplay({
  device,
  connected,
  unauthorized,
  failed,
  displayPaused,
  windowMs,
  samples,
  marks,
  openEventLog,
}: PerformanceDisplayProps) {
  const [hoverTime, setHoverTime] = useState<number | null>(null)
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
  const display = latest?.display
  const events = useMemo(
    () => displayEvents(windowed.samples),
    [windowed.samples],
  )
  const refreshValues = windowed.samples
    .map((sample) => refreshHz(sample))
    .filter((value): value is number => finite(value))
  const frozenLabel = displayPaused
    ? copy('frozenPaused')
    : device && !connected && windowed.samples.length
      ? `${copy('frozenOffline')} · ${clockSeconds(windowed.end)}`
      : null

  function reasonFor(
    value: unknown,
    status = display?.status,
    detail = display?.reason,
  ) {
    if (value !== null && value !== undefined && value !== '') return null
    if (!latest) return missingReason(undefined, undefined, emptyFlags)
    return missingReason(status, detail, { ...emptyFlags, hasSamples: true })
  }

  const screen = screenLabel(latest)
  const pct = brightnessPct(latest)
  const raw = brightnessRaw(latest)
  const max = finite(display?.brightnessMax) ? display!.brightnessMax : null
  const hz = refreshHz(latest)
  const power = latest ? batteryPower(latest) : null
  const path = backlightPath(latest)
  const command = backlightCommand(latest)
  const nodes = display?.backlightNodes ?? []
  const rangeHint =
    raw !== null && max === null ? copy('displayRangeUnknown') : null

  const metrics = [
    {
      key: 'screen',
      label: copy('displayScreenState'),
      icon: Monitor,
      text: screen,
      unit: '',
      reason: reasonFor(screen),
    },
    {
      key: 'pct',
      label: copy('displayBrightness'),
      icon: Sun,
      text: pct === null ? null : String(pct),
      unit: '%',
      reason: pct === null ? rangeHint || reasonFor(pct) : null,
    },
    {
      key: 'raw',
      label: copy('displayRawMax'),
      icon: Sun,
      text:
        raw === null ? null : max === null ? String(raw) : `${raw} / ${max}`,
      unit: '',
      reason: reasonFor(raw),
    },
    {
      key: 'hz',
      label: copy('displayRefreshRate'),
      icon: Activity,
      text: hz === null ? null : String(hz),
      unit: 'Hz',
      reason: reasonFor(hz),
    },
    {
      key: 'power',
      label: copy('batteryPowerSide'),
      icon: Zap,
      text: power === null ? null : power.toFixed(2),
      unit: 'W',
      reason: reasonFor(power, latest?.battery.status, latest?.battery.reason),
    },
  ] as const

  const trendEmpty = !windowed.samples.length
    ? missingReason(undefined, undefined, { ...emptyFlags, hasSamples: false })
    : windowed.samples.some(
          (sample) => brightnessPct(sample) !== null || batteryPower(sample) !== null,
        )
      ? null
      : reasonFor(null)

  const refreshEmpty = !windowed.samples.length
    ? missingReason(undefined, undefined, { ...emptyFlags, hasSamples: false })
    : refreshValues.length
      ? null
      : reasonFor(null)

  return (
    <div className={Style.displayPage} data-testid="display-page">
      <div className={Style.displayMetrics} role="group" aria-label={copy('display')}>
        {metrics.map((item) => {
          const Icon = item.icon
          return (
            <div
              key={item.key}
              className={Style.displayMetric}
              data-testid={`display-metric-${item.key}`}
              title={item.reason || undefined}
            >
              <span className={Style.metricLabel}>
                <Icon size={16} strokeWidth={1.8} aria-hidden="true" />
                {item.label}
              </span>
              <span className={Style.metricBody}>
                <span
                  className={Style.metricValue}
                  data-empty={item.reason && item.text === null ? true : undefined}
                >
                  <strong>
                    {item.text === null ? '—' : item.text}
                  </strong>
                  {item.text !== null && item.unit ? (
                    <span className={Style.metricUnit}>{item.unit}</span>
                  ) : null}
                </span>
                {item.reason ? (
                  <span className={Style.metricMissing}>{item.reason}</span>
                ) : item.key === 'screen' && screen ? (
                  <span className={Style.displayLiveDot} data-on={display?.screenOn || undefined} />
                ) : null}
              </span>
            </div>
          )
        })}
      </div>

      <div className={Style.displayMainRow}>
        <section className={Style.chartCard} data-testid="display-trend-card">
          <div className={Style.chartTitleRow}>
            <h2>{copy('displayTrend')}</h2>
            <div className={Style.chartTitleMeta}>
              {frozenLabel && <span className={Style.frozenPill}>{frozenLabel}</span>}
              <span className={Style.freqCurrent}>
                <i style={{ background: '#2563EB' }} />
                {copy('displayBrightness')}
              </span>
              <span className={Style.freqCurrent}>
                <i style={{ background: '#F59E0B' }} />
                {copy('batteryPowerSide')}
              </span>
            </div>
          </div>
          <p className={Style.freqNote}>{copy('displayTrendHint')}</p>
          <DisplayTrendChart
            samples={samples}
            windowMs={windowMs}
            cursorTime={hoverTime}
            marks={marks.filter(
              (time) => time >= windowed.start && time <= windowed.end,
            )}
            eventTimes={events.map((event) => event.time)}
            emptyText={trendEmpty}
            hint={trendEmpty ? copy('chartEmptyHint') : null}
            frozenNote={frozenLabel}
            onHover={setHoverTime}
          />
        </section>

        <section className={Style.displayInfoCard} data-testid="display-info-card">
          <h2>{copy('displayPanelInfo')}</h2>
          <dl className={Style.displayInfoList}>
            <div>
              <dt>{copy('displayDevice')}</dt>
              <dd data-testid="display-info-name">
                {display?.displayName || copy('displayUnknown')}
              </dd>
            </div>
            <div>
              <dt>{copy('displayCurrentMode')}</dt>
              <dd>{hz === null ? copy('displayUnknown') : `${hz} Hz`}</dd>
            </div>
            <div>
              <dt>{copy('displayBrightnessMode')}</dt>
              <dd>
                {brightnessModeLabel(display?.brightnessMode) ||
                  copy('displayUnknown')}
              </dd>
            </div>
            <div>
              <dt>{copy('displayBacklightRange')}</dt>
              <dd>
                {max !== null
                  ? `0–${max}`
                  : raw !== null
                    ? copy('displayRangeUnknown')
                    : copy('displayUnknown')}
              </dd>
            </div>
          </dl>
          {nodes.length > 1 && (
            <p className={Style.freqNote}>
              {copy('displayMultiNode')} {display?.backlightNode}（{nodes.length}）
            </p>
          )}
          {nodes.length === 1 && display?.backlightNode && (
            <p className={Style.freqNote}>
              {copy('displayCurrentSource')} {display.backlightNode}
            </p>
          )}
          <div className={Style.displayInfoActions}>
            <button
              type="button"
              className={Style.toolButton}
              data-testid="display-copy-node"
              disabled={!path}
              title={path || copy('displayNoNode')}
              onClick={() => path && copyValue(path)}
            >
              <Copy size={15} aria-hidden="true" />
              {copy('displayCopyNode')}
            </button>
            <button
              type="button"
              className={Style.toolButton}
              data-testid="display-fill-command"
              disabled={!command}
              title={command || copy('displayNoCommand')}
              onClick={() => openTerminal(command, copy('displayNoCommand'))}
            >
              <Terminal size={15} aria-hidden="true" />
            </button>
          </div>
        </section>
      </div>

      <div className={Style.displayBottomRow}>
        <section className={Style.chartCard} data-testid="display-refresh-card">
          <div className={Style.chartTitleRow}>
            <h2>{copy('displayRefreshTrend')}</h2>
            {hz !== null && (
              <span className={Style.freqCurrent}>
                <i style={{ background: '#2563EB' }} />
                {hz} Hz
              </span>
            )}
          </div>
          <FrequencyChart
            samples={samples}
            windowMs={windowMs}
            read={refreshHz}
            ticks={refreshTicks(refreshValues)}
            color="#2563EB"
            fill="rgba(37, 99, 235, 0.10)"
            cursorTime={hoverTime}
            marks={marks.filter(
              (time) => time >= windowed.start && time <= windowed.end,
            )}
            emptyText={refreshEmpty}
            hint={refreshEmpty ? copy('chartEmptyHint') : null}
            frozenNote={frozenLabel}
            ariaLabel={copy('displayRefreshAria')}
            testId="display-refresh-canvas"
            onHover={setHoverTime}
            formatYTick={(value) => `${Math.round(value)} Hz`}
          />
        </section>

        <section className={Style.displayEventsCard} data-testid="display-events-card">
          <h2>{copy('displayEvents')}</h2>
          <div className={Style.displayEventHead}>
            <span>{copy('eventTimeCol')}</span>
            <span>{copy('eventCol')}</span>
            <span>{copy('displayChangeCol')}</span>
            <span>{copy('displayActionCol')}</span>
          </div>
          <div className={Style.displayEventBody}>
            {events.length === 0 ? (
              <p className={Style.freqEmpty}>
                {windowed.samples.length
                  ? copy('noEventsInRange')
                  : reasonFor(null) || copy('reasonNoData')}
              </p>
            ) : (
              events.map((event) => (
                <div
                  key={event.id}
                  className={Style.displayEventRow}
                  data-testid="display-event-row"
                >
                  <span>{clockSeconds(event.time)}</span>
                  <span>{event.label}</span>
                  <span>{event.change}</span>
                  <button
                    type="button"
                    className={Style.displayLogLink}
                    data-testid="display-view-log"
                    disabled={!device?.id}
                    title={
                      device?.id
                        ? copy('viewEventLogHint')
                        : copy('disabledNoDevice')
                    }
                    onClick={() =>
                      openEventLog({
                        id: event.id,
                        time: event.time,
                        kind: 'screen',
                        label: event.label,
                        detail: event.change,
                        warning: false,
                      })
                    }
                  >
                    {copy('displayViewLog')}
                  </button>
                </div>
              ))
            )}
          </div>
          <p className={Style.freqNote}>{copy('displayLogHint')}</p>
        </section>
      </div>
    </div>
  )
}
