import { beforeAll, describe, expect, it } from 'vitest'
import { i18n } from 'common/util'
import type { IMetricsSnapshot } from 'common/metrics'
import {
  buildResidency,
  formatShare,
  shareTotal,
} from './frequenciesPageModel'

beforeAll(() => {
  i18n.locale('zh-CN')
})

function sample(
  timestamp: number,
  ddrMhz: number | null,
  extras: Partial<IMetricsSnapshot> = {},
): IMetricsSnapshot {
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
      levelPct: 80,
      voltageV: 4,
      currentA: 0.1,
      powerW: 0.4,
      state: 'discharging',
      temperatureC: 28,
    },
    ddr: {
      source: 'scene-frequency',
      status: 'supported',
      frequencyMhz: ddrMhz,
      availableMhz: [384, 768, 1066],
      residencyMs: extras.ddr?.residencyMs ?? null,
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
      frequencyMhz: 384,
      loadPct: null,
      governor: 'gpu_fast_smooth',
      throttled: false,
      residencyMs: extras.gpu?.residencyMs ?? null,
    },
    ...extras,
  }
}

describe('frequency residency', () => {
  it('shows 50% when a point stays 150 s of 300 s effective time', () => {
    const samples = [
      ...Array.from({ length: 151 }, (_, index) => sample(index * 1000, 768)),
      sample(150_000, 384),
      ...Array.from({ length: 150 }, (_, index) =>
        sample(151_000 + index * 1000, 384),
      ),
    ]
    const table = buildResidency(samples, 'ddr', 1000, 'freq')
    const row = table.rows.find((item) => item.mhz === 768)
    expect(table.effectiveMs).toBe(300_000)
    expect(row?.dwellMs).toBe(150_000)
    expect(row?.sharePct).toBeCloseTo(50, 6)
    expect(formatShare(row!.sharePct)).toBe('50%')
    expect(shareTotal(table)).toBeCloseTo(100, 6)
  })

  it('does not fill a missing-frequency gap', () => {
    const samples = [
      sample(0, 768),
      sample(1000, 768),
      sample(2000, null),
      sample(3000, 384),
      sample(4000, 384),
    ]
    const table = buildResidency(samples, 'ddr', 1000, 'freq')
    expect(table.effectiveMs).toBe(2000)
    expect(shareTotal(table)).toBeCloseTo(100, 6)
  })

  it('prefers platform time-in-state deltas and detects a reset', () => {
    const samples = [
      sample(0, 768, {
        ddr: {
          source: 'scene-frequency',
          status: 'supported',
          frequencyMhz: 768,
          availableMhz: [384, 768],
          residencyMs: [
            { mhz: 384, timeMs: 10_000 },
            { mhz: 768, timeMs: 20_000 },
          ],
        },
      }),
      sample(1000, 768, {
        ddr: {
          source: 'scene-frequency',
          status: 'supported',
          frequencyMhz: 768,
          availableMhz: [384, 768],
          residencyMs: [
            { mhz: 384, timeMs: 40_000 },
            { mhz: 768, timeMs: 80_000 },
          ],
        },
      }),
      sample(2000, 384, {
        ddr: {
          source: 'scene-frequency',
          status: 'supported',
          frequencyMhz: 384,
          availableMhz: [384, 768],
          residencyMs: [
            { mhz: 384, timeMs: 5_000 },
            { mhz: 768, timeMs: 1_000 },
          ],
        },
      }),
      sample(3000, 384, {
        ddr: {
          source: 'scene-frequency',
          status: 'supported',
          frequencyMhz: 384,
          availableMhz: [384, 768],
          residencyMs: [
            { mhz: 384, timeMs: 25_000 },
            { mhz: 768, timeMs: 11_000 },
          ],
        },
      }),
    ]
    const table = buildResidency(samples, 'ddr', 1000, 'freq')
    expect(table.source).toBe('platform')
    expect(table.reset).toBe(true)
    expect(table.rows.find((row) => row.mhz === 384)?.dwellMs).toBe(50_000)
    expect(table.rows.find((row) => row.mhz === 768)?.dwellMs).toBe(70_000)
    expect(shareTotal(table)).toBeCloseTo(100, 6)
  })
})
