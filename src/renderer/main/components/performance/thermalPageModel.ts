import type { IDevice } from 'common/types'
import type { IMetricsSnapshot, IThermalZone } from 'common/metrics'
import {
  copy,
  cpuTemperature,
  finite,
  invalidZone,
  thermalZone,
} from './performanceModel'

export type ThermalSensorKey = 'cpu' | 'gpu' | 'battery' | 'skin'

export interface ThermalSensorReading {
  key: ThermalSensorKey
  value: number | null
  sensorName: string | null
  path: string | null
  source: string | null
  command: string | null
}

export interface ThermalNodeRow {
  id: string
  name: string
  current: number | null
  max: number | null
  average: number | null
  raw: number | null
  path: string | null
  command: string | null
  invalid: boolean
  zone: IThermalZone
}

const FAVORITES_KEY = 'aya.v2.thermalFavorites'

export function zoneId(zone: IThermalZone, source: string): string {
  if (typeof zone.index === 'number') return `sysfs:${zone.index}:${zone.name}`
  return `${source || 'hal'}:${zone.name}`
}

export function zonePath(
  zone: IThermalZone,
  source: string,
): string | null {
  if (source === 'sysfs' && typeof zone.index === 'number') {
    return `/sys/class/thermal/thermal_zone${zone.index}/temp`
  }
  return null
}

export function zoneCommand(
  zone: IThermalZone,
  source: string,
): string | null {
  const path = zonePath(zone, source)
  if (path) {
    const typePath = path.replace(/\/temp$/, '/type')
    return `cat ${typePath}; cat ${path}`
  }
  if (source === 'dumpsys_hal') return 'dumpsys thermalservice'
  return null
}

function usableZone(zone: IThermalZone | undefined): IThermalZone | null {
  if (!zone || invalidZone(zone) || !finite(zone.temperatureC)) return null
  return zone
}

function findZone(
  sample: IMetricsSnapshot,
  match: (name: string) => boolean,
): IThermalZone | null {
  const zones = sample.thermal?.zones ?? []
  return usableZone(zones.find((zone) => match(zone.name.toLowerCase())))
}

function sensorFromZone(
  key: ThermalSensorKey,
  sample: IMetricsSnapshot,
  zone: IThermalZone | null,
  fallbackValue: number | null,
  fallbackName: string | null,
  fallbackPath: string | null,
  fallbackSource: string | null,
  fallbackCommand: string | null,
): ThermalSensorReading {
  if (zone) {
    const source = sample.thermal.source || null
    return {
      key,
      value: zone.temperatureC,
      sensorName: zone.name,
      path: zonePath(zone, sample.thermal.source),
      source,
      command: zoneCommand(zone, sample.thermal.source),
    }
  }
  return {
    key,
    value: fallbackValue,
    sensorName: fallbackName,
    path: fallbackPath,
    source: fallbackSource,
    command: fallbackCommand,
  }
}

/** Map the four headline sensors from the current device's own readings. */
export function readThermalSensors(
  sample: IMetricsSnapshot | undefined,
): Record<ThermalSensorKey, ThermalSensorReading> {
  const empty = (key: ThermalSensorKey): ThermalSensorReading => ({
    key,
    value: null,
    sensorName: null,
    path: null,
    source: null,
    command: null,
  })
  if (!sample) {
    return {
      cpu: empty('cpu'),
      gpu: empty('gpu'),
      battery: empty('battery'),
      skin: empty('skin'),
    }
  }

  const cpuZone =
    findZone(sample, (name) => name === 'soc-thmzone') ||
    findZone(sample, (name) => name === 'cpu-thermal') ||
    findZone(sample, (name) => name === 'cpu') ||
    findZone(sample, (name) => name.startsWith('cpu')) ||
    findZone(sample, (name) => name.includes('mtktscpu'))
  const cpuValue = cpuTemperature(sample)
  const cpu = sensorFromZone(
    'cpu',
    sample,
    cpuZone,
    cpuValue,
    cpuValue !== null ? 'dumpsys thermalservice' : null,
    null,
    cpuValue !== null ? 'dumpsys_thermalservice' : sample.cpu.source || null,
    cpuValue !== null ? 'dumpsys thermalservice' : null,
  )
  if (cpuValue !== null) cpu.value = cpuValue

  const gpuZone = findZone(sample, (name) => name.includes('gpu'))
  const gpu = sensorFromZone(
    'gpu',
    sample,
    gpuZone,
    thermalZone(sample, 'GPU'),
    null,
    null,
    sample.thermal.source || null,
    null,
  )

  const batteryTemp = finite(sample.battery?.temperatureC)
    ? sample.battery.temperatureC
    : null
  const batteryZone = findZone(sample, (name) => name.includes('battery'))
  const batteryPath =
    sample.battery?.source === 'power_supply'
      ? '/sys/class/power_supply/battery/temp'
      : null
  const battery = sensorFromZone(
    'battery',
    sample,
    batteryTemp === null ? batteryZone : null,
    batteryTemp,
    batteryTemp !== null ? sample.battery.source || 'battery' : null,
    batteryTemp !== null ? batteryPath : null,
    batteryTemp !== null ? sample.battery.source || null : null,
    batteryTemp !== null
      ? batteryPath
        ? `cat ${batteryPath}`
        : 'dumpsys battery'
      : null,
  )
  if (batteryTemp !== null && batteryZone) {
    battery.sensorName = `${sample.battery.source || 'battery'} / ${batteryZone.name}`
  }

  const skinZone = findZone(sample, (name) => name.includes('skin'))
  const skin = sensorFromZone(
    'skin',
    sample,
    skinZone,
    null,
    null,
    null,
    sample.thermal.source || null,
    null,
  )

  return { cpu, gpu, battery, skin }
}

export function sensorValue(
  sample: IMetricsSnapshot,
  key: ThermalSensorKey,
): number | null {
  return readThermalSensors(sample)[key].value
}

export function summarizeZone(
  samples: IMetricsSnapshot[],
  id: string,
): { max: number | null; average: number | null } {
  let max: number | null = null
  let total = 0
  let count = 0
  for (const sample of samples) {
    const source = sample.thermal?.source || ''
    const zone = sample.thermal?.zones?.find(
      (item) => zoneId(item, source) === id,
    )
    if (!zone || invalidZone(zone) || !finite(zone.temperatureC)) continue
    max = max === null ? zone.temperatureC : Math.max(max, zone.temperatureC)
    total += zone.temperatureC
    count++
  }
  return { max, average: count ? total / count : null }
}

export function buildNodeRows(
  latest: IMetricsSnapshot | undefined,
  windowed: IMetricsSnapshot[],
): ThermalNodeRow[] {
  if (!latest?.thermal?.zones?.length) return []
  const source = latest.thermal.source || ''
  return latest.thermal.zones.map((zone) => {
    const id = zoneId(zone, source)
    const stats = summarizeZone(windowed, id)
    const invalid = invalidZone(zone)
    return {
      id,
      name: zone.name,
      current: invalid || !finite(zone.temperatureC) ? null : zone.temperatureC,
      max: stats.max,
      average: stats.average,
      raw: finite(zone.raw) ? zone.raw : null,
      path: zonePath(zone, source),
      command: zoneCommand(zone, source),
      invalid,
      zone,
    }
  })
}

export function readFavoriteIds(model: string): string[] {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as Record<string, string[]>
    return Array.isArray(parsed[model]) ? parsed[model] : []
  } catch {
    return []
  }
}

export function writeFavoriteIds(model: string, ids: string[]) {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY)
    const parsed = raw ? (JSON.parse(raw) as Record<string, string[]>) : {}
    parsed[model] = ids
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(parsed))
  } catch {
    /* ignore quota / private mode */
  }
}

export function deviceModelKey(device: IDevice | null): string {
  return (device?.name || device?.id || 'unknown').trim() || 'unknown'
}

export function thermalStatusLabel(level: number | null): string {
  if (level === null) return copy('thermalStatusUnknown')
  const keys = [
    'thermalStatusNone',
    'thermalStatusLight',
    'thermalStatusModerate',
    'thermalStatusSevere',
    'thermalStatusCritical',
    'thermalStatusEmergency',
    'thermalStatusShutdown',
  ]
  return copy(keys[level] || 'thermalStatusUnknown')
}

export function visiblePeak(
  samples: IMetricsSnapshot[],
  readers: Array<{
    label: string
    read: (sample: IMetricsSnapshot) => number | null
  }>,
): { time: number; value: number; label: string } | null {
  let peak: { time: number; value: number; label: string } | null = null
  for (const sample of samples) {
    for (const reader of readers) {
      const value = reader.read(sample)
      if (!finite(value)) continue
      if (!peak || value > peak.value) {
        peak = {
          time: sample.timestamp,
          value,
          label: `${value.toFixed(1)} °C`,
        }
      }
    }
  }
  return peak
}
