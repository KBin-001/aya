import { beforeAll, describe, expect, it } from 'vitest'
import { i18n } from 'common/util'
import type { IMetricsSnapshot } from 'common/metrics'
import { closestLogEntry, entryTimestamp } from '../../store/logJump'
import {
  backlightDetail,
  batteryPower,
  coreLoad,
  coreOnline,
  coreSpeed,
  cpuCoreSummary,
  cpuLoad,
  cpuTemperature,
  frequencyScale,
  rankCpuProcesses,
  detectSampleEvents,
  gpuTemperature,
  invalidZone,
  memoryPercent,
  missingReason,
  refreshRate,
  seriesPoints,
  startEvent,
  summarizeSeries,
  temperatureScale,
  timeTicks,
  windowedSamples,
} from './performanceModel'

beforeAll(() => {
  i18n.locale('zh-CN')
})

function sample(overrides: Partial<IMetricsSnapshot> = {}): IMetricsSnapshot {
  const cores = 8
  return {
    timestamp: 1_700_000_000_000,
    cpu: {
      source: 'proc_stat',
      status: 'supported',
      cpus: Array.from({ length: cores }, () => ({
        times: { user: 1, nice: 0, sys: 0, idle: 1, iowait: 0, irq: 0, softirq: 0 },
        speed: 1800,
      })),
      loads: [0.2, 0.3, 0.1, 0.4, 0.2, 0.2, 0.3, 0.1],
      temperatureC: 35.6,
    },
    memory: {
      source: 'proc_meminfo',
      status: 'supported',
      memTotal: 8 * 1024 ** 3,
      memUsed: 4.25 * 1024 ** 3,
    },
    uptimeMs: 3600_000,
    fps: 60,
    topPackage: { name: 'com.example', pid: 100 },
    thermal: {
      source: 'sysfs',
      status: 'supported',
      zones: [
        { name: 'cpu-thermal', temperatureC: 35.6 },
        { name: 'gpu-thermal', temperatureC: 34.9 },
      ],
      thermalStatus: 0,
      throttling: false,
      coolingDevices: [],
    },
    battery: {
      source: 'power_supply',
      status: 'supported',
      levelPct: 78,
      voltageV: 4.01,
      currentA: -0.73,
      powerW: -2.93,
      state: 'discharging',
      temperatureC: 28.5,
    },
    ddr: {
      source: 'ddr',
      status: 'supported',
      frequencyMhz: 2133,
      availableMhz: [2133],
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
    },
    gpu: {
      source: 'gpu',
      status: 'supported',
      frequencyMhz: 850,
      loadPct: 30,
      governor: 'simple_ondemand',
      throttled: false,
      residencyMs: null,
    },
    ...overrides,
  }
}

describe('metric readers', () => {
  it('averages CPU load and keeps a real zero', () => {
    const base = sample()
    expect(cpuLoad(base)).toBeCloseTo(22.5, 5)
    const zero = sample({
      cpu: { ...base.cpu, loads: [0, 0, 0, 0, 0, 0, 0, 0] },
    })
    expect(cpuLoad(zero)).toBe(0)
  })

  it('returns null instead of zero when CPU data is missing', () => {
    const base = sample()
    const failed = sample({
      cpu: { ...base.cpu, status: 'error', loads: [], cpus: [] },
    })
    expect(cpuLoad(failed)).toBeNull()
    expect(coreLoad(failed, 0)).toBeNull()
  })

  it('averages frequency from online cores that reported a value', () => {
    const base = sample()
    const mixed = sample({
      cpu: {
        ...base.cpu,
        cpus: base.cpu.cpus.map((cpu, index) => ({
          ...cpu,
          speed: index === 0 ? 1000 : index === 1 ? undefined : 2000,
          online: index === 2 ? false : true,
        })),
      },
    })
    const summary = cpuCoreSummary(mixed)
    expect(summary.total).toBe(8)
    expect(summary.online).toBe(7)
    expect(summary.frequencyCount).toBe(6)
    expect(summary.frequencyAvg).toBeCloseTo((1000 + 2000 * 5) / 6, 5)
    expect(coreOnline(mixed, 2)).toBe(false)
    expect(coreSpeed(mixed, 1)).toBeNull()
    expect(coreLoad(mixed, 2)).toBeNull()
    expect(coreLoad(sample({ cpu: { ...base.cpu, loads: [0, 0.3, 0.1, 0.4, 0.2, 0.2, 0.3, 0.1] } }), 0)).toBe(0)
  })

  it('ranks live processes by CPU and keeps a disappeared row as exited', () => {
    const ranked = rankCpuProcesses(
      [
        { pid: '11', name: 'idle', '%cpu': '0.0' },
        { pid: '22', name: 'busy', '%cpu': '6.4' },
        { pid: '33', name: 'mid', '%cpu': '1.6' },
      ],
      [{ name: 'gone', pid: '44', cpu: 2.8, exited: false }],
    )
    expect(ranked.map((row) => row.pid)).toEqual(['22', '33', '11', '44'])
    expect(ranked[2].cpu).toBe(0)
    expect(ranked[3]).toMatchObject({ pid: '44', exited: true, cpu: 2.8 })
  })

  it('builds a shared frequency scale from the visible cores', () => {
    expect(frequencyScale([614, 1118]).max).toBeGreaterThanOrEqual(1118)
    expect(frequencyScale([]).min).toBe(0)
  })

  it('uses the existing memory definition (used / total)', () => {
    const base = sample()
    expect(memoryPercent(base)).toBeCloseTo(53.125, 3)
    expect(
      memoryPercent(
        sample({ memory: { ...base.memory, status: 'unsupported', memTotal: 0, memUsed: 0 } }),
      ),
    ).toBeNull()
  })

  it('reads temperatures, power and refresh rate', () => {
    const base = sample()
    expect(cpuTemperature(base)).toBe(35.6)
    expect(gpuTemperature(base)).toBe(34.9)
    expect(batteryPower(base)).toBe(2.93)
    expect(refreshRate(base)).toBe(60)
    expect(
      gpuTemperature(
        sample({
          thermal: {
            ...base.thermal,
            zones: [{ name: 'gpu-thermal', temperatureC: Number.NaN }],
          },
        }),
      ),
    ).toBeNull()
    expect(invalidZone({ name: 'USB_PORT', temperatureC: -127 })).toBe(true)
  })

  it('keeps zero values distinct from missing ones', () => {
    const base = sample()
    const zeroPower = sample({
      battery: { ...base.battery, powerW: 0, state: 'full' },
      display: { ...base.display, refreshRateHz: 0, brightnessPct: 0, brightnessRaw: 0 },
    })
    expect(batteryPower(zeroPower)).toBe(0)
    expect(refreshRate(zeroPower)).toBe(0)
    const missing = sample({
      battery: { ...base.battery, status: 'unsupported', powerW: null },
      display: { ...base.display, refreshRateHz: null },
    })
    expect(batteryPower(missing)).toBeNull()
    expect(refreshRate(missing)).toBeNull()
  })
})

describe('time window helpers', () => {
  it('windows samples relative to the latest displayed sample', () => {
    const samples = [0, 10, 20, 30, 40].map((offset) =>
      sample({ timestamp: 1_700_000_000_000 + offset * 1000 }),
    )
    const windowed = windowedSamples(samples, 20_000)
    expect(windowed.end).toBe(1_700_000_040_000)
    expect(windowed.start).toBe(1_700_000_020_000)
    expect(windowed.samples.map((s) => s.timestamp)).toEqual([
      1_700_000_020_000,
      1_700_000_030_000,
      1_700_000_040_000,
    ])
    expect(windowedSamples([], 300_000)).toEqual({ start: 0, end: 0, samples: [] })
  })

  it('summarizes average and peak with the peak timestamp', () => {
    const summary = summarizeSeries([
      { time: 1, value: 10 },
      { time: 2, value: null },
      { time: 3, value: 86 },
      { time: 4, value: 30 },
    ])
    expect(summary.count).toBe(3)
    expect(summary.average).toBeCloseTo(42, 5)
    expect(summary.peak).toEqual({ value: 86, time: 3 })
    expect(summarizeSeries([{ time: 1, value: null }])).toEqual({
      average: null,
      peak: null,
      count: 0,
    })
  })

  it('computes series points without turning gaps into zero', () => {
    const base = sample()
    const points = seriesPoints(
      [
        sample({ timestamp: 1, cpu: { ...base.cpu, temperatureC: null } }),
        sample({ timestamp: 2, cpu: { ...base.cpu, temperatureC: 36.2 } }),
      ],
      cpuTemperature,
    )
    expect(points).toEqual([
      { time: 1, value: null },
      { time: 2, value: 36.2 },
    ])
  })

  it('builds clock-aligned x-axis ticks', () => {
    const end = 1_700_000_040_000
    const fiveMin = timeTicks(end, 300_000)
    expect(fiveMin.length).toBeGreaterThanOrEqual(4)
    expect(fiveMin.length).toBeLessThanOrEqual(6)
    for (const tick of fiveMin) {
      expect(tick.label).toMatch(/^\d{2}:\d{2}$/)
      expect(tick.value % 60_000).toBe(0)
    }
    const oneMin = timeTicks(end, 60_000)
    expect(oneMin.every((tick) => /^\d{2}:\d{2}:\d{2}$/.test(tick.label))).toBe(true)
  })

  it('creates a temperature domain that encloses all values', () => {
    const scale = temperatureScale([33.2, 36.4, 34.5])
    expect(scale.min).toBeLessThan(33.2)
    expect(scale.max).toBeGreaterThan(36.4)
    expect(scale.ticks[0]).toBe(scale.min)
    expect(scale.ticks[scale.ticks.length - 1]).toBe(scale.max)
    expect(temperatureScale([]).ticks.length).toBeGreaterThan(1)
  })
})

describe('event detection', () => {
  const t = (sec: number) => 1_700_000_000_000 + sec * 1000
  const withLoad = (load: number, sec: number) => {
    const base = sample({ timestamp: t(sec) })
    return sample({
      timestamp: t(sec),
      cpu: { ...base.cpu, loads: Array.from({ length: 8 }, () => load / 100) },
    })
  }

  it('reports a confirmed local CPU load peak with its own timestamp', () => {
    const before = withLoad(20, 0)
    const peak = withLoad(86, 1)
    const after = withLoad(62, 2)
    const events = detectSampleEvents(after, {
      previous: peak,
      previous2: before,
      recentLoads: [20, 86],
    })
    const cpuPeak = events.find((event) => event.kind === 'cpu-peak')
    expect(cpuPeak).toBeDefined()
    expect(cpuPeak!.time).toBe(peak.timestamp)
    expect(cpuPeak!.detail).toContain('86%')
    expect(cpuPeak!.detail).toContain('20%')
  })

  it('does not report a peak while load is still rising or below 50%', () => {
    const rising = detectSampleEvents(withLoad(90, 2), {
      previous: withLoad(86, 1),
      previous2: withLoad(60, 0),
      recentLoads: [60, 86],
    })
    expect(rising.some((event) => event.kind === 'cpu-peak')).toBe(false)
    const low = detectSampleEvents(withLoad(10, 2), {
      previous: withLoad(30, 1),
      previous2: withLoad(15, 0),
      recentLoads: [15, 30],
    })
    expect(low.some((event) => event.kind === 'cpu-peak')).toBe(false)
  })

  it('uses the device-reported maximum for backlight events', () => {
    const off = sample({
      timestamp: t(1),
      display: {
        ...sample().display,
        screenOn: false,
        brightnessRaw: 0,
        brightnessPct: 0,
        brightnessMax: 4095,
      },
    })
    const on = sample({
      timestamp: t(2),
      display: {
        ...sample().display,
        screenOn: true,
        brightnessRaw: 4095,
        brightnessPct: 100,
        brightnessMax: 4095,
      },
    })
    const events = detectSampleEvents(on, {
      previous: off,
      previous2: undefined,
      recentLoads: [],
    })
    const screen = events.find((event) => event.kind === 'screen')
    expect(screen?.label).toBe('屏幕点亮')
    expect(screen?.detail).toContain('4095/4095')
    expect(backlightDetail(on)).toContain('4095/4095')
  })

  it('reports thermal and battery transitions with before/after detail', () => {
    const base = sample({ timestamp: t(1) })
    const next = sample({
      timestamp: t(2),
      thermal: { ...base.thermal, thermalStatus: 2, throttling: true },
      battery: { ...base.battery, state: 'charging', levelPct: 79 },
    })
    const events = detectSampleEvents(next, {
      previous: base,
      previous2: undefined,
      recentLoads: [],
    })
    const thermal = events.find((event) => event.kind === 'thermal')
    expect(thermal?.warning).toBe(true)
    expect(thermal?.detail).toContain('0')
    expect(thermal?.detail).toContain('2')
    expect(events.find((event) => event.kind === 'battery')?.detail).toContain('79%')
  })

  it('starts sampling with an online transport detail', () => {
    const event = startEvent(sample({ timestamp: t(5) }), 'USB')
    expect(event.kind).toBe('start')
    expect(event.time).toBe(t(5))
    expect(event.detail).toBe('USB 在线，开始性能数据采集')
  })

  it('explains missing readings by state', () => {
    const flags = {
      hasDevice: true,
      connected: true,
      unauthorized: false,
      hasSamples: true,
      failed: false,
    }
    expect(missingReason('error', 'thermal zones are not readable without root (permission denied)', flags)).toBe('权限不足')
    expect(missingReason('unsupported', 'no node', flags)).toBe('不支持')
    expect(missingReason('supported', '', flags)).toBe('无数据')
    expect(missingReason(undefined, '', { ...flags, connected: false })).toBe('设备离线')
    expect(missingReason(undefined, '', { ...flags, connected: false, unauthorized: true })).toBe('设备未授权')
    expect(missingReason(undefined, '', { ...flags, hasSamples: false })).toBe('等待采样')
    expect(missingReason(undefined, '', { ...flags, hasSamples: false, failed: true })).toBe('采样失败')
    expect(missingReason(undefined, '', { ...flags, hasDevice: false })).toBe('未连接设备')
  })
})

describe('log jump helpers', () => {
  it('parses entry timestamps from Date, number and string', () => {
    expect(entryTimestamp({ date: new Date(1000) })).toBe(1000)
    expect(entryTimestamp({ date: 2000 })).toBe(2000)
    expect(entryTimestamp({ date: '2026-12-18T08:00:00.000Z' })).toBe(
      Date.parse('2026-12-18T08:00:00.000Z'),
    )
    expect(entryTimestamp({ date: null })).toBeNull()
    expect(entryTimestamp({})).toBeNull()
  })

  it('finds the nearest buffered entry inside the tolerance window', () => {
    const entries = [
      { date: new Date(1000), message: 'a' },
      { date: new Date(4000), message: 'b' },
      { date: new Date(9000), message: 'c' },
    ]
    const hit = closestLogEntry(entries, 4300, 15_000)
    expect(hit?.entry.message).toBe('b')
    expect(hit?.time).toBe(4000)
    expect(hit?.distance).toBe(300)
    expect(closestLogEntry(entries, 60_000, 15_000)).toBeNull()
    expect(closestLogEntry([], 1000, 15_000)).toBeNull()
  })
})
