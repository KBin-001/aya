import { useEffect, useMemo, useRef, useState } from 'react'
import type { IMetricsSnapshot } from 'common/metrics'
import Style from './Performance.module.scss'
import {
  clockMinutes,
  finite,
  nearestSample,
  timeTicks,
} from './performanceModel'
import { batteryPower } from './performanceModel'
import {
  brightnessPct,
  hoverLines,
  powerScale,
} from './displayPageModel'

interface DisplayTrendChartProps {
  samples: IMetricsSnapshot[]
  windowMs: number
  cursorTime: number | null
  marks: number[]
  eventTimes: number[]
  emptyText?: string | null
  hint?: string | null
  frozenNote?: string | null
  onHover: (time: number | null) => void
}

const MARGIN = { left: 48, right: 48, top: 16, bottom: 32 }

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

export default function DisplayTrendChart({
  samples,
  windowMs,
  cursorTime,
  marks,
  eventTimes,
  emptyText,
  hint,
  frozenNote,
  onHover,
}: DisplayTrendChartProps) {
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
  const powerValues = visible
    .map((sample) => batteryPower(sample))
    .filter((value): value is number => finite(value))
  const power = powerScale(powerValues)
  const xTicks = useMemo(() => timeTicks(end, windowMs), [end, windowMs])
  const cursorSample =
    cursorTime === null || !visible.length
      ? null
      : nearestSample(visible, cursorTime)
  const hasData = visible.some(
    (sample) => finite(brightnessPct(sample)) || finite(batteryPower(sample)),
  )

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
    const x = (time: number) =>
      MARGIN.left + ((time - start) / (end - start || 1)) * plotWidth
    const yPct = (value: number) =>
      plotTop + ((100 - clamp(value, 0, 100)) / 100) * plotHeight
    const yPower = (value: number) =>
      plotTop +
      ((power.max - clamp(value, power.min, power.max)) / (power.max - power.min || 1)) *
        plotHeight
    const font =
      '"Segoe UI", "Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif'

    ctx.font = `500 12px ${font}`
    ctx.textBaseline = 'middle'
    for (const tick of [0, 25, 50, 75, 100]) {
      const row = Math.round(yPct(tick)) + 0.5
      ctx.strokeStyle = '#EAF0F6'
      ctx.beginPath()
      ctx.moveTo(MARGIN.left, row)
      ctx.lineTo(plotRight, row)
      ctx.stroke()
      ctx.fillStyle = '#667085'
      ctx.textAlign = 'right'
      ctx.fillText(`${tick}%`, MARGIN.left - 8, row)
      ctx.textAlign = 'left'
      const watts = (tick / 100) * power.max
      ctx.fillText(`${watts.toFixed(1)} W`, plotRight + 8, row)
    }

    for (const tick of xTicks) {
      if (tick.value < start - 1 || tick.value > end + 1) continue
      ctx.fillStyle = '#667085'
      ctx.textAlign = 'center'
      ctx.fillText(
        tick.label || clockMinutes(tick.value),
        clamp(x(tick.value), MARGIN.left + 20, plotRight - 20),
        plotBottom + 17,
      )
    }

    for (const time of [...marks, ...eventTimes]) {
      if (time < start || time > end) continue
      const column = Math.round(x(time)) + 0.5
      ctx.save()
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.8)'
      ctx.setLineDash([4, 4])
      ctx.beginPath()
      ctx.moveTo(column, plotTop)
      ctx.lineTo(column, plotBottom)
      ctx.stroke()
      ctx.restore()
    }

    const paintStep = (
      read: (sample: IMetricsSnapshot) => number | null,
      y: (value: number) => number,
      color: string,
    ) => {
      let segment: { x: number; y: number }[] = []
      const paint = () => {
        if (segment.length < 1) return
        ctx.beginPath()
        ctx.moveTo(segment[0].x, segment[0].y)
        for (let i = 1; i < segment.length; i++) {
          ctx.lineTo(segment[i].x, segment[i - 1].y)
          ctx.lineTo(segment[i].x, segment[i].y)
        }
        ctx.strokeStyle = color
        ctx.lineWidth = 2
        ctx.stroke()
        segment = []
      }
      for (const sample of visible) {
        const value = read(sample)
        if (finite(value)) segment.push({ x: x(sample.timestamp), y: y(value) })
        else paint()
      }
      paint()
    }

    const paintLine = (
      read: (sample: IMetricsSnapshot) => number | null,
      y: (value: number) => number,
      color: string,
    ) => {
      let segment: { x: number; y: number }[] = []
      const paint = () => {
        if (!segment.length) return
        ctx.beginPath()
        ctx.moveTo(segment[0].x, segment[0].y)
        for (const point of segment.slice(1)) ctx.lineTo(point.x, point.y)
        ctx.strokeStyle = color
        ctx.lineWidth = 2
        ctx.stroke()
        segment = []
      }
      for (const sample of visible) {
        const value = read(sample)
        if (finite(value)) segment.push({ x: x(sample.timestamp), y: y(value) })
        else paint()
      }
      paint()
    }

    paintStep(brightnessPct, yPct, '#2563EB')
    paintLine(batteryPower, yPower, '#F59E0B')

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
    }
  }, [
    width,
    height,
    plotWidth,
    plotHeight,
    end,
    start,
    visible,
    power,
    xTicks,
    marks,
    eventTimes,
    cursorSample,
  ])

  function sampleAt(clientX: number): IMetricsSnapshot | null {
    if (!visible.length || plotWidth <= 0) return null
    const bounds = boxRef.current?.getBoundingClientRect()
    if (!bounds) return null
    const ratio = clamp((clientX - bounds.left - MARGIN.left) / plotWidth, 0, 1)
    return nearestSample(visible, start + ratio * (end - start))
  }

  const tip = cursorSample ? hoverLines(cursorSample) : null

  return (
    <div ref={boxRef} className={Style.chartBox} data-testid="display-trend-canvas">
      <canvas ref={canvasRef} className={Style.chartCanvas} aria-hidden="true" />
      <div
        className={Style.chartA11y}
        role="img"
        aria-label="背光百分比与电池侧功率趋势"
      />
      {frozenNote && <span className={Style.frozenNote}>{frozenNote}</span>}
      {emptyText && (
        <div className={Style.chartOverlay}>
          <span>{emptyText}</span>
          {hint && <small>{hint}</small>}
        </div>
      )}
      {tip && (
        <div className={Style.chartTooltip} data-testid="display-trend-tooltip">
          <div>{tip.time}</div>
          <div>背光 {tip.pct}</div>
          <div>原始值 {tip.raw}</div>
          <div>电池功率 {tip.power}</div>
          <div>{tip.screen}</div>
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
