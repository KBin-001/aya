import { beforeAll, describe, expect, it } from 'vitest'
import { i18n } from 'common/util'
import type { IMetricsSnapshot } from 'common/metrics'
import {
  compareRanges,
  currentScale,
  formatChangePct,
  formatCurrent,
  formatDeltaCurrent,
  rangeStats,
  toDisplayCurrent,
  type TimeRange,
} from './batteryPageModel'

beforeAll(() => {
  i18n.locale('zh-CN')
})

function sample(
  timestamp: number,
  currentA: number | null,
  extras: Partial<IMetricsSnapshot['battery']> = {},
): IMetricsSnapshot {
  const voltageV = extras.voltageV ?? 4
  const powerW =
    extras.powerW !== undefined
      ? extras.powerW
      : currentA === null
        ? null
        : voltageV * currentA
  return {
    timestamp,
    cpu: {
      source: 'proc_stat',
      status: 'supported',
      cpus: [],
      loads: [],
      temperatureC: 30,
    },
    memory: {
      source: 'proc_meminfo',
      status: 'supported',
      memTotal: 1,
      memUsed: 1,
    },
    uptimeMs: 1,
    fps: null,
    topPackage: null,
    thermal: {
      source: 'sysfs',
      status: 'supported',
      zones: [],
      thermalStatus: 0,
      throttling: false,
      coolingDevices: [],
    },
    battery: {
      source: 'power_supply',
      status: 'supported',
      levelPct: 97,
      voltageV,
      currentA,
      powerW,
      state: extras.state ?? 'discharging',
      temperatureC: 27.2,
      ...extras,
    },
    ddr: {
      source: 'ddr',
      status: 'supported',
      frequencyMhz: 1,
      availableMhz: [1],
      residencyMs: null,
    },
    display: {
      source: 'dumpsys_display',
      status: 'supported',
      brightnessPct: 50,
      brightnessRaw: 1,
      brightnessMax: 2,
      refreshRateHz: 60,
      screenOn: true,
    },
    gpu: {
      source: 'gpu',
      status: 'supported',
      frequencyMhz: 1,
      loadPct: 1,
      governor: 'schedutil',
      throttled: false,
      residencyMs: null,
    },
  }
}

function series(
  start: number,
  count: number,
  currentA: number | null,
  extras?: Partial<IMetricsSnapshot['battery']>,
) {
  return Array.from({ length: count }, (_, index) =>
    sample(start + index * 1000, currentA, extras),
  )
}

describe('battery A/B comparison', () => {
  it('reports 580 mA → 58 mA as −522 mA and −90.0%', () => {
    const samples = [
      ...series(1_000, 61, 0.58),
      ...series(62_000, 61, 0.058),
    ]
    const rangeA: TimeRange = { start: 1_000, end: 61_000, name: 'A 亮屏' }
    const rangeB: TimeRange = { start: 62_000, end: 122_000, name: 'B 灭屏' }
    const statsA = rangeStats(samples, rangeA, 1000)
    const statsB = rangeStats(samples, rangeB, 1000)
    const compare = compareRanges(statsA, statsB)

    expect(statsA?.avgCurrentA).toBeCloseTo(0.58, 6)
    expect(statsB?.avgCurrentA).toBeCloseTo(0.058, 6)
    expect(statsA?.durationMs).toBe(60_000)
    expect(statsB?.durationMs).toBe(60_000)
    expect(compare.current.delta).toBeCloseTo(-0.522, 6)
    expect(compare.current.changePct).toBeCloseTo(-90, 6)
    expect(formatDeltaCurrent(compare.current.delta, 'mA')).toBe('-522 mA')
    expect(formatChangePct(compare.current.changePct)).toBe('-90.0%')
    expect(formatCurrent(statsA!.avgCurrentA, 'mA')).toBe('580 mA')
    expect(formatCurrent(statsB!.avgCurrentA, 'mA')).toBe('58 mA')
  })

  it('keeps physical quantities when the display unit changes', () => {
    expect(toDisplayCurrent(0.58, 'mA')).toBeCloseTo(580, 6)
    expect(toDisplayCurrent(0.58, 'A')).toBeCloseTo(0.58, 6)
    expect(formatCurrent(0.58, 'A')).toBe('0.58 A')
    expect(formatDeltaCurrent(-0.522, 'A')).toBe('-0.522 A')
  })

  it('counts slow but regular samples even when collection exceeds 1 s', () => {
    const samples = [0, 4000, 8000, 12000].map((time) => sample(time, 0.2))
    const stats = rangeStats(
      samples,
      { start: 0, end: 12000, name: 'A' },
      1000,
    )
    expect(stats?.sampleCount).toBe(4)
    expect(stats?.durationMs).toBe(12000)
    expect(stats?.avgCurrentA).toBeCloseTo(0.2, 6)
  })

  it('does not interpolate across a missing current gap', () => {
    const samples = [
      sample(0, 0.5),
      sample(1000, 0.5),
      sample(2000, null),
      sample(3000, 0.1),
      sample(4000, 0.1),
    ]
    const stats = rangeStats(
      samples,
      { start: 0, end: 4000, name: 'A' },
      1000,
    )
    expect(stats?.durationMs).toBe(2000)
    expect(stats?.avgCurrentA).toBeCloseTo(0.3, 6)
  })

  it('marks a zero baseline instead of inventing a change rate', () => {
    const statsA = rangeStats(series(0, 3, 0), { start: 0, end: 2000, name: 'A' }, 1000)
    const statsB = rangeStats(
      series(3000, 3, 0.1),
      { start: 3000, end: 5000, name: 'B' },
      1000,
    )
    const compare = compareRanges(statsA, statsB)
    expect(statsA?.avgCurrentA).toBe(0)
    expect(compare.current.changePct).toBeNull()
    expect(compare.current.reason).toContain('基准为零')
  })

  it('refuses a change rate across charge and discharge', () => {
    const statsA = rangeStats(
      series(0, 3, 0.58, { state: 'discharging' }),
      { start: 0, end: 2000, name: 'A' },
      1000,
    )
    const statsB = rangeStats(
      series(3000, 3, -0.2, { state: 'charging', powerW: -0.8 }),
      { start: 3000, end: 5000, name: 'B' },
      1000,
    )
    const compare = compareRanges(statsA, statsB)
    expect(compare.current.changePct).toBeNull()
    expect(compare.current.reason).toMatch(/充放电|方向/)
  })

  it('keeps a real zero distinct from a missing reading', () => {
    const zero = rangeStats(series(0, 3, 0), { start: 0, end: 2000, name: 'A' }, 1000)
    const missing = rangeStats(
      series(0, 3, null),
      { start: 0, end: 2000, name: 'A' },
      1000,
    )
    expect(zero?.avgCurrentA).toBe(0)
    expect(zero?.minCurrentA).toBe(0)
    expect(missing?.avgCurrentA).toBeNull()
    expect(missing?.durationMs).toBe(0)
  })

  it('builds a current axis from the visible unit', () => {
    const scale = currentScale([0.58, 0.058], 'mA')
    expect(scale.min).toBe(0)
    expect(scale.max).toBeGreaterThanOrEqual(580)
    const small = currentScale([0.001], 'mA')
    expect(small.max).toBeLessThanOrEqual(20)
    expect(scale.ticks[0]).toBe(0)
  })
})
