import type { IMetricsSnapshot } from 'common/metrics'
import { batteryPower, clockSeconds, copy, finite } from './performanceModel'

export interface DisplayEventRow {
  id: string
  time: number
  label: string
  change: string
}

export function brightnessPct(sample: IMetricsSnapshot | undefined): number | null {
  const value = sample?.display?.brightnessPct
  return finite(value) ? value : null
}

export function brightnessRaw(sample: IMetricsSnapshot | undefined): number | null {
  const value = sample?.display?.brightnessRaw
  return finite(value) ? value : null
}

export function refreshHz(sample: IMetricsSnapshot | undefined): number | null {
  const value = sample?.display?.refreshRateHz
  return finite(value) ? value : null
}

export function screenLabel(sample: IMetricsSnapshot | undefined): string | null {
  const on = sample?.display?.screenOn
  if (on === true) return copy('displayScreenOn')
  if (on === false) return copy('displayScreenOff')
  return null
}

export function brightnessModeLabel(mode: number | null | undefined): string | null {
  if (mode === 0) return copy('displayModeManual')
  if (mode === 1) return copy('displayModeAuto')
  return null
}

export function backlightPath(sample: IMetricsSnapshot | undefined): string | null {
  const node = sample?.display?.backlightNode
  return node ? `/sys/class/backlight/${node}` : null
}

export function backlightCommand(sample: IMetricsSnapshot | undefined): string | null {
  const path = backlightPath(sample)
  if (path) {
    return `cat ${path}/brightness; cat ${path}/max_brightness`
  }
  if (sample?.display?.brightnessRaw !== null && sample?.display?.brightnessRaw !== undefined) {
    return 'settings get system screen_brightness; settings get system screen_brightness_mode'
  }
  return null
}

export function powerScale(values: number[]): { min: number; max: number; ticks: number[] } {
  const peak = values.length ? Math.max(...values, 0) : 0
  let max = Math.max(peak * 1.2, 0.5)
  const step = max <= 1 ? 0.25 : max <= 2 ? 0.5 : 1
  max = Math.ceil(max / step) * step
  const ticks: number[] = []
  for (let tick = 0; tick <= max + step / 2; tick += step) {
    ticks.push(Number(tick.toFixed(2)))
  }
  return { min: 0, max, ticks }
}

export function refreshTicks(values: number[]): number[] {
  if (!values.length) return [0, 30, 60, 90]
  const min = Math.min(...values)
  const max = Math.max(...values)
  const floor = Math.max(0, Math.floor((min - 10) / 5) * 5)
  const ceil = Math.ceil((max + 10) / 5) * 5
  const ticks: number[] = []
  const step = ceil - floor > 40 ? 10 : 5
  for (let tick = floor; tick <= ceil; tick += step) ticks.push(tick)
  return ticks.length ? ticks : [0, 60]
}

function brightnessText(sample: IMetricsSnapshot): string {
  const pct = brightnessPct(sample)
  const raw = brightnessRaw(sample)
  if (pct !== null) return `${pct}%`
  if (raw !== null) return String(raw)
  return '—'
}

/** Newest first. Records screen, brightness and refresh changes in the window. */
export function displayEvents(samples: IMetricsSnapshot[]): DisplayEventRow[] {
  const rows: DisplayEventRow[] = []
  for (let i = 1; i < samples.length; i++) {
    const previous = samples[i - 1]
    const sample = samples[i]
    const beforeScreen = previous.display?.screenOn ?? null
    const afterScreen = sample.display?.screenOn ?? null
    if (
      beforeScreen !== null &&
      afterScreen !== null &&
      beforeScreen !== afterScreen
    ) {
      rows.push({
        id: `${sample.timestamp}-screen`,
        time: sample.timestamp,
        label: copy(afterScreen ? 'eventScreenOn' : 'eventScreenOff'),
        change: `${beforeScreen ? copy('displayScreenOn') : copy('displayScreenOff')} → ${
          afterScreen ? copy('displayScreenOn') : copy('displayScreenOff')
        }`,
      })
    }

    const beforeBright = brightnessText(previous)
    const afterBright = brightnessText(sample)
    if (
      beforeBright !== '—' &&
      afterBright !== '—' &&
      beforeBright !== afterBright
    ) {
      rows.push({
        id: `${sample.timestamp}-brightness`,
        time: sample.timestamp,
        label: copy('eventBrightness'),
        change: `${beforeBright} → ${afterBright}`,
      })
    }

    const beforeHz = refreshHz(previous)
    const afterHz = refreshHz(sample)
    if (beforeHz !== null && afterHz !== null && beforeHz !== afterHz) {
      rows.push({
        id: `${sample.timestamp}-refresh`,
        time: sample.timestamp,
        label: copy('displayRefreshChange'),
        change: `${beforeHz} → ${afterHz} Hz`,
      })
    }
  }
  return rows.reverse()
}

export function hoverLines(
  sample: IMetricsSnapshot,
): { time: string; pct: string; raw: string; power: string; screen: string } {
  const pct = brightnessPct(sample)
  const raw = brightnessRaw(sample)
  const max = sample.display?.brightnessMax
  return {
    time: clockSeconds(sample.timestamp),
    pct: pct === null ? '—' : `${pct}%`,
    raw:
      raw === null
        ? '—'
        : finite(max)
          ? `${raw} / ${max}`
          : String(raw),
    power: finite(batteryPower(sample)) ? `${batteryPower(sample)} W` : '—',
    screen: screenLabel(sample) || '—',
  }
}
