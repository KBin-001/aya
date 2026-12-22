import { useEffect, useMemo, useRef, useState } from 'react'
import type { IMetricsSnapshot } from 'common/metrics'
import Style from './Performance.module.scss'
import {
  clockMinutes,
  finite,
  nearestSample,
  timeTicks,
} from './performanceModel'

interface FrequencyChartProps {
  samples: IMetricsSnapshot[]
  windowMs: number
  read: (sample: IMetricsSnapshot) => number | null
  ticks: number[]
  color: string
  fill: string
  cursorTime: number | null
  marks: number[]
  emptyText?: string | null
  hint?: string | null
  frozenNote?: string | null
  ariaLabel: string
  testId: string
  onHover: (time: number | null) => void
  formatYTick?: (value: number) => string
}

const MARGIN = { left: 72, right: 16, top: 16, bottom: 32 }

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

export default function FrequencyChart({
  samples,
  windowMs,
  read,
  ticks,
  color,
  fill,
  cursorTime,
  marks,
  emptyText,
  hint,
  frozenNote,
  ariaLabel,
  testId,
  onHover,
  formatYTick = (value) => `${Math.round(value)} MHz`,
}: FrequencyChartProps) {
  const [boxRef, size] = useElementSize<HTMLDivElement>()
  const canvasRef = useRef<HTMLCanvasElement>(null)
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
  const yTicks = ticks.length ? ticks : [0]
  const yMin = yTicks[0] ?? 0
  const yMax = yTicks[yTicks.length - 1] ?? 1
  const xTicks = useMemo(() => timeTicks(end, windowMs), [end, windowMs])
  const hasData = visible.some((sample) => finite(read(sample)))
  const cursorSample =
    cursorTime === null || !visible.length
      ? null
      : nearestSample(visible, cursorTime)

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
    const x = (time: number) =>
      MARGIN.left + ((time - start) / (end - start || 1)) * plotWidth
    const y = (value: number) =>
      plotTop + ((yMax - clamp(value, yMin, yMax)) / span) * plotHeight
    const font =
      '"Segoe UI", "Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif'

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
      ctx.fillText(formatYTick(tick), MARGIN.left - 8, row)
    }

    for (const tick of xTicks) {
      if (tick.value < start - 1 || tick.value > end + 1) continue
      const column = Math.round(x(tick.value)) + 0.5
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
      const column = Math.round(x(mark)) + 0.5
      ctx.save()
      ctx.strokeStyle = 'rgba(139, 92, 246, 0.55)'
      ctx.setLineDash([3, 4])
      ctx.beginPath()
      ctx.moveTo(column, plotTop)
      ctx.lineTo(column, plotBottom)
      ctx.stroke()
      ctx.restore()
    }

    ctx.save()
    ctx.beginPath()
    ctx.rect(MARGIN.left, plotTop - 4, plotWidth, plotHeight + 8)
    ctx.clip()
    let segment: { x: number; y: number }[] = []
    const paint = () => {
      if (!segment.length) return
      ctx.beginPath()
      ctx.moveTo(segment[0].x, plotBottom)
      ctx.lineTo(segment[0].x, segment[0].y)
      for (let i = 1; i < segment.length; i++) {
        ctx.lineTo(segment[i].x, segment[i - 1].y)
        ctx.lineTo(segment[i].x, segment[i].y)
      }
      ctx.lineTo(segment[segment.length - 1].x, plotBottom)
      ctx.closePath()
      ctx.fillStyle = fill
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(segment[0].x, segment[0].y)
      for (let i = 1; i < segment.length; i++) {
        ctx.lineTo(segment[i].x, segment[i - 1].y)
        ctx.lineTo(segment[i].x, segment[i].y)
      }
      ctx.strokeStyle = color
      ctx.lineWidth = 2
      ctx.lineJoin = 'miter'
      ctx.stroke()
      segment = []
    }
    for (const sample of visible) {
      const value = read(sample)
      if (finite(value)) {
        segment.push({ x: x(sample.timestamp), y: y(value) })
      } else {
        paint()
      }
    }
    paint()
    ctx.restore()

    if (cursorSample) {
      const column = Math.round(x(cursorSample.timestamp)) + 0.5
      ctx.save()
      ctx.strokeStyle = '#94A3B8'
      ctx.setLineDash([4, 4])
      ctx.beginPath()
      ctx.moveTo(column, plotTop)
      ctx.lineTo(column, plotBottom)
      ctx.stroke()
      ctx.restore()
      const value = read(cursorSample)
      if (finite(value)) {
        ctx.fillStyle = '#FFFFFF'
        ctx.beginPath()
        ctx.arc(column, y(value), 5, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.arc(column, y(value), 3.5, 0, Math.PI * 2)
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
    visible,
    read,
    yTicks,
    yMin,
    yMax,
    xTicks,
    marks,
    cursorSample,
    color,
    fill,
    formatYTick,
  ])

  function sampleAt(clientX: number): IMetricsSnapshot | null {
    if (!visible.length || plotWidth <= 0) return null
    const bounds = boxRef.current?.getBoundingClientRect()
    if (!bounds) return null
    const px = clientX - bounds.left
    const ratio = clamp((px - MARGIN.left) / plotWidth, 0, 1)
    return nearestSample(visible, start + ratio * (end - start))
  }

  return (
    <div
      ref={boxRef}
      className={Style.chartBox}
      data-testid={testId}
      data-cursor-time={cursorSample ? cursorSample.timestamp : ''}
    >
      <canvas ref={canvasRef} className={Style.chartCanvas} aria-hidden="true" />
      <div className={Style.chartA11y} role="img" aria-label={ariaLabel} />
      {frozenNote && <span className={Style.frozenNote}>{frozenNote}</span>}
      {emptyText && (
        <div className={Style.chartOverlay}>
          <span>{emptyText}</span>
          {hint && <small>{hint}</small>}
        </div>
      )}
      <div
        className={Style.chartHit}
        onPointerMove={(event) => {
          if (!hasData) return
          const sample = sampleAt(event.clientX)
          onHover(sample ? sample.timestamp : null)
        }}
        onPointerLeave={() => onHover(null)}
      />
    </div>
  )
}

export function StepSparkline({
  samples,
  read,
  color,
  label,
}: {
  samples: IMetricsSnapshot[]
  read: (sample: IMetricsSnapshot) => number | null
  color: string
  label: string
}) {
  const values = samples
    .map((sample) => ({ time: sample.timestamp, value: read(sample) }))
    .filter((item): item is { time: number; value: number } => finite(item.value))
  if (values.length < 2) return null
  const first = values[0].time
  const last = values[values.length - 1].time
  const min = Math.min(...values.map((item) => item.value))
  const max = Math.max(...values.map((item) => item.value))
  const span = max - min || 1
  const width = 96
  const height = 36
  const x = (time: number) =>
    last === first ? width / 2 : 3 + ((time - first) / (last - first)) * (width - 6)
  const y = (value: number) => 3 + ((max - value) / span) * (height - 6)
  let d = `M${x(values[0].time).toFixed(2)},${y(values[0].value).toFixed(2)}`
  for (let i = 1; i < values.length; i++) {
    d += ` L${x(values[i].time).toFixed(2)},${y(values[i - 1].value).toFixed(2)}`
    d += ` L${x(values[i].time).toFixed(2)},${y(values[i].value).toFixed(2)}`
  }
  return (
    <svg
      className={Style.sparkline}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
    >
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={1.8}
        strokeLinejoin="miter"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
