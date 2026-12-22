import dateFormat from 'licia/dateFormat'
import { t } from 'common/util'
import {
  IBatteryState,
  IDdrReading,
  IGpuReading,
  IMetricsSnapshot,
  IThermalZone,
  MetricStatus,
} from 'common/metrics'
import { clock } from './Trend'

/** Time windows offered by the shared performance toolbar. */
export const TIME_RANGES = [
  { key: '1m', labelKey: 'range1m', ms: 60_000 },
  { key: '5m', labelKey: 'range5m', ms: 300_000 },
  { key: '15m', labelKey: 'range15m', ms: 900_000 },
] as const

export const SAMPLE_INTERVALS = [1000, 2000, 5000] as const
export const DEFAULT_WINDOW_MS = 300_000
export const MAX_RETENTION_MS = 900_000 + 10_000

export const copy = (key: string) => t('performancePage.' + key)

export type PerformanceView =
  | 'overview'
  | 'cpu'
  | 'thermal'
  | 'battery'
  | 'frequencies'
  | 'display'

export function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export function formatNumber(
  value: number | null | undefined,
  digits = 0,
): string {
  return finite(value) ? value.toFixed(digits) : '—'
}

export function clockSeconds(time: number): string {
  return dateFormat(new Date(time), 'HH:MM:ss')
}

export function clockMinutes(time: number): string {
  return dateFormat(new Date(time), 'HH:MM')
}

/** Same fixed-width clock format used by the canvas charts. */
export function timeLabel(time: number): string {
  return clock(time)
}

export function invalidZone({ name, temperatureC }: IThermalZone): boolean {
  return (
    !Number.isFinite(temperatureC) ||
    (name.toUpperCase() === 'USB_PORT' && temperatureC === -127)
  )
}

/**
 * Average CPU load across cores, 0..100. Returns null when the collector did
 * not get a usable /proc/stat reading; a real zero stays 0.
 */
export function cpuLoad(sample: IMetricsSnapshot): number | null {
  const cpu = sample.cpu
  if (!cpu || cpu.status !== 'supported') return null
  const loads = cpu.loads.filter(finite)
  if (!loads.length) return null
  return (loads.reduce((total, value) => total + value, 0) * 100) / loads.length
}

export function coreLoad(sample: IMetricsSnapshot, index: number): number | null {
  const cpu = sample.cpu
  if (!cpu || cpu.status !== 'supported') return null
  if (coreOnline(sample, index) === false) return null
  const value = cpu.loads[index]
  return finite(value) ? Math.min(100, Math.max(0, value * 100)) : null
}

/**
 * A core is offline only when the kernel says so. A missing `online` node is
 * treated as online so cpu0 on boards without that file still counts.
 */
export function coreOnline(
  sample: IMetricsSnapshot,
  index: number,
): boolean | null {
  const cpu = sample.cpu
  if (!cpu || cpu.status !== 'supported') return null
  if (!cpu.cpus[index]) return null
  if (cpu.cpus[index].online === false) return false
  if (cpu.cpus[index].online === true) return true
  return true
}

export function coreSpeed(
  sample: IMetricsSnapshot,
  index: number,
): number | null {
  if (coreOnline(sample, index) === false) return null
  const speed = sample.cpu?.cpus[index]?.speed
  return finite(speed) ? speed : null
}

export interface CpuCoreSummary {
  total: number
  online: number
  frequencyAvg: number | null
  frequencyCount: number
}

/** Online cores and the average of cores that reported a usable frequency. */
export function cpuCoreSummary(sample: IMetricsSnapshot | undefined): CpuCoreSummary {
  if (!sample || sample.cpu.status !== 'supported') {
    return { total: 0, online: 0, frequencyAvg: null, frequencyCount: 0 }
  }
  const total = sample.cpu.cpus.length
  let online = 0
  let sum = 0
  let frequencyCount = 0
  for (let index = 0; index < total; index++) {
    if (coreOnline(sample, index) === false) continue
    online++
    const speed = coreSpeed(sample, index)
    if (speed === null) continue
    sum += speed
    frequencyCount++
  }
  return {
    total,
    online,
    frequencyAvg: frequencyCount ? sum / frequencyCount : null,
    frequencyCount,
  }
}

export function coreColumns(count: number): number {
  if (count <= 1) return 1
  if (count <= 4) return 2
  if (count <= 6) return 3
  return 4
}

const FREQ_STEPS = [50, 100, 200, 250, 500, 1000, 2000]

export function frequencyScale(values: number[]): {
  min: number
  max: number
  ticks: number[]
} {
  const present = values.filter(finite)
  const peak = present.length ? Math.max(...present) : 1000
  const raw = Math.max(peak * 1.08, 100)
  const step = FREQ_STEPS.find((candidate) => raw / candidate <= 4) || 2000
  const max = Math.ceil(raw / step) * step
  const ticks: number[] = []
  for (let value = 0; value <= max + step * 0.001; value += step) {
    ticks.push(value)
  }
  return { min: 0, max, ticks }
}

export interface CpuProcessRow {
  name: string
  pid: string
  cpu: number | null
  exited: boolean
}

function processCpuValue(raw: Record<string, unknown>): number | null {
  const value = raw['%cpu'] ?? raw['cpu%'] ?? raw.cpu
  if (typeof value === 'number') return finite(value) ? value : null
  if (typeof value !== 'string' || !value.trim()) return null
  const parsed = Number(value.replace('%', ''))
  return finite(parsed) ? parsed : null
}

/**
 * Rank processes by the `%CPU` value reported by `top`.
 * 100% means one fully busy core; a process on a multi-core device may exceed
 * 100%. Rows that disappeared since the previous ranking stay visible as exited.
 */
export function rankCpuProcesses(
  raw: Array<Record<string, unknown>>,
  previous: CpuProcessRow[] = [],
  limit = 5,
): CpuProcessRow[] {
  const live: CpuProcessRow[] = []
  for (const item of raw) {
    const pid = String(item.pid ?? '').trim()
    const name = String(item.name || item.args || '').trim()
    if (!pid || !name) continue
    live.push({
      name,
      pid,
      cpu: processCpuValue(item),
      exited: false,
    })
  }
  live.sort((a, b) => {
    const left = a.cpu ?? -1
    const right = b.cpu ?? -1
    if (right !== left) return right - left
    return Number(a.pid) - Number(b.pid)
  })
  const top = live.slice(0, limit)
  const seen = new Set(top.map((row) => row.pid))
  const exited = previous
    .filter((row) => !row.exited && !seen.has(row.pid) && !live.some((item) => item.pid === row.pid))
    .map((row) => ({ ...row, exited: true }))
  return [...top, ...exited]
}

export function cpuTemperature(sample: IMetricsSnapshot): number | null {
  const value = sample.cpu?.temperatureC
  return finite(value) ? value : null
}

export function thermalZone(
  sample: IMetricsSnapshot,
  name: string,
): number | null {
  const zone = sample.thermal?.zones?.find((item) =>
    item.name.toLowerCase().includes(name.toLowerCase()),
  )
  if (!zone || invalidZone(zone)) return null
  return finite(zone.temperatureC) ? zone.temperatureC : null
}

export function gpuTemperature(sample: IMetricsSnapshot): number | null {
  return thermalZone(sample, 'GPU')
}

export function batteryPower(sample: IMetricsSnapshot): number | null {
  const watts = sample.battery?.powerW
  return finite(watts) ? Math.abs(watts) : null
}

/** Existing project definition: (MemTotal - MemAvailable) / MemTotal. */
export function memoryPercent(sample: IMetricsSnapshot): number | null {
  const memory = sample.memory
  if (
    !memory ||
    memory.status !== 'supported' ||
    !finite(memory.memTotal) ||
    memory.memTotal <= 0 ||
    !finite(memory.memUsed)
  ) {
    return null
  }
  return (memory.memUsed / memory.memTotal) * 100
}

export function memoryUsedMB(sample: IMetricsSnapshot): number | null {
  const memory = sample.memory
  if (!memory || memory.status !== 'supported' || !finite(memory.memUsed)) {
    return null
  }
  return memory.memUsed / 1024 / 1024
}

export function memoryTotalMB(sample: IMetricsSnapshot): number | null {
  const memory = sample.memory
  if (!memory || memory.status !== 'supported' || !finite(memory.memTotal)) {
    return null
  }
  return memory.memTotal / 1024 / 1024
}

export function refreshRate(sample: IMetricsSnapshot): number | null {
  const value = sample.display?.refreshRateHz
  return finite(value) ? value : null
}

export function isRestricted(
  reading?: IDdrReading | IGpuReading | null,
): boolean {
  return (
    !!reading &&
    reading.status !== 'supported' &&
    /permission|without root/i.test(reading.reason ?? '')
  )
}

export interface WindowedSamples {
  start: number
  end: number
  samples: IMetricsSnapshot[]
}

/**
 * Samples inside the selected time range. The range always ends at the latest
 * displayed sample so a paused/frozen display does not drift.
 */
export function windowedSamples(
  samples: IMetricsSnapshot[],
  windowMs: number,
): WindowedSamples {
  if (!samples.length) {
    return { start: 0, end: 0, samples: [] }
  }
  const end = samples[samples.length - 1].timestamp
  const start = end - windowMs
  return {
    start,
    end,
    samples: samples.filter(
      (sample) => sample.timestamp >= start && sample.timestamp <= end,
    ),
  }
}

export interface SeriesPoint {
  time: number
  value: number | null
}

export function seriesPoints(
  samples: IMetricsSnapshot[],
  read: (sample: IMetricsSnapshot) => number | null | undefined,
): SeriesPoint[] {
  return samples.map((sample) => {
    const value = read(sample)
    return { time: sample.timestamp, value: finite(value) ? value : null }
  })
}

export interface SeriesSummary {
  average: number | null
  peak: { value: number; time: number } | null
  count: number
}

export function summarizeSeries(points: SeriesPoint[]): SeriesSummary {
  let total = 0
  let count = 0
  let peak: { value: number; time: number } | null = null
  for (const point of points) {
    if (!finite(point.value)) continue
    total += point.value
    count++
    if (!peak || point.value > peak.value) {
      peak = { value: point.value, time: point.time }
    }
  }
  return {
    average: count ? total / count : null,
    peak,
    count,
  }
}

/** Nearest sample at or around a timestamp; null when nothing is in range. */
export function nearestSample(
  samples: IMetricsSnapshot[],
  time: number,
): IMetricsSnapshot | null {
  let best: IMetricsSnapshot | null = null
  let distance = Infinity
  for (const sample of samples) {
    const current = Math.abs(sample.timestamp - time)
    if (current < distance) {
      distance = current
      best = sample
    }
  }
  return best
}

export interface AxisTick {
  value: number
  label: string
}

const TIME_STEPS = [
  10_000, 15_000, 30_000, 60_000, 120_000, 180_000, 300_000, 600_000,
]

/**
 * Clock-aligned x-axis ticks for a sliding window ending at `end`. Steps are
 * chosen so a chart shows at most six grid lines.
 */
export function timeTicks(end: number, windowMs: number): AxisTick[] {
  if (!finite(end) || end <= 0 || windowMs <= 0) return []
  const start = end - windowMs
  const step =
    TIME_STEPS.find((candidate) => windowMs / candidate <= 5) ||
    TIME_STEPS[TIME_STEPS.length - 1]
  const first = Math.ceil(start / step) * step
  const ticks: AxisTick[] = []
  for (let time = first; time <= end + 1; time += step) {
    ticks.push({
      value: time,
      label: step < 60_000 ? clockSeconds(time) : clockMinutes(time),
    })
  }
  if (ticks.length < 2) {
    return [
      {
        value: start,
        label: step < 60_000 ? clockSeconds(start) : clockMinutes(start),
      },
      {
        value: end,
        label: step < 60_000 ? clockSeconds(end) : clockMinutes(end),
      },
    ]
  }
  return ticks
}

const TEMP_STEPS = [0.5, 1, 2, 2.5, 5, 10, 20, 50]

export interface TemperatureScale {
  min: number
  max: number
  ticks: number[]
}

/** Nice temperature domain with roughly five intervals. */
export function temperatureScale(values: number[]): TemperatureScale {
  const present = values.filter(finite)
  if (!present.length) {
    return { min: 20, max: 50, ticks: [20, 25, 30, 35, 40, 45, 50] }
  }
  let low = Math.min(...present)
  let high = Math.max(...present)
  if (high - low < 0.6) {
    low -= 1
    high += 1
  }
  const padding = Math.max(0.8, (high - low) * 0.12)
  low -= padding
  high += padding
  const raw = (high - low) / 5
  const step = TEMP_STEPS.find((candidate) => candidate >= raw) || 100
  const min = Math.floor(low / step) * step
  const max = Math.ceil(high / step) * step
  const ticks: number[] = []
  for (let value = min; value <= max + step * 0.001; value += step) {
    ticks.push(Number(value.toFixed(2)))
  }
  return { min, max, ticks }
}

export type PerformanceEventKind =
  | 'cpu-peak'
  | 'screen'
  | 'brightness'
  | 'start'
  | 'thermal'
  | 'battery'
  | 'ddr'
  | 'gpu'
  | 'zone'
  | 'mark'
  | 'record'

export interface PerformanceEvent {
  id: string
  time: number
  kind: PerformanceEventKind
  label: string
  detail: string
  warning: boolean
}

export function batteryStateKey(
  state: IBatteryState,
): string {
  const keys: Record<IBatteryState, string> = {
    charging: 'batteryCharging',
    discharging: 'batteryDischarging',
    'not-charging': 'batteryNotCharging',
    full: 'batteryFull',
    unknown: 'batteryUnknown',
  }
  return keys[state] || 'batteryUnknown'
}

export function batteryStateLabel(state: IBatteryState): string {
  return t(batteryStateKey(state))
}

export function frequencyLabel(reading: IDdrReading | IGpuReading): string {
  if (isRestricted(reading)) return copy('restricted')
  if (reading.status === 'error') return t('unreadable')
  if (reading.status === 'unsupported') return t('notSupported')
  return formatNumber(reading.frequencyMhz, 0) + ' MHz'
}

export function backlightDetail(sample: IMetricsSnapshot): string {
  const display = sample.display
  if (
    !display ||
    display.brightnessRaw === null ||
    !finite(display.brightnessRaw) ||
    display.brightnessMax === null ||
    !finite(display.brightnessMax)
  ) {
    return copy('eventBacklightUnknown')
  }
  // Always use the maximum the device itself reports (255, 4095, ...).
  if (display.brightnessPct !== null && finite(display.brightnessPct)) {
    return t('performancePage.eventBacklight', {
      pct: Number(display.brightnessPct.toFixed(1)),
      raw: display.brightnessRaw,
      max: display.brightnessMax,
    })
  }
  return t('performancePage.eventBacklightNoPct', {
    raw: display.brightnessRaw,
    max: display.brightnessMax,
  })
}

export function startEvent(
  sample: IMetricsSnapshot,
  transport: string,
): PerformanceEvent {
  return {
    id: `${sample.timestamp}-start`,
    time: sample.timestamp,
    kind: 'start',
    label: copy('eventStart'),
    detail: t('performancePage.eventStartDetail', { transport }),
    warning: false,
  }
}

export function markEvent(time: number): PerformanceEvent {
  return {
    id: `${time}-mark-${Math.random().toString(36).slice(2, 7)}`,
    time,
    kind: 'mark',
    label: copy('eventMark'),
    detail: t('performancePage.eventMarkDetail', { time: clockSeconds(time) }),
    warning: false,
  }
}

export function recordingEvent(time: number): PerformanceEvent {
  return {
    id: `${time}-record-${Math.random().toString(36).slice(2, 7)}`,
    time,
    kind: 'record',
    label: copy('eventRecording'),
    detail: copy('eventRecordingDetail'),
    warning: false,
  }
}

export interface EventHistory {
  previous?: IMetricsSnapshot
  previous2?: IMetricsSnapshot
  /** CPU load of samples up to and including `previous`. */
  recentLoads: number[]
}

/**
 * Derive real, observable performance events from two adjacent samples.
 *
 * The CPU peak is reported for a completed local maximum whose sample is at
 * least 50% busy and rises clearly above the recent baseline. Nothing is
 * emitted from synthetic thresholds that the device did not cross.
 */
export function detectSampleEvents(
  sample: IMetricsSnapshot,
  history: EventHistory,
): PerformanceEvent[] {
  const events: PerformanceEvent[] = []
  const previous = history.previous
  const previous2 = history.previous2
  const time = sample.timestamp

  // CPU load peak: the peak sample is `previous`, confirmed by the new sample
  // coming back down.
  if (previous) {
    const prevLoad = cpuLoad(previous)
    const beforeLoad = previous2 ? cpuLoad(previous2) : null
    const currentLoad = cpuLoad(sample)
    if (finite(prevLoad) && finite(currentLoad)) {
      const rising = beforeLoad === null || prevLoad >= beforeLoad
      const falling = prevLoad >= currentLoad
      const baseline = history.recentLoads
        .slice(0, -1)
        .map((value) => (finite(value) ? value : null))
        .filter((value): value is number => value !== null)
      const baselineAvg = baseline.length
        ? baseline.reduce((total, value) => total + value, 0) / baseline.length
        : currentLoad
      const significant =
        baseline.length < 2 ||
        prevLoad - baselineAvg >= 15 ||
        prevLoad >= baselineAvg * 1.5
      if (rising && falling && prevLoad >= 50 && significant) {
        events.push({
          id: `${previous.timestamp}-cpu-peak`,
          time: previous.timestamp,
          kind: 'cpu-peak',
          label: copy('eventCpuPeak'),
          detail: t('performancePage.eventCpuPeakDetail', {
            peak: Math.round(prevLoad),
            avg: Math.round(baselineAvg),
          }),
          warning: false,
        })
      }
    }
  }

  if (previous) {
    // Screen on/off (the on event carries the real device backlight maximum).
    const beforeScreen = previous.display?.screenOn ?? null
    const afterScreen = sample.display?.screenOn ?? null
    const screenChanged =
      beforeScreen !== null && afterScreen !== null && beforeScreen !== afterScreen
    if (screenChanged) {
      events.push({
        id: `${time}-screen`,
        time,
        kind: 'screen',
        label: copy(afterScreen ? 'eventScreenOn' : 'eventScreenOff'),
        detail: afterScreen
          ? backlightDetail(sample)
          : copy('eventScreenOffDetail'),
        warning: false,
      })
    }

    // Backlight level changes while the screen stays on.
    const beforePct = previous.display?.brightnessPct ?? null
    const afterPct = sample.display?.brightnessPct ?? null
    if (
      !screenChanged &&
      afterScreen !== false &&
      finite(beforePct) &&
      finite(afterPct) &&
      Math.abs(afterPct - beforePct) >= 10
    ) {
      events.push({
        id: `${time}-brightness`,
        time,
        kind: 'brightness',
        label: copy('eventBrightness'),
        detail: backlightDetail(sample),
        warning: false,
      })
    }

    // Thermal status level transitions.
    const beforeLevel = previous.thermal?.thermalStatus ?? null
    const afterLevel = sample.thermal?.thermalStatus ?? null
    if (beforeLevel !== null && afterLevel !== null && beforeLevel !== afterLevel) {
      events.push({
        id: `${time}-thermal`,
        time,
        kind: 'thermal',
        label: t('performancePage.eventThermal', { level: afterLevel }),
        detail: t('performancePage.eventThermalDetail', {
          from: beforeLevel,
          to: afterLevel,
        }),
        warning: afterLevel > 0,
      })
    }

    // Battery charging state transitions.
    const beforeBattery = previous.battery?.state ?? null
    const afterBattery = sample.battery?.state ?? null
    if (beforeBattery && afterBattery && beforeBattery !== afterBattery) {
      events.push({
        id: `${time}-battery`,
        time,
        kind: 'battery',
        label: t('performancePage.eventBattery', {
          state: batteryStateLabel(afterBattery),
        }),
        detail: t('performancePage.eventBatteryDetail', {
          level: formatNumber(sample.battery.levelPct, 0),
          voltage: formatNumber(sample.battery.voltageV, 2),
          power: formatNumber(batteryPower(sample), 2),
        }),
        warning: false,
      })
    }
  }

  // DDR / GPU access problems (permission denied or dropped nodes).
  for (const key of ['ddr', 'gpu'] as const) {
    const reading = sample[key]
    const last = history.previous?.[key]
    if (
      reading &&
      reading.status === 'error' &&
      (last?.status !== reading.status || last.reason !== reading.reason)
    ) {
      events.push({
        id: `${time}-${key}-error`,
        time,
        kind: key,
        label: key.toUpperCase() + ' · ' + frequencyLabel(reading),
        detail: reading.reason || t('unreadable'),
        warning: true,
      })
    }
  }

  // Thermal zones that produce invalid readings.
  for (const zone of sample.thermal?.zones ?? []) {
    if (
      invalidZone(zone) &&
      !history.previous?.thermal?.zones?.some(
        (previousZone) =>
          previousZone.name === zone.name && invalidZone(previousZone),
      )
    ) {
      events.push({
        id: `${time}-zone-${zone.name}`,
        time,
        kind: 'zone',
        label: t('performancePage.eventZoneInvalid', { name: zone.name }),
        detail: t('performancePage.eventZoneInvalidDetail', {
          value: String(zone.temperatureC),
        }),
        warning: true,
      })
    }
  }

  return events
}

export type MetricKey =
  | 'load'
  | 'cpuTemp'
  | 'gpuTemp'
  | 'power'
  | 'memory'
  | 'refresh'

export interface MissingReasonInput {
  hasDevice: boolean
  connected: boolean
  unauthorized: boolean
  hasSamples: boolean
  failed: boolean
}

/** Explain why a reading is absent, without pretending it is zero. */
export function missingReason(
  status: MetricStatus | undefined,
  detail: string | undefined,
  input: MissingReasonInput,
): string {
  if (!input.hasDevice) return copy('reasonNoDevice')
  if (!input.connected) {
    return input.unauthorized ? copy('reasonUnauthorized') : copy('reasonOffline')
  }
  if (!input.hasSamples) {
    return input.failed ? copy('reasonFailed') : copy('reasonWaiting')
  }
  if (status === 'error') {
    return /permission|without root/i.test(detail ?? '')
      ? copy('reasonPermission')
      : copy('reasonUnreadable')
  }
  if (status === 'unsupported') return copy('reasonUnsupported')
  if (status === 'pending') return copy('reasonWaiting')
  return copy('reasonNoData')
}

export function rangeLabel(ms: number): string {
  const range = TIME_RANGES.find((item) => item.ms === ms)
  return range ? copy(range.labelKey) : `${Math.round(ms / 60_000)} min`
}
