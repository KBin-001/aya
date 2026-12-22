import { beforeAll, describe, expect, it } from 'vitest'
import { i18n } from 'common/util'
import { parseBrightness } from 'common/metrics'
import type { IMetricsSnapshot } from 'common/metrics'
import { displayEvents, refreshHz } from './displayPageModel'

beforeAll(() => {
  i18n.locale('zh-CN')
})

function sample(
  timestamp: number,
  display: Partial<IMetricsSnapshot['display']>,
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
    fps: 24,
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
      currentA: 0.7,
      powerW: 2.8,
      state: 'discharging',
      temperatureC: 28,
    },
    ddr: {
      source: 'ddr',
      status: 'supported',
      frequencyMhz: 768,
      availableMhz: [768],
      residencyMs: null,
    },
    display: {
      source: 'dumpsys_display',
      status: 'supported',
      brightnessPct: 100,
      brightnessRaw: 4095,
      brightnessMax: 4095,
      refreshRateHz: 60,
      screenOn: true,
      ...display,
    },
    gpu: {
      source: 'gpu',
      status: 'supported',
      frequencyMhz: 384,
      loadPct: null,
      governor: null,
      throttled: false,
      residencyMs: null,
    },
  }
}

describe('display page model', () => {
  it.each([255, 4095])('treats a full %s scale as 100%%', (max) => {
    const result = parseBrightness(String(max), String(max))
    expect(result.ok && result.value.brightnessPct).toBe(100)
  })

  it('keeps an unknown refresh rate distinct from 0 Hz', () => {
    expect(refreshHz(sample(1, { refreshRateHz: null }))).toBeNull()
    expect(refreshHz(sample(1, { refreshRateHz: 0 }))).toBe(0)
    expect(refreshHz(sample(1, { refreshRateHz: 60 }))).toBe(60)
  })

  it('records brightness and refresh changes newest first', () => {
    const events = displayEvents([
      sample(1000, { brightnessPct: 25, refreshRateHz: 60 }),
      sample(2000, { brightnessPct: 50, refreshRateHz: 60 }),
      sample(3000, { brightnessPct: 50, refreshRateHz: 90 }),
    ])
    expect(events.map((item) => item.change)).toEqual([
      '60 → 90 Hz',
      '25% → 50%',
    ])
  })
})
