import { useEffect, useMemo, useRef, useState } from 'react'
import type { IMetricsSnapshot } from 'common/metrics'
import Style from './Performance.module.scss'
import {
  AxisTick,
  clockSeconds,
  finite,
  nearestSample,
  timeTicks,
} from './performanceModel'

export interface ChartSeries {
  key: string
  label: string
  color: string
  value: (sample: IMetricsSnapshot) => number | null | undefined
  fill?: boolean
}

interface OverviewChartProps {
  /** Samples already trimmed to the selected window (latest last). */
  samples: IMetricsSnapshot[]
  windowMs: number
  series: ChartSeries[]
  yMin: number
  yMax: number
  yTicks: number[]
  formatYTick: (value: number) => string
  formatValue: (value: number) => string
  cursorTime: number | null
  marks: number[]
  onHover: (time: number | null) => void
  onPin: (time: number) => void
  emptyText?: string | null
  ariaLabel: string
  testId?: string
  frozenNote?: string | null
  hint?: string | null
  peak?: { time: number; value: number; label: string } | null
}

const MARGIN = { left: 56, right: 14, top: 14, bottom: 32 }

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

export default function OverviewChart({
  samples,
  windowMs,
  series,
  yMin,
  yMax,
  yTicks,
  formatYTick,
  formatValue,
  cursorTime,
  marks,
  onHover,
  onPin,
  emptyText,
  ariaLabel,
  testId,
  frozenNote,
  hint,
  peak,
}: OverviewChartProps) {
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
  const xTicks: AxisTick[] = useMemo(
    () => timeTicks(end, windowMs),
    [end, windowMs],
  )
  const cursorSample =
    cursorTime === null || !visible.length
      ? null
      : nearestSample(visible, cursorTime)

  const hasData = useMemo(
    () =>
      visible.some((sample) =>
        series.some(({ value }) => finite(value(sample))),
      ),
    [visible, series],
  )

  // ---- canvas painting -------------------------------------------------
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

    // Grid lines + y labels.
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
      ctx.fillText(formatYTick(tick), MARGIN.left - 10, row)
    }

    // Vertical grid + x labels. The label under the active cursor is replaced
    // by the time pill overlay, so hide colliding labels instead of letting
    // them peek out from behind it.
    const cursorColumn = cursorSample
      ? Math.round(x(cursorSample.timestamp)) + 0.5
      : null
    ctx.textBaseline = 'middle'
    for (const tick of xTicks) {
      if (tick.value < start - 1 || tick.value > end + 1) continue
      const column = Math.round(x(tick.value)) + 0.5
      ctx.strokeStyle = '#EDF2F7'
      ctx.beginPath()
      ctx.moveTo(column, plotTop)
      ctx.lineTo(column, plotBottom)
      ctx.stroke()
      if (cursorColumn !== null && Math.abs(column - cursorColumn) < 34) {
        continue
      }
      ctx.fillStyle = '#667085'
      ctx.textAlign = 'center'
      const labelX = clamp(column, MARGIN.left + 20, plotRight - 20)
      ctx.fillText(tick.label, labelX, plotBottom + 17)
    }

    // Manual marks.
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
      ctx.fillStyle = '#8B5CF6'
      ctx.beginPath()
      ctx.arc(column, plotTop - 4, 3, 0, Math.PI * 2)
      ctx.fill()
    }

    // Series lines and optional area fill.
    ctx.save()
    ctx.beginPath()
    ctx.rect(MARGIN.left, plotTop - 6, plotWidth, plotHeight + 12)
    ctx.clip()
    for (const item of series) {
      let segment: { x: number; y: number }[] = []
      const paint = () => {
        if (!segment.length) return
        if (segment.length === 1) {
          ctx.fillStyle = item.color
          ctx.beginPath()
          ctx.arc(segment[0].x, segment[0].y, 2.5, 0, Math.PI * 2)
          ctx.fill()
          segment = []
          return
        }
        if (item.fill) {
          const first = segment[0]
          const last = segment[segment.length - 1]
          const gradient = ctx.createLinearGradient(0, plotTop, 0, plotBottom)
          gradient.addColorStop(0, 'rgba(37, 99, 235, 0.18)')
          gradient.addColorStop(1, 'rgba(37, 99, 235, 0.015)')
          ctx.fillStyle = gradient
          ctx.beginPath()
          ctx.moveTo(first.x, plotBottom)
          for (const point of segment) ctx.lineTo(point.x, point.y)
          ctx.lineTo(last.x, plotBottom)
          ctx.closePath()
          ctx.fill()
        }
        ctx.strokeStyle = item.color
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
        const value = item.value(sample)
        if (finite(value)) {
          segment.push({ x: x(sample.timestamp), y: y(value) })
        } else {
          paint()
        }
      }
      paint()
    }
    ctx.restore()

    if (peak && peak.time >= start && peak.time <= end && finite(peak.value)) {
      const peakX = x(peak.time)
      const peakY = y(peak.value)
      ctx.fillStyle = '#FFFFFF'
      ctx.beginPath()
      ctx.arc(peakX, peakY, 6, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#2563EB'
      ctx.beginPath()
      ctx.arc(peakX, peakY, 4, 0, Math.PI * 2)
      ctx.fill()
    }

    // Shared cursor: vertical dashed line + dots on every visible series.
    if (cursorSample) {
      const column = Math.round(x(cursorSample.timestamp)) + 0.5
      ctx.save()
      ctx.strokeStyle = '#94A3B8'
      ctx.lineWidth = 1
      ctx.setLineDash([4, 4])
      ctx.beginPath()
      ctx.moveTo(column, plotTop)
      ctx.lineTo(column, plotBottom)
      ctx.stroke()
      ctx.restore()
      for (const item of series) {
        const value = item.value(cursorSample)
        if (!finite(value)) continue
        const row = y(value)
        ctx.fillStyle = '#FFFFFF'
        ctx.beginPath()
        ctx.arc(column, row, 6, 0, Math.PI * 2)
        ctx.fill()
        ctx.fillStyle = item.color
        ctx.beginPath()
        ctx.arc(column, row, 4, 0, Math.PI * 2)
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
    series,
    yMin,
    yMax,
    yTicks,
    formatYTick,
    xTicks,
    cursorSample,
    marks,
    peak,
  ])

  // ---- overlays --------------------------------------------------------
  const cursorX = cursorSample
    ? MARGIN.left +
      ((cursorSample.timestamp - start) / (end - start || 1)) * plotWidth
    : 0
  const pillX = clamp(cursorX, MARGIN.left + 28, MARGIN.left + plotWidth - 28)
  const tooltipWidth = 176
  let tooltipLeft = cursorX + 14
  if (tooltipLeft + tooltipWidth > width - 6) {
    tooltipLeft = cursorX - 14 - tooltipWidth
  }
  tooltipLeft = clamp(tooltipLeft, 6, Math.max(6, width - tooltipWidth - 6))

  function sampleAt(clientX: number): IMetricsSnapshot | null {
    if (!visible.length || plotWidth <= 0) return null
    const bounds = boxRef.current?.getBoundingClientRect()
    if (!bounds) return null
    const px = clientX - bounds.left
    const ratio = clamp((px - MARGIN.left) / plotWidth, 0, 1)
    const time = start + ratio * (end - start)
    return nearestSample(visible, time)
  }

  return (
    <div
      ref={boxRef}
      className={Style.chartBox}
      style={{ cursor: hasData ? 'crosshair' : 'default' }}
      data-testid={testId}
      data-has-cursor={cursorSample ? 'true' : 'false'}
      data-cursor-time={cursorSample ? cursorSample.timestamp : ''}
    >
      <canvas ref={canvasRef} className={Style.chartCanvas} aria-hidden="true" />
      <div className={Style.chartA11y} role="img" aria-label={ariaLabel} />
      {frozenNote && (
        <span className={Style.frozenNote} data-testid={testId + '-frozen'}>
          {frozenNote}
        </span>
      )}
      {emptyText && (
        <div className={Style.chartOverlay}>
          <span>{emptyText}</span>
          {hint && <small>{hint}</small>}
        </div>
      )}
      {peak && peak.time >= start && peak.time <= end && plotWidth > 0 && (
        <div
          className={Style.peakBadge}
          style={{
            left: clamp(
              MARGIN.left +
                ((peak.time - start) / (end - start || 1)) * plotWidth,
              MARGIN.left + 28,
              MARGIN.left + plotWidth - 28,
            ),
            top: Math.max(
              4,
              MARGIN.top +
                ((yMax - clamp(peak.value, yMin, yMax)) / (yMax - yMin || 1)) *
                  plotHeight -
                28,
            ),
          }}
          data-testid={testId ? testId + '-peak' : undefined}
        >
          {peak.label}
        </div>
      )}
      {cursorSample && (
        <>
          <div
            className={Style.timePill}
            style={{ left: pillX, top: MARGIN.top + plotHeight + 6 }}
            data-testid={testId + '-time-pill'}
          >
            {clockSeconds(cursorSample.timestamp)}
          </div>
          <div
            className={Style.chartTooltip}
            style={{ left: tooltipLeft, top: MARGIN.top + 4 }}
            data-testid={testId + '-tooltip'}
          >
            <div className={Style.tooltipTime}>
              {clockSeconds(cursorSample.timestamp)}
            </div>
            {series.map((item) => {
              const value = item.value(cursorSample)
              return (
                <div className={Style.tooltipRow} key={item.key}>
                  <span>
                    <i style={{ background: item.color }} />
                    {item.label}
                  </span>
                  <strong>
                    {finite(value) ? formatValue(value) : '—'}
                  </strong>
                </div>
              )
            })}
          </div>
        </>
      )}
      <div
        className={Style.chartHit}
        onPointerMove={(event) => {
          if (!hasData) return
          const bounds = event.currentTarget.parentElement?.getBoundingClientRect()
          if (!bounds) return
          const px = event.clientX - bounds.left
          const py = event.clientY - bounds.top
          if (
            px < MARGIN.left ||
            px > MARGIN.left + plotWidth ||
            py < MARGIN.top ||
            py > MARGIN.top + plotHeight + 10
          ) {
            onHover(null)
            return
          }
          const sample = sampleAt(event.clientX)
          onHover(sample ? sample.timestamp : null)
        }}
        onPointerLeave={() => onHover(null)}
        onClick={(event) => {
          if (!hasData) return
          const sample = sampleAt(event.clientX)
          if (sample) onPin(sample.timestamp)
        }}
      />
    </div>
  )
}

// ---- sparkline ---------------------------------------------------------

interface SparklineProps {
  samples: IMetricsSnapshot[]
  read: (sample: IMetricsSnapshot) => number | null | undefined
  color: string
  label: string
  yMin?: number
  yMax?: number
  width?: number
  height?: number
}

const SPARK_W = 96
const SPARK_H = 36

export function Sparkline({
  samples,
  read,
  color,
  label,
  yMin,
  yMax,
  width = SPARK_W,
  height = SPARK_H,
}: SparklineProps) {
  const points: { x: number; y: number }[] = []
  const values: { time: number; value: number }[] = []
  for (const sample of samples) {
    const value = read(sample)
    if (finite(value)) values.push({ time: sample.timestamp, value })
  }
  if (!values.length) return null
  const first = samples[0]?.timestamp ?? values[0].time
  const last = samples[samples.length - 1]?.timestamp ?? values[values.length - 1].time
  let min = yMin ?? Math.min(...values.map((item) => item.value))
  let max = yMax ?? Math.max(...values.map((item) => item.value))
  if (yMin === undefined || yMax === undefined) {
    if (max - min < 0.001) {
      const pad = Math.max(1, Math.abs(max) * 0.05)
      min -= pad
      max += pad
    } else {
      const pad = (max - min) * 0.18
      min -= pad
      max += pad
    }
  }
  const span = max - min || 1
  const x = (time: number) =>
    last === first ? width / 2 : 3 + ((time - first) / (last - first)) * (width - 6)
  const y = (value: number) =>
    3 + ((max - value) / span) * (height - 6)

  const segments: { x: number; y: number }[][] = []
  let current: { x: number; y: number }[] = []
  for (const sample of samples) {
    const value = read(sample)
    if (finite(value)) {
      const point = { x: x(sample.timestamp), y: y(value) }
      points.push(point)
      current.push(point)
    } else if (current.length) {
      segments.push(current)
      current = []
    }
  }
  if (current.length) segments.push(current)

  return (
    <svg
      className={Style.sparkline}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
    >
      {segments.map((segment, index) => {
        if (segment.length === 1) {
          return (
            <circle
              key={index}
              cx={segment[0].x}
              cy={segment[0].y}
              r="2.2"
              fill={color}
            />
          )
        }
        const line = segment
          .map((point, i) => `${i ? 'L' : 'M'}${point.x.toFixed(2)},${point.y.toFixed(2)}`)
          .join(' ')
        const area = `${line} L${segment[segment.length - 1].x.toFixed(2)},${height} L${segment[0].x.toFixed(2)},${height} Z`
        return (
          <g key={index}>
            <path d={area} fill={color} opacity={0.08} />
            <path
              d={line}
              fill="none"
              stroke={color}
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </g>
        )
      })}
    </svg>
  )
}
