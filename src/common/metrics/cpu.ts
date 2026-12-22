import each from 'licia/each'
import trim from 'licia/trim'
import toNum from 'licia/toNum'
import startWith from 'licia/startWith'
import { fail, ok, ParseResult } from './result'

export interface ICpuTimes {
  user: number
  nice: number
  sys: number
  idle: number
  iowait: number
  irq: number
  softirq: number
}

export interface ICpuReading {
  times: ICpuTimes
  /** Current frequency in MHz. Absent when no frequency could be read. */
  speed?: number
  /**
   * Whether the kernel currently reports this core as online.
   * Absent when the `online` node could not be read.
   */
  online?: boolean
}

/**
 * Busy share of the ticks between two samples of the same core, in 0..1.
 *
 * Busy is everything except idle: user, nice, sys, irq, iowait and softirq all
 * count as work. The formula is the one the app has always used, so the charts
 * keep reading the same numbers.
 */
export function cpuLoadBetween(prev: ICpuTimes, next: ICpuTimes): number {
  const busyOf = (times: ICpuTimes) =>
    times.user +
    times.sys +
    times.nice +
    times.irq +
    times.iowait +
    times.softirq

  const prevLoad = busyOf(prev)
  const prevTick = prevLoad + prev.idle
  const load = busyOf(next)
  const tick = load + next.idle

  return (load - prevLoad) / (tick - prevTick)
}

/** `cpuN` label plus the seven tick counters the load formula reads. */
const MIN_CPU_ROW_PARTS = 8

/**
 * Parse `/proc/stat` into one reading per core, times only.
 *
 * The device-wide `cpu` row is skipped: the panel charts per core, and mixing
 * the aggregate into that list would double count every tick. A row too short
 * to carry all seven counters is dropped rather than filled with zeroes, so a
 * truncated line cannot quietly report a busy core as idle.
 */
export function parseCpuStat(statText: string): ParseResult<ICpuReading[]> {
  const cpus: ICpuReading[] = []

  each(statText.split('\n'), (line) => {
    line = trim(line)
    if (!startWith(line, 'cpu')) {
      return
    }

    const parts = line.split(/\s+/)
    if (parts[0] === 'cpu' || parts.length < MIN_CPU_ROW_PARTS) {
      return
    }

    cpus.push({
      times: {
        user: toNum(parts[1]),
        nice: toNum(parts[2]),
        sys: toNum(parts[3]),
        idle: toNum(parts[4]),
        iowait: toNum(parts[5]),
        irq: toNum(parts[6]),
        softirq: toNum(parts[7]),
      },
    })
  })

  if (!cpus.length) {
    return fail('no cpu rows found in /proc/stat')
  }

  return ok(cpus)
}

/**
 * Turn one raw `scaling_cur_freq` read (kHz) into MHz.
 * An empty or non-positive read is absent rather than zero hertz.
 */
export function parseCpuFrequencyMhz(reading: string): number | null {
  reading = trim(reading)
  if (!reading) return null
  const khz = toNum(reading)
  if (!Number.isFinite(khz) || khz < 0) return null
  return Math.floor(khz / 1000)
}

/**
 * Turn the raw `scaling_cur_freq` reads (kHz) into MHz.
 *
 * A read that came back empty is dropped: that core is offline or unreadable.
 * If none of them produced a number the whole read failed, which the caller
 * reports as "no frequency for this device" rather than as zero hertz.
 *
 * Callers that attach frequencies to cores must use `parseCpuFrequencySlots`
 * so an empty read stays on its own core.
 */
export function parseCpuFrequencies(
  frequencyReadings: string[],
): ParseResult<number[]> {
  const speeds: number[] = []

  each(frequencyReadings, (reading) => {
    const mhz = parseCpuFrequencyMhz(reading)
    if (mhz === null) {
      return
    }
    speeds.push(mhz)
  })

  if (!speeds.length) {
    return fail('no core reported a readable scaling_cur_freq')
  }

  return ok(speeds)
}

/**
 * Per-core frequencies aligned with the original read order.
 * An unreadable core stays `null` so later cores keep their own values.
 */
export function parseCpuFrequencySlots(
  frequencyReadings: string[],
): Array<number | null> {
  return frequencyReadings.map((reading) => parseCpuFrequencyMhz(reading))
}

/**
 * Kernel `cpuN/online` flag. `0` is offline, `1` is online.
 * A missing node (common for cpu0 on some boards) is unknown, not offline.
 */
export function parseCpuOnline(reading: string): boolean | null {
  const value = trim(reading)
  if (value === '0') return false
  if (value === '1') return true
  return null
}

/**
 * Attach frequencies to cores, position by position.
 *
 * Each slot belongs to the core at the same index. A missing frequency stays
 * absent on that core; later cores keep the values that were read for them.
 */
export function attachCpuSpeeds(
  cpus: ICpuReading[],
  speedsMhz: Array<number | null | undefined>,
): ICpuReading[] {
  return cpus.map((cpu, idx) => {
    const speed = speedsMhz[idx]
    if (typeof speed === 'number' && Number.isFinite(speed)) {
      return { ...cpu, speed }
    }
    const next = { ...cpu }
    delete next.speed
    return next
  })
}
