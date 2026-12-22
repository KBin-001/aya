import type { IBatteryState, IMetricsSnapshot } from 'common/metrics'
import { batteryStateLabel, clockSeconds, copy, finite } from './performanceModel'

export type CurrentUnit = 'mA' | 'A'
export type RangeSlot = 'a' | 'b'

export interface TimeRange {
  start: number
  end: number
  name: string
}

export interface BatteryRangeState {
  a: TimeRange | null
  b: TimeRange | null
  active: RangeSlot
  unit: CurrentUnit
}

export interface RangeStats {
  start: number
  end: number
  durationMs: number
  sampleCount: number
  avgCurrentA: number | null
  maxCurrentA: number | null
  minCurrentA: number | null
  avgPowerW: number | null
  states: IBatteryState[]
  mixedDirection: boolean
}

export interface CompareCell {
  a: number | null
  b: number | null
  delta: number | null
  changePct: number | null
  reason: string | null
}

export interface BatteryCompare {
  current: CompareCell
  power: CompareCell
  duration: CompareCell
}

export interface ScreenMark {
  time: number
  on: boolean
  label: string
}

const STORAGE_PREFIX = 'aya.v2.batteryRanges.'
const TERMINAL_AB_KEYS = [
  'aya.v2.terminalAb',
  'aya.v2.shellAbRanges',
  'aya.terminal.ab',
]

export const DEFAULT_RANGE_STATE: BatteryRangeState = {
  a: null,
  b: null,
  active: 'a',
  unit: 'mA',
}

export function currentMagnitudeA(
  sample: IMetricsSnapshot | undefined,
): number | null {
  const value = sample?.battery?.currentA
  return finite(value) ? Math.abs(value) : null
}

export function batteryPowerAbsW(
  sample: IMetricsSnapshot | undefined,
): number | null {
  const value = sample?.battery?.powerW
  return finite(value) ? Math.abs(value) : null
}

export function toDisplayCurrent(amps: number, unit: CurrentUnit): number {
  return unit === 'mA' ? amps * 1000 : amps
}

export function formatCurrent(amps: number | null, unit: CurrentUnit): string {
  if (!finite(amps)) return '—'
  const value = toDisplayCurrent(amps, unit)
  const digits = unit === 'mA' ? (Math.abs(value) >= 100 ? 0 : 1) : 3
  return `${trimNum(value, digits)} ${unit}`
}

export function formatPower(watts: number | null): string {
  if (!finite(watts)) return '—'
  const digits = Math.abs(watts) >= 1 ? 3 : 3
  return `${trimNum(watts, digits)} W`
}

export function formatDuration(ms: number | null): string {
  if (!finite(ms)) return '—'
  const seconds = ms / 1000
  return `${trimNum(seconds, seconds >= 10 || Number.isInteger(seconds) ? 0 : 1)} s`
}

export function formatDeltaCurrent(
  amps: number | null,
  unit: CurrentUnit,
): string {
  if (!finite(amps)) return '—'
  const value = toDisplayCurrent(amps, unit)
  const digits = unit === 'mA' ? (Math.abs(value) >= 10 ? 0 : 1) : 3
  const sign = value > 0 ? '+' : ''
  return `${sign}${trimNum(value, digits)} ${unit}`
}

export function formatDeltaPower(watts: number | null): string {
  if (!finite(watts)) return '—'
  const sign = watts > 0 ? '+' : ''
  return `${sign}${trimNum(watts, 3)} W`
}

export function formatChangePct(value: number | null): string {
  if (!finite(value)) return '—'
  const sign = value > 0 ? '+' : ''
  return `${sign}${value.toFixed(1)}%`
}

function trimNum(value: number, digits: number): string {
  const fixed = value.toFixed(digits)
  return digits === 0 ? fixed : String(Number(fixed))
}

export function currentTooltip(sample: IMetricsSnapshot | undefined): string {
  const battery = sample?.battery
  if (!battery) return copy('reasonNoData')
  const raw = battery.currentA
  const parts = [
    copy('batteryCurrent'),
    finite(raw) ? formatCurrent(Math.abs(raw), 'mA') : copy('reasonNoData'),
    `${copy('thermalSource')} ${battery.source || '—'}`,
    finite(raw)
      ? `${copy('batteryRaw')} ${raw} A`
      : `${copy('batteryRaw')} —`,
    copy('batteryCurrentRule'),
  ]
  if (battery.state) parts.push(batteryStateLabel(battery.state))
  if (battery.reason) parts.push(battery.reason)
  return parts.join(' · ')
}

export function voltageTooltip(sample: IMetricsSnapshot | undefined): string {
  const battery = sample?.battery
  if (!battery) return copy('reasonNoData')
  return [
    copy('voltage'),
    finite(battery.voltageV) ? `${battery.voltageV} V` : copy('reasonNoData'),
    `${copy('thermalSource')} ${battery.source || '—'}`,
    finite(battery.voltageV)
      ? `${copy('batteryRaw')} ${battery.voltageV} V`
      : `${copy('batteryRaw')} —`,
    copy('batteryVoltageRule'),
    battery.reason,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function powerTooltip(sample: IMetricsSnapshot | undefined): string {
  const battery = sample?.battery
  if (!battery) return copy('reasonNoData')
  return [
    copy('batteryPowerSide'),
    finite(battery.powerW)
      ? formatPower(Math.abs(battery.powerW))
      : copy('reasonNoData'),
    `${copy('thermalSource')} ${battery.source || '—'}`,
    finite(battery.powerW)
      ? `${copy('batteryRaw')} ${battery.powerW} W`
      : `${copy('batteryRaw')} —`,
    copy('batteryPowerRule'),
    battery.reason,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function levelTooltip(sample: IMetricsSnapshot | undefined): string {
  const battery = sample?.battery
  if (!battery) return copy('reasonNoData')
  return [
    copy('batteryLevelShort'),
    finite(battery.levelPct) ? `${battery.levelPct}%` : copy('reasonNoData'),
    `${copy('thermalSource')} ${battery.source || '—'}`,
    finite(battery.levelPct)
      ? `${copy('batteryRaw')} ${battery.levelPct}`
      : `${copy('batteryRaw')} —`,
    copy('batteryLevelRule'),
    battery.reason,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function tempTooltip(sample: IMetricsSnapshot | undefined): string {
  const battery = sample?.battery
  if (!battery) return copy('reasonNoData')
  return [
    copy('batteryTempShort'),
    finite(battery.temperatureC)
      ? `${battery.temperatureC} °C`
      : copy('reasonNoData'),
    `${copy('thermalSource')} ${battery.source || '—'}`,
    finite(battery.temperatureC)
      ? `${copy('batteryRaw')} ${battery.temperatureC} °C`
      : `${copy('batteryRaw')} —`,
    copy('batteryTempRule'),
    battery.reason,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function stateTooltip(sample: IMetricsSnapshot | undefined): string {
  const battery = sample?.battery
  if (!battery) return copy('reasonNoData')
  return [
    copy('batteryStateShort'),
    battery.state ? batteryStateLabel(battery.state) : copy('reasonNoData'),
    `${copy('thermalSource')} ${battery.source || '—'}`,
    copy('batteryStateRule'),
    battery.reason,
  ]
    .filter(Boolean)
    .join(' · ')
}

export function normalizeRange(start: number, end: number): {
  start: number
  end: number
} {
  return start <= end ? { start, end } : { start: end, end: start }
}

export function samplesInRange(
  samples: IMetricsSnapshot[],
  start: number,
  end: number,
): IMetricsSnapshot[] {
  const range = normalizeRange(start, end)
  return samples.filter(
    (sample) =>
      sample.timestamp >= range.start && sample.timestamp <= range.end,
  )
}

function gapLimitMs(samples: IMetricsSnapshot[], intervalMs: number): number {
  const deltas: number[] = []
  for (let i = 1; i < samples.length; i++) {
    const dt = samples[i].timestamp - samples[i - 1].timestamp
    if (dt > 0) deltas.push(dt)
  }
  deltas.sort((a, b) => a - b)
  const median = deltas.length
    ? deltas[Math.floor(deltas.length / 2)]
    : intervalMs
  // Collection can take longer than the requested interval, so a gap is
  // judged against the observed cadence rather than the toolbar setting alone.
  return Math.max(intervalMs * 2.5, median * 2.5, median + intervalMs)
}

function directionOf(state: IBatteryState | null | undefined): string | null {
  if (state === 'charging' || state === 'full') return 'in'
  if (state === 'discharging' || state === 'not-charging') return 'out'
  return null
}

/**
 * Time-weighted stats over a user selection. Consecutive valid samples
 * contribute the interval between them; a missing reading or a long gap is
 * left empty instead of being filled in.
 */
export function rangeStats(
  samples: IMetricsSnapshot[],
  range: TimeRange | null,
  intervalMs: number,
): RangeStats | null {
  if (!range) return null
  const selected = samplesInRange(samples, range.start, range.end)
  const valid = selected.filter(
    (sample) =>
      sample.battery?.status === 'supported' &&
      finite(sample.battery.currentA),
  )
  const currents = valid.map((sample) => Math.abs(sample.battery.currentA as number))
  const states = [
    ...new Set(
      valid
        .map((sample) => sample.battery.state)
        .filter((state): state is IBatteryState => !!state),
    ),
  ]
  const directions = new Set(
    states.map(directionOf).filter((item): item is string => !!item),
  )

  let durationMs = 0
  let currentIntegral = 0
  let powerIntegral = 0
  let powerDuration = 0
  const limit = gapLimitMs(samples, intervalMs)

  for (let i = 0; i < selected.length - 1; i++) {
    const current = selected[i]
    const next = selected[i + 1]
    const dt = next.timestamp - current.timestamp
    if (dt <= 0 || dt > limit) continue
    const currentA = currentMagnitudeA(current)
    const nextA = currentMagnitudeA(next)
    if (currentA === null || nextA === null) continue
    durationMs += dt
    currentIntegral += currentA * dt
    const power = batteryPowerAbsW(current)
    const nextPower = batteryPowerAbsW(next)
    if (power !== null && nextPower !== null) {
      powerIntegral += power * dt
      powerDuration += dt
    }
  }

  return {
    start: range.start,
    end: range.end,
    durationMs,
    sampleCount: valid.length,
    avgCurrentA: durationMs > 0 ? currentIntegral / durationMs : currents[0] ?? null,
    maxCurrentA: currents.length ? Math.max(...currents) : null,
    minCurrentA: currents.length ? Math.min(...currents) : null,
    avgPowerW:
      powerDuration > 0
        ? powerIntegral / powerDuration
        : batteryPowerAbsW(valid[0]) ?? null,
    states,
    mixedDirection: directions.size > 1,
  }
}

function compareValues(
  a: number | null,
  b: number | null,
  blocked: string | null,
): CompareCell {
  if (blocked) {
    return { a, b, delta: null, changePct: null, reason: blocked }
  }
  if (!finite(a) || !finite(b)) {
    return {
      a,
      b,
      delta: null,
      changePct: null,
      reason: copy('batteryNeedBoth'),
    }
  }
  const delta = b - a
  if (a === 0) {
    return {
      a,
      b,
      delta,
      changePct: null,
      reason: copy('batteryZeroBaseline'),
    }
  }
  if (a < 0) {
    return {
      a,
      b,
      delta,
      changePct: null,
      reason: copy('batteryNegativeBaseline'),
    }
  }
  return {
    a,
    b,
    delta,
    changePct: (delta / a) * 100,
    reason: null,
  }
}

export function compareRanges(
  statsA: RangeStats | null,
  statsB: RangeStats | null,
): BatteryCompare {
  const blocked =
    statsA?.mixedDirection || statsB?.mixedDirection
      ? copy('batteryMixedDirection')
      : statsA &&
          statsB &&
          statsA.states.length &&
          statsB.states.length &&
          directionOf(statsA.states[0]) &&
          directionOf(statsB.states[0]) &&
          directionOf(statsA.states[0]) !== directionOf(statsB.states[0])
        ? copy('batteryCrossDirection')
        : null

  const durationBlocked = !statsA || !statsB ? copy('batteryNeedBoth') : null
  return {
    current: compareValues(
      statsA?.avgCurrentA ?? null,
      statsB?.avgCurrentA ?? null,
      blocked,
    ),
    power: compareValues(
      statsA?.avgPowerW ?? null,
      statsB?.avgPowerW ?? null,
      blocked,
    ),
    duration: {
      a: statsA ? statsA.durationMs : null,
      b: statsB ? statsB.durationMs : null,
      delta:
        statsA && statsB ? statsB.durationMs - statsA.durationMs : null,
      changePct: null,
      reason: durationBlocked,
    },
  }
}

export function screenMarks(samples: IMetricsSnapshot[]): ScreenMark[] {
  const marks: ScreenMark[] = []
  for (let i = 1; i < samples.length; i++) {
    const before = samples[i - 1].display?.screenOn
    const after = samples[i].display?.screenOn
    if (before === null || after === null || before === undefined || after === undefined) {
      continue
    }
    if (before === after) continue
    marks.push({
      time: samples[i].timestamp,
      on: after,
      label: copy(after ? 'batteryScreenOn' : 'batteryScreenOff'),
    })
  }
  return marks
}

export function currentScale(
  values: number[],
  unit: CurrentUnit,
): { min: number; max: number; ticks: number[] } {
  const display = values.map((value) => toDisplayCurrent(value, unit))
  const peak = display.length ? Math.max(...display, 0) : 0
  const floor = unit === 'mA' ? 10 : 0.01
  let max = Math.max(peak * 1.2, floor)
  const step = niceStep(max / 4)
  max = Math.ceil(max / step) * step
  const ticks: number[] = []
  for (let tick = 0; tick <= max + step / 2; tick += step) {
    ticks.push(Number(tick.toFixed(unit === 'mA' ? 0 : 3)))
  }
  return { min: 0, max, ticks }
}

function niceStep(raw: number): number {
  if (raw <= 0) return 1
  const exp = Math.floor(Math.log10(raw))
  const base = 10 ** exp
  const scaled = raw / base
  const nice = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10
  return nice * base
}

export function defaultRangeName(slot: RangeSlot): string {
  return copy(slot === 'a' ? 'batteryRangeA' : 'batteryRangeB')
}

export function readRangeState(deviceId: string | undefined): BatteryRangeState {
  const fallback = { ...DEFAULT_RANGE_STATE }
  if (!deviceId) return fallback
  const terminal = readTerminalAb(deviceId)
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + deviceId)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<BatteryRangeState>
      return {
        a: readRange(parsed.a) ?? terminal?.a ?? null,
        b: readRange(parsed.b) ?? terminal?.b ?? null,
        active: parsed.active === 'b' ? 'b' : 'a',
        unit: parsed.unit === 'A' ? 'A' : 'mA',
      }
    }
  } catch {
    /* ignore broken storage */
  }
  if (terminal) {
    return {
      a: terminal.a,
      b: terminal.b,
      active: 'a',
      unit: 'mA',
    }
  }
  return fallback
}

function readRange(value: unknown): TimeRange | null {
  if (!value || typeof value !== 'object') return null
  const range = value as Partial<TimeRange>
  if (!finite(range.start) || !finite(range.end)) return null
  const normalized = normalizeRange(range.start, range.end)
  return {
    start: normalized.start,
    end: normalized.end,
    name:
      typeof range.name === 'string' && range.name.trim()
        ? range.name.trim()
        : defaultRangeName('a'),
  }
}

/** Reuse terminal A/B records when that store already exists. */
export function readTerminalAb(
  deviceId: string,
): { a: TimeRange | null; b: TimeRange | null } | null {
  for (const key of TERMINAL_AB_KEYS) {
    try {
      const raw = localStorage.getItem(key)
      if (!raw) continue
      const parsed = JSON.parse(raw) as {
        deviceId?: string
        a?: unknown
        b?: unknown
        ranges?: { a?: unknown; b?: unknown }
      }
      if (parsed.deviceId && parsed.deviceId !== deviceId) continue
      const a = readRange(parsed.a ?? parsed.ranges?.a)
      const b = readRange(parsed.b ?? parsed.ranges?.b)
      if (a || b) return { a, b }
    } catch {
      /* ignore */
    }
  }
  return null
}

export function writeRangeState(deviceId: string, state: BatteryRangeState) {
  try {
    localStorage.setItem(STORAGE_PREFIX + deviceId, JSON.stringify(state))
  } catch {
    /* ignore quota / private mode */
  }
}

export function rangeCaption(range: TimeRange): string {
  return `${range.name}  ${clockSeconds(range.start)} – ${clockSeconds(range.end)}`
}

export function buildBatteryExport(input: {
  deviceName?: string
  deviceId?: string
  windowMs: number
  intervalMs: number
  unit: CurrentUnit
  rangeLabel: string
  samples: IMetricsSnapshot[]
  a: TimeRange | null
  b: TimeRange | null
  statsA: RangeStats | null
  statsB: RangeStats | null
  compare: BatteryCompare
}) {
  return {
    device: input.deviceName ?? null,
    deviceId: input.deviceId ?? null,
    exportedAt: new Date().toISOString(),
    timeRangeMs: input.windowMs,
    timeRange: input.rangeLabel,
    sampleIntervalMs: input.intervalMs,
    unit: input.unit,
    sampling: {
      intervalMs: input.intervalMs,
      windowMs: input.windowMs,
      currentConvention: 'discharge-positive',
      power: 'battery-side V*I',
    },
    selections: {
      a: input.a,
      b: input.b,
    },
    stats: {
      a: input.statsA,
      b: input.statsB,
    },
    compare: input.compare,
    samples: input.samples,
  }
}
