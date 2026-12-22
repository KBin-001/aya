import { useEffect, useMemo, useRef, useState } from 'react'
import type { IMetricsSnapshot } from 'common/metrics'
import Style from './Performance.module.scss'
import {
  clockMinutes,
  clockSeconds,
  finite,
  timeTicks,
} from './performanceModel'
import {
  currentMagnitudeA,
  defaultRangeName,
  formatCurrent,
  normalizeRange,
  toDisplayCurrent,
  type CurrentUnit,
  type RangeSlot,
  type ScreenMark,
  type TimeRange,
} from './batteryPageModel'

interface BatteryChartProps {
  samples: IMetricsSnapshot[]
  windowMs: number
  unit: CurrentUnit
  yMin: number
  yMax: number
  yTicks: number[]
  rangeA: TimeRange | null
  rangeB: TimeRange | null
  active: RangeSlot
  screenMarks: ScreenMark[]
  marks: number[]
  emptyText?: string | null
  hint?: string | null
  frozenNote?: string | null
  ariaLabel: string
  onActivate: (slot: RangeSlot) => void
  onChangeRange: (slot: RangeSlot, range: TimeRange) => void
  onRename: (slot: RangeSlot) => void
}

const MARGIN = { left: 64, right: 18, top: 22, bottom: 32 }
const HANDLE = 8

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function useElementSize<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const element = ref.current
    if (!element) return
    const measure = () => {
      const width = Math.round(element.clientWidth)
      const height = Math.round(element.clientHeight)
      setSize((previous) =>
        previous.width === width && previous.height === height
          ? previous
          : { width, height },
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, size] as const
}

export default function BatteryChart({
  samples,
  windowMs,
  unit,
  yMin,
  yMax,
  yTicks,
  rangeA,
  rangeB,
  active,
  screenMarks,
  marks,
  emptyText,
  hint,
  frozenNote,
  ariaLabel,
  onActivate,
  onChangeRange,
  onRename,
}: BatteryChartProps) {
  const [boxRef, size] = useElementSize<HTMLDivElement>()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const dragRef = useRef<{
    mode: 'create' | 'start' | 'end'
    slot: RangeSlot
    origin: number
  } | null>(null)
  const [draft, setDraft] = useState<{ start: number; end: number } | null>(
    null,
  )
  const { width, height } = size
  const plotWidth = Math.max(0, width - MARGIN.left - MARGIN.right)
  const plotHeight = Math.max(0, height - MARGIN.top - MARGIN.bottom)

  const visible = useMemo(() => {
    if (!samples.length) return []
    const end = samples[samples.length - 1].timestamp
    const start = end - windowMs
    return samples.filter(
      (sample) => sample.timestamp >= start && sample.timestamp <= end,
    )
  }, [samples, windowMs])

  const end = samples.length ? samples[samples.length - 1].timestamp : 0
  const start = end - windowMs
  const xTicks = useMemo(() => timeTicks(end, windowMs), [end, windowMs])
  const hasData = visible.some((sample) => finite(currentMagnitudeA(sample)))
  const lastPoint = [...visible]
    .reverse()
    .find((sample) => finite(currentMagnitudeA(sample)))

  const xOf = (time: number) =>
    MARGIN.left + ((time - start) / (end - start || 1)) * plotWidth

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || plotWidth <= 0 || plotHeight <= 0 || !end) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const ratio = window.devicePixelRatio || 1
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.clearRect(0, 0, width, height)

    const plotTop = MARGIN.top
    const plotBottom = MARGIN.top + plotHeight
    const plotRight = MARGIN.left + plotWidth
    const span = yMax - yMin || 1
    const y = (value: number) =>
      plotTop + ((yMax - clamp(value, yMin, yMax)) / span) * plotHeight
    const font =
      '"Segoe UI", "Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif'

    const paintRange = (
      range: TimeRange | null,
      fill: string,
      edge: string,
    ) => {
      if (!range) return
      const left = clamp(xOf(range.start), MARGIN.left, plotRight)
      const right = clamp(xOf(range.end), MARGIN.left, plotRight)
      if (right <= left) return
      ctx.fillStyle = fill
      ctx.fillRect(left, plotTop, right - left, plotHeight)
      ctx.strokeStyle = edge
      ctx.lineWidth = 1
      ctx.strokeRect(left + 0.5, plotTop + 0.5, right - left - 1, plotHeight - 1)
    }

    paintRange(rangeA, 'rgba(37, 99, 235, 0.12)', 'rgba(37, 99, 235, 0.35)')
    paintRange(rangeB, 'rgba(20, 184, 166, 0.14)', 'rgba(20, 184, 166, 0.4)')
    if (draft) {
      paintRange(
        { ...draft, name: '' },
        active === 'a' ? 'rgba(37, 99, 235, 0.16)' : 'rgba(20, 184, 166, 0.18)',
        active === 'a' ? '#2563EB' : '#14B8A6',
      )
    }

    ctx.lineWidth = 1
    ctx.font = `500 12px ${font}`
    ctx.textBaseline = 'middle'
    for (const tick of yTicks) {
      const row = Math.round(y(tick)) + 0.5
      ctx.strokeStyle = '#EAF0F6'
      ctx.beginPath()
      ctx.moveTo(MARGIN.left, row)
      ctx.lineTo(plotRight, row)
      ctx.stroke()
      ctx.fillStyle = '#667085'
      ctx.textAlign = 'right'
      ctx.fillText(
        unit === 'mA' ? `${Math.round(tick)} mA` : `${tick} A`,
        MARGIN.left - 10,
        row,
      )
    }

    ctx.textBaseline = 'middle'
    for (const tick of xTicks) {
      if (tick.value < start - 1 || tick.value > end + 1) continue
      const column = Math.round(xOf(tick.value)) + 0.5
      ctx.strokeStyle = '#EDF2F7'
      ctx.beginPath()
      ctx.moveTo(column, plotTop)
      ctx.lineTo(column, plotBottom)
      ctx.stroke()
      ctx.fillStyle = '#667085'
      ctx.textAlign = 'center'
      ctx.fillText(
        tick.label || clockMinutes(tick.value),
        clamp(column, MARGIN.left + 20, plotRight - 20),
        plotBottom + 17,
      )
    }

    for (const mark of marks) {
      if (mark < start || mark > end) continue
      const column = Math.round(xOf(mark)) + 0.5
      ctx.save()
      ctx.strokeStyle = 'rgba(139, 92, 246, 0.55)'
      ctx.setLineDash([3, 4])
      ctx.beginPath()
      ctx.moveTo(column, plotTop)
      ctx.lineTo(column, plotBottom)
      ctx.stroke()
      ctx.restore()
    }

    for (const mark of screenMarks) {
      if (mark.time < start || mark.time > end) continue
      const column = Math.round(xOf(mark.time)) + 0.5
      ctx.save()
      ctx.strokeStyle = '#94A3B8'
      ctx.setLineDash([4, 4])
      ctx.beginPath()
      ctx.moveTo(column, plotTop)
      ctx.lineTo(column, plotBottom)
      ctx.stroke()
      ctx.restore()
    }

    ctx.save()
    ctx.beginPath()
    ctx.rect(MARGIN.left, plotTop - 6, plotWidth, plotHeight + 12)
    ctx.clip()
    let segment: { x: number; y: number }[] = []
    const paint = () => {
      if (!segment.length) return
      if (segment.length === 1) {
        ctx.fillStyle = '#2563EB'
        ctx.beginPath()
        ctx.arc(segment[0].x, segment[0].y, 2.5, 0, Math.PI * 2)
        ctx.fill()
        segment = []
        return
      }
      const first = segment[0]
      const last = segment[segment.length - 1]
      const gradient = ctx.createLinearGradient(0, plotTop, 0, plotBottom)
      gradient.addColorStop(0, 'rgba(37, 99, 235, 0.16)')
      gradient.addColorStop(1, 'rgba(37, 99, 235, 0.02)')
      ctx.fillStyle = gradient
      ctx.beginPath()
      ctx.moveTo(first.x, plotBottom)
      for (const point of segment) ctx.lineTo(point.x, point.y)
      ctx.lineTo(last.x, plotBottom)
      ctx.closePath()
      ctx.fill()
      ctx.strokeStyle = '#2563EB'
      ctx.lineWidth = 2
      ctx.lineJoin = 'round'
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(segment[0].x, segment[0].y)
      for (const point of segment.slice(1)) ctx.lineTo(point.x, point.y)
      ctx.stroke()
      segment = []
    }
    for (const sample of visible) {
      const value = currentMagnitudeA(sample)
      if (finite(value)) {
        segment.push({
          x: xOf(sample.timestamp),
          y: y(toDisplayCurrent(value, unit)),
        })
      } else {
        paint()
      }
    }
    paint()
    ctx.restore()

    if (lastPoint) {
      const value = currentMagnitudeA(lastPoint)
      if (finite(value)) {
        const px = xOf(lastPoint.timestamp)
        const py = y(toDisplayCurrent(value, unit))
        ctx.fillStyle = '#2563EB'
        ctx.beginPath()
        ctx.arc(px, py, 3.5, 0, Math.PI * 2)
        ctx.fill()
      }
    }
  }, [
    width,
    height,
    plotWidth,
    plotHeight,
    end,
    start,
    windowMs,
    visible,
    unit,
    yMin,
    yMax,
    yTicks,
    xTicks,
    rangeA,
    rangeB,
    draft,
    active,
    screenMarks,
    marks,
    lastPoint,
  ])

  function timeAt(clientX: number): number | null {
    if (!visible.length || plotWidth <= 0) return null
    const bounds = boxRef.current?.getBoundingClientRect()
    if (!bounds) return null
    const px = clientX - bounds.left
    const ratio = clamp((px - MARGIN.left) / plotWidth, 0, 1)
    return start + ratio * (end - start)
  }

  function hitSlot(time: number): RangeSlot | null {
    const inRange = (range: TimeRange | null) =>
      !!range && time >= range.start && time <= range.end
    if (active === 'b' && inRange(rangeB)) return 'b'
    if (active === 'a' && inRange(rangeA)) return 'a'
    if (inRange(rangeB)) return 'b'
    if (inRange(rangeA)) return 'a'
    return null
  }

  function hitHandle(
    time: number,
    range: TimeRange | null,
  ): 'start' | 'end' | null {
    if (!range || plotWidth <= 0) return null
    const slop = ((HANDLE + 2) / plotWidth) * (end - start)
    if (Math.abs(time - range.start) <= slop) return 'start'
    if (Math.abs(time - range.end) <= slop) return 'end'
    return null
  }

  function nextSlot(): RangeSlot {
    if (!rangeA) return 'a'
    if (!rangeB) return 'b'
    return active
  }

  const lastValue = lastPoint ? currentMagnitudeA(lastPoint) : null
  const lastX = lastPoint ? xOf(lastPoint.timestamp) : 0
  const lastY =
    lastPoint && finite(lastValue)
      ? MARGIN.top +
        ((yMax - clamp(toDisplayCurrent(lastValue, unit), yMin, yMax)) /
          (yMax - yMin || 1)) *
          plotHeight
      : 0

  function overlayStyle(range: TimeRange | null) {
    if (!range || plotWidth <= 0) return null
    const left = clamp(xOf(range.start), MARGIN.left, MARGIN.left + plotWidth)
    const right = clamp(xOf(range.end), MARGIN.left, MARGIN.left + plotWidth)
    if (right - left < 8) return null
    return { left, width: right - left }
  }

  return (
    <div
      ref={boxRef}
      className={Style.chartBox}
      style={{ cursor: hasData ? 'crosshair' : 'default' }}
      data-testid="battery-canvas"
      data-range-a={rangeA ? `${rangeA.start}-${rangeA.end}` : ''}
      data-range-b={rangeB ? `${rangeB.start}-${rangeB.end}` : ''}
    >
      <canvas ref={canvasRef} className={Style.chartCanvas} aria-hidden="true" />
      <div className={Style.chartA11y} role="img" aria-label={ariaLabel} />
      {frozenNote && (
        <span className={Style.frozenNote} data-testid="battery-canvas-frozen">
          {frozenNote}
        </span>
      )}
      {emptyText && (
        <div className={Style.chartOverlay}>
          <span>{emptyText}</span>
          {hint && <small>{hint}</small>}
        </div>
      )}
      {(['a', 'b'] as RangeSlot[]).map((slot) => {
        const range = slot === 'a' ? rangeA : rangeB
        const box = overlayStyle(range)
        if (!range || !box) return null
        return (
          <button
            type="button"
            key={slot}
            className={Style.batteryRangeLabel}
            data-slot={slot}
            data-active={active === slot || undefined}
            data-testid={`battery-range-${slot}`}
            style={{ left: box.left + box.width / 2 }}
            onClick={() => onActivate(slot)}
            onDoubleClick={() => onRename(slot)}
            title={`${range.name} ${clockSeconds(range.start)} – ${clockSeconds(range.end)}`}
          >
            {slot.toUpperCase()} {range.name}
          </button>
        )
      })}
      {screenMarks
        .filter((mark) => mark.time >= start && mark.time <= end)
        .map((mark) => (
          <span
            key={`${mark.time}-${mark.label}`}
            className={Style.batteryScreenMark}
            style={{ left: xOf(mark.time) }}
          >
            {mark.label}
          </span>
        ))}
      {finite(lastValue) && lastPoint && plotWidth > 0 && (
        <span
          className={Style.batteryLastValue}
          style={{
            left: clamp(lastX + 8, MARGIN.left, MARGIN.left + plotWidth - 56),
            top: clamp(lastY - 10, MARGIN.top, MARGIN.top + plotHeight - 16),
          }}
        >
          {formatCurrent(lastValue, unit)}
        </span>
      )}
      <div
        className={Style.chartHit}
        onPointerDown={(event) => {
          if (!hasData) return
          const time = timeAt(event.clientX)
          if (time === null) return
          try {
            event.currentTarget.setPointerCapture(event.pointerId)
          } catch {
            /* capture is optional; drag still tracks on the hit layer */
          }
          const handleA = hitHandle(time, rangeA)
          const handleB = hitHandle(time, rangeB)
          if (handleA && rangeA) {
            onActivate('a')
            dragRef.current = { mode: handleA, slot: 'a', origin: time }
            return
          }
          if (handleB && rangeB) {
            onActivate('b')
            dragRef.current = { mode: handleB, slot: 'b', origin: time }
            return
          }
          const slot = hitSlot(time)
          if (slot) onActivate(slot)
          const creating = nextSlot()
          dragRef.current = { mode: 'create', slot: creating, origin: time }
          setDraft({ start: time, end: time })
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current
          if (!drag) return
          const time = timeAt(event.clientX)
          if (time === null) return
          if (drag.mode === 'create') {
            setDraft(normalizeRange(drag.origin, time))
            return
          }
          const current = drag.slot === 'a' ? rangeA : rangeB
          if (!current) return
          const next =
            drag.mode === 'start'
              ? { ...current, start: Math.min(time, current.end) }
              : { ...current, end: Math.max(time, current.start) }
          onChangeRange(drag.slot, next)
        }}
        onPointerUp={(event) => {
          const drag = dragRef.current
          dragRef.current = null
          if (!drag) return
          const time = timeAt(event.clientX)
          if (drag.mode === 'create' && time !== null) {
            const next = normalizeRange(drag.origin, time)
            setDraft(null)
            if (next.end - next.start < 400) return
            const previous = drag.slot === 'a' ? rangeA : rangeB
            onChangeRange(drag.slot, {
              start: next.start,
              end: next.end,
              name: previous?.name || defaultRangeName(drag.slot),
            })
            onActivate(drag.slot)
            return
          }
          setDraft(null)
        }}
        onPointerCancel={() => {
          dragRef.current = null
          setDraft(null)
        }}
      />
    </div>
  )
}
