import { action, makeObservable, observable } from 'mobx'
import type { LogSource } from './logSession'

/** Pending "view logs at this event time" request from the performance page. */
export interface LogJumpTarget {
  token: number
  deviceId: string
  time: number
  label: string
}

/** Log page filters as they were before an event jump changed them. */
export interface LogFilterSnapshot {
  source: LogSource
  kernelKeyword: string
  priority: number
  package?: string
  tag?: string
  paused: boolean
  softWrap: boolean
  follow: boolean
}

class LogJumpStore {
  target: LogJumpTarget | null = null
  private seq = 0

  constructor() {
    makeObservable(this, {
      target: observable,
      request: action,
      clear: action,
    })
  }

  request(input: Omit<LogJumpTarget, 'token'>) {
    this.target = { ...input, token: ++this.seq }
  }

  clear() {
    this.target = null
  }
}

export default new LogJumpStore()

/** Timestamp of a log entry as milliseconds; null when it has no usable date. */
export function entryTimestamp(entry: any): number | null {
  const value = entry?.date
  if (value instanceof Date) {
    const time = value.getTime()
    return Number.isFinite(time) ? time : null
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') {
    const time = Date.parse(value)
    return Number.isFinite(time) ? time : null
  }
  return null
}

export interface ClosestLogEntry<T> {
  entry: T
  time: number
  distance: number
}

/**
 * Nearest buffered log entry to a target time, within tolerance. Works on the
 * raw history so the caller can decide whether filters hide the row.
 */
export function closestLogEntry<T extends Record<string, any>>(
  entries: T[],
  targetTime: number,
  toleranceMs: number,
): ClosestLogEntry<T> | null {
  let best: ClosestLogEntry<T> | null = null
  for (const entry of entries) {
    const time = entryTimestamp(entry)
    if (time === null) continue
    const distance = Math.abs(time - targetTime)
    if (distance <= toleranceMs && (!best || distance < best.distance)) {
      best = { entry, time, distance }
    }
  }
  return best
}
