import { beforeAll, describe, expect, it } from 'vitest'
import { i18n } from 'common/util'
import type { IMetricsSnapshot } from 'common/metrics'
import {
  buildNodeRows,
  readThermalSensors,
  visiblePeak,
  zoneCommand,
  zoneId,
  zonePath,
} from './thermalPageModel'

beforeAll(() => {
  i18n.locale('zh-CN')
})

function sample(
  zones: IMetricsSnapshot['thermal']['zones'],
  extras: Partial<IMetricsSnapshot> = {},
): IMetricsSnapshot {
  return {
    timestamp: 1_700_000_000_000,
    cpu: {
      source: 'proc_stat',
      status: 'supported',
      cpus: [],
      loads: [],
      temperatureC: 34.6,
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
      zones,
      thermalStatus: 0,
      throttling: false,
      coolingDevices: [],
    },
    battery: {
      source: 'power_supply',
      status: 'supported',
      levelPct: 50,
      voltageV: 4,
      currentA: 0.2,
      powerW: 0.8,
      state: 'charging',
      temperatureC: 27.1,
    },
    ddr: {
      source: 'ddr',
      status: 'unsupported',
      frequencyMhz: null,
      availableMhz: [],
      residencyMs: null,
    },
    display: {
      source: 'dumpsys_display',
      status: 'supported',
      brightnessPct: null,
      brightnessRaw: null,
      brightnessMax: null,
      refreshRateHz: 60,
      screenOn: true,
    },
    gpu: {
      source: 'gpu',
      status: 'unsupported',
      frequencyMhz: null,
      loadPct: null,
      governor: null,
      throttled: false,
      residencyMs: null,
    },
    ...extras,
  }
}

describe('thermal page mapping', () => {
  const zones = [
    { name: 'soc-thmzone', temperatureC: 34.6, index: 5, raw: 34600 },
    { name: 'gpu-thmzone', temperatureC: 33.1, index: 22, raw: 33100 },
    { name: 'battery', temperatureC: 27.4, index: 18, raw: 27400 },
    { name: 'skin-thmzone', temperatureC: 29.5, index: 16, raw: 29500 },
    { name: 'board-thmzone', temperatureC: 31.2, index: 8, raw: 31200 },
  ]

  it('maps CPU/GPU/battery/skin from the current device names, not another platform', () => {
    const sensors = readThermalSensors(sample(zones))
    expect(sensors.cpu.sensorName).toBe('soc-thmzone')
    expect(sensors.cpu.path).toBe('/sys/class/thermal/thermal_zone5/temp')
    expect(sensors.gpu.sensorName).toBe('gpu-thmzone')
    expect(sensors.battery.value).toBe(27.1)
    expect(sensors.battery.path).toBe('/sys/class/power_supply/battery/temp')
    expect(sensors.skin.sensorName).toBe('skin-thmzone')
    expect(sensors.skin.sensorName).not.toBe('board-thmzone')
  })

  it('marks a missing GPU mapping instead of borrowing another zone', () => {
    const sensors = readThermalSensors(
      sample(zones.filter((zone) => zone.name !== 'gpu-thmzone')),
    )
    expect(sensors.gpu.value).toBeNull()
    expect(sensors.gpu.sensorName).toBeNull()
  })

  it('keeps sysfs index on the copied path after the row identity is built', () => {
    const rows = buildNodeRows(sample(zones), [sample(zones)])
    const gpu = rows.find((row) => row.name === 'gpu-thmzone')
    expect(gpu?.id).toBe(zoneId(zones[1], 'sysfs'))
    expect(gpu?.path).toBe('/sys/class/thermal/thermal_zone22/temp')
    expect(zoneCommand(zones[1], 'sysfs')).toContain(
      '/sys/class/thermal/thermal_zone22/temp',
    )
    expect(zonePath(zones[1], 'dumpsys_hal')).toBeNull()
  })

  it('computes the peak from visible series only', () => {
    const first = sample(zones, { timestamp: 10 })
    const second = sample(
      zones.map((zone) =>
        zone.name === 'gpu-thmzone'
          ? { ...zone, temperatureC: 41.8 }
          : zone,
      ),
      { timestamp: 20 },
    )
    const peak = visiblePeak([first, second], [
      { label: 'GPU', read: (item) => readThermalSensors(item).gpu.value },
    ])
    expect(peak).toEqual({ time: 20, value: 41.8, label: '41.8 °C' })
  })
})
