import type { IFreqResidency, IMetricsSnapshot } from 'common/metrics'
import { copy, finite } from './performanceModel'

export type FreqDomain = 'ddr' | 'gpu'
export type ResidencySort = 'freq' | 'dwell'
export type ResidencySource = 'platform' | 'sample'

export interface ResidencyRow {
  mhz: number
  dwellMs: number
  sharePct: number
  current: boolean
}

export interface ResidencyTable {
  rows: ResidencyRow[]
  effectiveMs: number
  source: ResidencySource
  reset: boolean
}

export function ddrFrequency(sample: IMetricsSnapshot | undefined): number | null {
  const value = sample?.ddr?.frequencyMhz
  return finite(value) ? value : null
}

export function gpuFrequency(sample: IMetricsSnapshot | undefined): number | null {
  const value = sample?.gpu?.frequencyMhz
  return finite(value) ? value : null
}

export function gpuLoad(sample: IMetricsSnapshot | undefined): number | null {
  const value = sample?.gpu?.loadPct
  return finite(value) ? value : null
}

export function formatMhz(value: number | null): string {
  return finite(value) ? `${Math.round(value)} MHz` : '—'
}

export function formatDwell(ms: number): string {
  const seconds = ms / 1000
  if (seconds >= 10 || Number.isInteger(seconds)) {
    return `${Math.round(seconds)} s`
  }
  return `${seconds.toFixed(1)} s`
}

export function formatShare(pct: number): string {
  const rounded = Math.round(pct * 10) / 10
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}%`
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
  return Math.max(intervalMs * 2.5, median * 2.5, median + intervalMs)
}

function readFreq(sample: IMetricsSnapshot, domain: FreqDomain): number | null {
  return domain === 'ddr' ? ddrFrequency(sample) : gpuFrequency(sample)
}

function readCounters(
  sample: IMetricsSnapshot,
  domain: FreqDomain,
): IFreqResidency[] | null {
  const rows = domain === 'ddr' ? sample.ddr?.residencyMs : sample.gpu?.residencyMs
  return rows && rows.length ? rows : null
}

function counterMap(rows: IFreqResidency[]): Map<number, number> {
  return new Map(rows.map((row) => [row.mhz, row.timeMs]))
}

function countersReset(
  previous: Map<number, number>,
  next: Map<number, number>,
): boolean {
  for (const [mhz, timeMs] of previous) {
    const later = next.get(mhz)
    if (later !== undefined && later < timeMs) return true
  }
  return false
}

function rowsFromDwell(
  dwell: Map<number, number>,
  effectiveMs: number,
  currentMhz: number | null,
  sort: ResidencySort,
): ResidencyRow[] {
  const rows = [...dwell.entries()]
    .filter(([, dwellMs]) => dwellMs > 0)
    .map(([mhz, dwellMs]) => ({
      mhz,
      dwellMs,
      sharePct: effectiveMs > 0 ? (dwellMs / effectiveMs) * 100 : 0,
      current: currentMhz !== null && mhz === currentMhz,
    }))
  rows.sort((left, right) =>
    sort === 'dwell' ? right.dwellMs - left.dwellMs : left.mhz - right.mhz,
  )
  return rows
}

function sampleResidency(
  samples: IMetricsSnapshot[],
  domain: FreqDomain,
  intervalMs: number,
  currentMhz: number | null,
  sort: ResidencySort,
  reset: boolean,
): ResidencyTable {
  const dwell = new Map<number, number>()
  let effectiveMs = 0
  const limit = gapLimitMs(samples, intervalMs)
  for (let i = 0; i < samples.length - 1; i++) {
    const current = samples[i]
    const next = samples[i + 1]
    const dt = next.timestamp - current.timestamp
    if (dt <= 0 || dt > limit) continue
    const freq = readFreq(current, domain)
    const nextFreq = readFreq(next, domain)
    if (freq === null || nextFreq === null) continue
    dwell.set(freq, (dwell.get(freq) || 0) + dt)
    effectiveMs += dt
  }
  return {
    rows: rowsFromDwell(dwell, effectiveMs, currentMhz, sort),
    effectiveMs,
    source: 'sample',
    reset,
  }
}

function platformResidency(
  samples: IMetricsSnapshot[],
  domain: FreqDomain,
  currentMhz: number | null,
  sort: ResidencySort,
): ResidencyTable | null {
  const withCounters = samples.filter((sample) => readCounters(sample, domain))
  if (withCounters.length < 2) return null

  const dwell = new Map<number, number>()
  let reset = false
  let previous = counterMap(readCounters(withCounters[0], domain)!)
  for (let i = 1; i < withCounters.length; i++) {
    const next = counterMap(readCounters(withCounters[i], domain)!)
    if (countersReset(previous, next)) {
      reset = true
      previous = next
      continue
    }
    for (const [mhz, timeMs] of next) {
      const before = previous.get(mhz) ?? 0
      const delta = timeMs - before
      if (delta > 0) dwell.set(mhz, (dwell.get(mhz) || 0) + delta)
    }
    previous = next
  }

  const effectiveMs = [...dwell.values()].reduce((total, value) => total + value, 0)
  if (effectiveMs <= 0) return null
  return {
    rows: rowsFromDwell(dwell, effectiveMs, currentMhz, sort),
    effectiveMs,
    source: 'platform',
    reset,
  }
}

/**
 * Prefer platform time-in-state deltas. A counter reset is detected and the
 * post-reset span is kept; if the platform table is missing, dwell is estimated
 * from adjacent valid samples and long gaps are left out.
 */
export function buildResidency(
  samples: IMetricsSnapshot[],
  domain: FreqDomain,
  intervalMs: number,
  sort: ResidencySort,
): ResidencyTable {
  const latest = samples.length ? samples[samples.length - 1] : undefined
  const currentMhz = readFreq(latest ?? ({} as IMetricsSnapshot), domain)
  const platform = platformResidency(samples, domain, currentMhz, sort)
  if (platform) return platform
  return sampleResidency(samples, domain, intervalMs, currentMhz, sort, false)
}

export function shareTotal(table: ResidencyTable): number {
  return table.rows.reduce((total, row) => total + row.sharePct, 0)
}

export function frequencyTicks(
  samples: IMetricsSnapshot[],
  domain: FreqDomain,
): number[] {
  const values = new Set<number>()
  for (const sample of samples) {
    const available =
      domain === 'ddr' ? sample.ddr?.availableMhz : sample.gpu?.availableMhz
    for (const mhz of available || []) {
      if (finite(mhz)) values.add(mhz)
    }
    const current = readFreq(sample, domain)
    if (current !== null) values.add(current)
  }
  return [...values].sort((a, b) => a - b)
}

export function residencyNote(table: ResidencyTable): string | null {
  if (!table.rows.length) return null
  if (table.source === 'sample') return copy('freqSampleEstimate')
  if (table.reset) return copy('freqCounterReset')
  return copy('freqPlatformCounters')
}
