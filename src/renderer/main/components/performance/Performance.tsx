import className from 'licia/className'
import { observer } from 'mobx-react-lite'
import { useEffect, useRef, useState } from 'react'
import { t } from 'common/util'
import download from 'licia/download'
import {
  Bookmark,
  ChevronDown,
  Circle,
  Clock,
  Pause,
  Play,
  Square,
  Upload,
} from 'lucide-react'
import { notify } from 'share/renderer/lib/util'
import store from '../../store'
import logJump from '../../store/logJump'
import Style from './Performance.module.scss'
import { IMetricsSnapshot } from 'common/metrics'
import PerformanceOverview from './PerformanceOverview'
import PerformanceDisplay from './PerformanceDisplay'
import PerformanceFrequencies from './PerformanceFrequencies'
import PerformanceCpu from './PerformanceCpu'
import PerformanceThermal from './PerformanceThermal'
import PerformanceBattery from './PerformanceBattery'
import {
  MAX_RETENTION_MS,
  PerformanceEvent,
  PerformanceView,
  SAMPLE_INTERVALS,
  TIME_RANGES,
  DEFAULT_WINDOW_MS,
  clockSeconds,
  copy,
  cpuLoad,
  detectSampleEvents,
  markEvent,
  rangeLabel,
  recordingEvent,
  startEvent,
  windowedSamples,
} from './performanceModel'

const views: PerformanceView[] = [
  'overview',
  'cpu',
  'thermal',
  'battery',
  'frequencies',
  'display',
]

type Sample = IMetricsSnapshot

interface DisplayState {
  samples: Sample[]
  events: PerformanceEvent[]
  marks: number[]
}

function transportOf(device: typeof store.device): string {
  if (!device) return 'USB'
  if (device.type === 'emulator') return t('shellChrome.emulator')
  if (device.id.includes(':') || device.id.includes('.')) return 'Wi-Fi'
  return 'USB'
}

export default observer(function Performance() {
  const { device, panel } = store
  const deviceId = device?.id
  const connectedId = store.connectedDeviceId
  const connected = !!connectedId && connectedId === deviceId
  const unauthorized = !!device && device.type === 'unauthorized'
  const deviceTransport = transportOf(device)

  const [view, setView] = useState<PerformanceView>('overview')
  const [paused, setPaused] = useState(false)
  const [recording, setRecording] = useState(false)
  const [recordingCount, setRecordingCount] = useState(0)
  const [timeRangeMs, setTimeRangeMs] = useState<number>(DEFAULT_WINDOW_MS)
  const [intervalMs, setIntervalMs] = useState<number>(1000)
  const [displayed, setDisplayed] = useState<DisplayState>({
    samples: [],
    events: [],
    marks: [],
  })
  const [sampleError, setSampleError] = useState('')
  const [pinnedTime, setPinnedTime] = useState<number | null>(null)
  const [tempVisible, setTempVisible] = useState({ cpu: true, gpu: true })
  const [focusedCore, setFocusedCore] = useState<number | null>(null)

  const metricsRef = useRef<Sample | null>(null)
  const workspace = useRef<HTMLElement>(null)
  const sampledDeviceRef = useRef(connectedId)
  const liveRef = useRef<{
    samples: Sample[]
    events: PerformanceEvent[]
    marks: number[]
    previous?: Sample
    previous2?: Sample
    totalSamples: number
  }>({ samples: [], events: [], marks: [], totalSamples: 0 })
  const recordingRef = useRef(false)
  const recordingSamplesRef = useRef<Sample[]>([])
  const displayPausedRef = useRef(false)

  const active = panel === 'performance' || recording

  function flushDisplay() {
    const live = liveRef.current
    metricsRef.current = live.samples.length
      ? live.samples[live.samples.length - 1]
      : null
    setDisplayed({
      samples: [...live.samples],
      events: [...live.events],
      marks: [...live.marks],
    })
  }

  function exportSamples(data: Sample[], kind: string) {
    const now = new Date()
    const payload: Record<string, unknown> = {
      device: device?.name,
      deviceId,
      exportedAt: now.toISOString(),
      sampleIntervalMs: intervalMs,
      samples: data,
    }
    if (kind === 'performance') {
      payload.timeRangeMs = timeRangeMs
      payload.timeRange = rangeLabel(timeRangeMs)
    }
    download(
      new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      }),
      `aya-${kind}-${now.toISOString().replace(/[:.]/g, '-')}.json`,
      'application/json',
    )
  }

  function stopRecording(reason?: 'offline') {
    const data = recordingSamplesRef.current
    const wasRecording = recordingRef.current
    recordingSamplesRef.current = []
    recordingRef.current = false
    setRecording(false)
    setRecordingCount(0)
    if (!wasRecording) return
    if (data.length) exportSamples(data, 'recording')
    if (reason === 'offline') {
      notify(
        data.length
          ? t('performancePage.recordingStoppedOffline', { count: data.length })
          : copy('recordingStoppedOfflineEmpty'),
        { icon: data.length ? 'info' : 'error' },
      )
      return
    }
    notify(
      data.length
        ? t('performancePage.recordingSaved', { count: data.length })
        : copy('recordingEmpty'),
      { icon: data.length ? 'success' : 'info' },
    )
  }

  function toggleRecording() {
    if (recordingRef.current) {
      stopRecording()
      return
    }
    if (!connectedId) return
    recordingSamplesRef.current = []
    recordingRef.current = true
    setRecordingCount(0)
    setRecording(true)
    const stamp = liveRef.current.previous?.timestamp ?? Date.now()
    const event = recordingEvent(stamp)
    liveRef.current.events = [event, ...liveRef.current.events].slice(0, 500)
    if (!displayPausedRef.current) flushDisplay()
  }

  function toggleDisplayPaused() {
    const next = !paused
    displayPausedRef.current = next
    setPaused(next)
    if (!next) flushDisplay()
  }

  function addMark() {
    // Mark what the user is looking at: the latest visible sample. While the
    // display is paused (and recording continues in the background) that is
    // the frozen edge of the chart, not the hidden live buffer.
    const time =
      displayed.samples[displayed.samples.length - 1]?.timestamp ??
      liveRef.current.previous?.timestamp
    if (time === undefined) return
    const event = markEvent(time)
    const live = liveRef.current
    if (!live.marks.includes(time)) live.marks = [...live.marks, time]
    live.events = [event, ...live.events].slice(0, 500)
    setDisplayed((previous) => ({
      ...previous,
      marks: previous.marks.includes(time)
        ? previous.marks
        : [...previous.marks, time],
      events: previous.events.some((item) => item.id === event.id)
        ? previous.events
        : [event, ...previous.events],
    }))
    notify(t('performancePage.markAdded', { time: clockSeconds(time) }), {
      icon: 'success',
    })
  }

  function exportCurrent() {
    const windowed = windowedSamples(displayed.samples, timeRangeMs)
    if (!windowed.samples.length) {
      notify(copy('exportNothing'), { icon: 'info' })
      return
    }
    exportSamples(windowed.samples, 'performance')
    notify(
      t('performancePage.exported', {
        count: windowed.samples.length,
        range: rangeLabel(timeRangeMs),
      }),
      { icon: 'success' },
    )
  }

  function openView(next: PerformanceView) {
    setView(next)
    workspace.current?.scrollTo(0, 0)
  }

  function openCore(index: number) {
    setFocusedCore(index)
    setView('cpu')
    workspace.current?.scrollTo(0, 0)
  }

  function openEventLog(event: PerformanceEvent) {
    if (!deviceId) return
    logJump.request({ deviceId, time: event.time, label: event.label })
    store.selectPanel('logcat')
  }

  // Keep the pause flag readable from async callbacks and flush buffered
  // background samples as soon as the display resumes.
  useEffect(() => {
    displayPausedRef.current = paused
    if (!paused) flushDisplay()
  }, [paused])

  // Samples, marks and recordings belong to one device. Switching targets
  // must not mix the previous series into the next device's charts.
  useEffect(() => {
    if (sampledDeviceRef.current === connectedId) return
    sampledDeviceRef.current = connectedId
    liveRef.current = { samples: [], events: [], marks: [], totalSamples: 0 }
    metricsRef.current = null
    recordingSamplesRef.current = []
    if (recordingRef.current) {
      recordingRef.current = false
      setRecording(false)
      setRecordingCount(0)
    }
    setDisplayed({ samples: [], events: [], marks: [] })
    setPinnedTime(null)
    setSampleError('')
  }, [connectedId])

  // One polling loop per device. Pause only freezes the display: sampling and
  // recording keep running so a later resume still has a continuous series.
  useEffect(() => {
    if (!connectedId || !active) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined

    async function poll() {
      const started = Date.now()
      try {
        const sample = await main.getMetrics(connectedId)
        if (stopped) return
        const live = liveRef.current
        const now = sample.timestamp
        const nextEvents: PerformanceEvent[] = []
        if (live.totalSamples === 0) {
          nextEvents.push(startEvent(sample, deviceTransport))
        }
        nextEvents.push(
          ...detectSampleEvents(sample, {
            previous: live.previous,
            previous2: live.previous2,
            recentLoads: live.samples.map((item) => {
              const load = cpuLoad(item)
              return load === null ? NaN : load
            }),
          }),
        )
        live.samples = [
          ...live.samples.filter(
            (item) => item.timestamp >= now - MAX_RETENTION_MS,
          ),
          sample,
        ]
        if (nextEvents.length) {
          live.events = [...nextEvents, ...live.events].slice(0, 500)
        }
        live.previous2 = live.previous
        live.previous = sample
        live.totalSamples += 1

        if (recordingRef.current) {
          recordingSamplesRef.current.push(sample)
          setRecordingCount(recordingSamplesRef.current.length)
        }
        setSampleError('')
        if (!displayPausedRef.current) flushDisplay()
      } catch (err) {
        if (!stopped) {
          setSampleError(err instanceof Error ? err.message : String(err))
        }
      } finally {
        if (!stopped) {
          timer = setTimeout(poll, Math.max(0, intervalMs - (Date.now() - started)))
        }
      }
    }

    poll()
    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
    }
  }, [connectedId, active, recording, intervalMs, deviceTransport])

  // An offline transition must not leave a recording indicator claiming to
  // capture data: stop it, save what was captured and tell the user.
  useEffect(() => {
    if ((!connectedId || !device) && recordingRef.current) {
      stopRecording('offline')
    }
  }, [connectedId, device])

  // Esc clears the pinned cursor; the selection otherwise survives tab and
  // log-page navigation because it lives with this panel.
  useEffect(() => {
    if ((view !== 'overview' && view !== 'cpu') || pinnedTime === null) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setPinnedTime(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [view, pinnedTime])

  useEffect(() => {
    if (pinnedTime === null || !displayed.samples.length) return
    const end = displayed.samples[displayed.samples.length - 1].timestamp
    if (pinnedTime < end - timeRangeMs || pinnedTime > end + 1000) {
      setPinnedTime(null)
    }
  }, [displayed.samples, timeRangeMs, pinnedTime])

  useEffect(() => {
    if (view !== 'cpu' || focusedCore === null) return
    const root = workspace.current
    const target = root?.querySelector(
      `[data-core-index="${focusedCore}"][data-core-view="true"]`,
    )
    target?.scrollIntoView({ block: 'nearest' })
  }, [view, focusedCore])

  const latest = displayed.samples.length
    ? displayed.samples[displayed.samples.length - 1]
    : undefined
  const hasData = displayed.samples.length > 0
  const samplingFailed =
    !!sampleError && active && (!paused || recording)

  let statusTone: 'live' | 'neutral' | 'warn' | 'danger' = 'neutral'
  let statusText = copy('statusNoDevice')
  let statusTitle = ''
  if (!device) {
    statusText = copy('statusNoDevice')
  } else if (!connected) {
    statusTone = 'danger'
    statusText = unauthorized
      ? copy('statusUnauthorized')
      : copy('statusOffline')
  } else if (samplingFailed) {
    statusTone = 'danger'
    statusText = copy('statusSamplingFailed')
    statusTitle = sampleError
  } else if (paused) {
    statusTone = 'warn'
    statusText = copy('statusDisplayPaused')
    statusTitle = copy('pauseDisplayHint')
  } else if (!hasData) {
    statusTone = 'neutral'
    statusText = copy('statusWaiting')
  } else {
    statusTone = 'live'
    statusText = copy('liveSampling')
  }

  const offlineReason =
    device && !connected
      ? unauthorized
        ? copy('disabledUnauthorized')
        : copy('disabledOffline')
      : null
  const pauseReason = !device
    ? copy('disabledNoDevice')
    : !connected
      ? offlineReason
      : !hasData
        ? copy('disabledNoSamples')
        : null
  const markReason = !device
    ? copy('disabledNoDevice')
    : !connected
      ? offlineReason
      : samplingFailed
        ? copy('disabledSamplingFailed')
        : !hasData
          ? copy('disabledNoSamples')
          : null
  const exportSamplesInRange = windowedSamples(displayed.samples, timeRangeMs)
  const exportReason =
    exportSamplesInRange.samples.length === 0
      ? copy('exportNothing')
      : null
  const recordReason = !device
    ? copy('disabledNoDevice')
    : !connected
      ? offlineReason
      : null

  return (
    <div
      className={className(Style.dashboard)}
      data-theme="light"
      data-testid="performance-page"
      data-samples={displayed.samples.length}
      data-latest={latest?.timestamp ?? ''}
      data-recording={recording || undefined}
    >
      <div
        className={Style.topTabs}
        role="tablist"
        aria-label={t('performance')}
      >
        {views.map((key) => (
          <button
            type="button"
            role="tab"
            key={key}
            className={view === key ? Style.topTabActive : Style.topTab}
            aria-selected={view === key}
            data-testid={`perf-tab-${key}`}
            onClick={() => openView(key)}
          >
            {copy(key)}
          </button>
        ))}
      </div>

      <main ref={workspace} className={Style.workspace}>
        <header className={Style.pageHeader}>
          <div className={Style.titleGroup}>
            <h1 className={Style.pageTitle}>{copy(view)}</h1>
            <span
              className={Style.statusChip}
              data-tone={statusTone}
              title={statusTitle || undefined}
              data-testid="perf-status"
              data-status={statusText}
            >
              <i className={Style.statusDot} aria-hidden="true" />
              {statusText}
            </span>
            {recording && (
              <span
                className={Style.recChip}
                data-testid="perf-rec-chip"
                title={copy('recordStopHint')}
              >
                <i aria-hidden="true" />
                {copy('recordingActive')} · {recordingCount}
              </span>
            )}
          </div>
          <div
            className={Style.toolbar}
            role="toolbar"
            aria-label={copy(view)}
          >
            <label className={Style.selectControl} title={copy('timeRange')}>
              <Clock size={15} strokeWidth={1.8} aria-hidden="true" />
              <select
                aria-label={copy('timeRange')}
                data-testid="perf-range"
                value={timeRangeMs}
                onChange={(event) => setTimeRangeMs(Number(event.target.value))}
              >
                {TIME_RANGES.map((range) => (
                  <option key={range.key} value={range.ms}>
                    {copy(range.labelKey)}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} aria-hidden="true" />
            </label>

            <label className={Style.selectControl} title={copy('sampleInterval')}>
              <span className={Style.selectPrefix}>{copy('sampleInterval')}</span>
              <select
                aria-label={copy('sampleInterval')}
                data-testid="perf-interval"
                value={intervalMs}
                onChange={(event) => setIntervalMs(Number(event.target.value))}
              >
                {SAMPLE_INTERVALS.map((ms) => (
                  <option key={ms} value={ms}>
                    {ms / 1000} s
                  </option>
                ))}
              </select>
              <ChevronDown size={14} aria-hidden="true" />
            </label>

            <span
              className={Style.controlWrap}
              title={
                pauseReason ??
                copy(paused ? 'resumeDisplayHint' : 'pauseDisplayHint')
              }
            >
              <button
                type="button"
                className={Style.toolButton}
                data-testid="perf-pause"
                aria-pressed={paused}
                disabled={!!pauseReason}
                onClick={toggleDisplayPaused}
              >
                {paused ? (
                  <Play size={15} fill="currentColor" aria-hidden="true" />
                ) : (
                  <Pause size={15} fill="currentColor" aria-hidden="true" />
                )}
                {copy(paused ? 'resumeDisplay' : 'pauseDisplay')}
              </button>
            </span>

            <span
              className={Style.controlWrap}
              title={markReason ?? copy('markHint')}
            >
              <button
                type="button"
                className={Style.toolButton}
                data-testid="perf-mark"
                disabled={!!markReason}
                onClick={addMark}
              >
                <Bookmark size={15} aria-hidden="true" />
                {copy('mark')}
              </button>
            </span>

            <span
              className={Style.controlWrap}
              title={exportReason ?? copy('exportHint')}
            >
              <button
                type="button"
                className={Style.toolButton}
                data-testid="perf-export"
                disabled={!!exportReason}
                onClick={exportCurrent}
              >
                <Upload size={15} aria-hidden="true" />
                {copy('exportShort')}
              </button>
            </span>

            <span
              className={Style.controlWrap}
              title={
                recording
                  ? copy('recordStopHint')
                  : recordReason ?? copy('recordStartHint')
              }
            >
              <button
                type="button"
                className={className(Style.toolButton, Style.primaryButton, {
                  [Style.recordingButton]: recording,
                })}
                data-testid="perf-record"
                aria-pressed={recording}
                disabled={!recording && !!recordReason}
                onClick={toggleRecording}
              >
                {recording ? (
                  <Square size={13} fill="currentColor" aria-hidden="true" />
                ) : (
                  <Circle size={15} strokeWidth={2.4} aria-hidden="true" />
                )}
                {copy(recording ? 'stopRecording' : 'record')}
              </button>
            </span>
          </div>
        </header>

        {view === 'overview' && (
          <PerformanceOverview
            device={device}
            connected={connected}
            unauthorized={unauthorized}
            failed={samplingFailed}
            displayPaused={paused}
            recording={recording}
            windowMs={timeRangeMs}
            samples={displayed.samples}
            events={displayed.events}
            marks={displayed.marks}
            pinnedTime={pinnedTime}
            tempVisible={tempVisible}
            onPinTime={setPinnedTime}
            onToggleTemp={(key) =>
              setTempVisible((previous) => ({
                ...previous,
                [key]: !previous[key],
              }))
            }
            openView={openView}
            openCore={openCore}
            openEventLog={openEventLog}
          />
        )}

        {view === 'cpu' && (
          <PerformanceCpu
            device={device}
            connected={connected}
            unauthorized={unauthorized}
            failed={samplingFailed}
            displayPaused={paused}
            windowMs={timeRangeMs}
            intervalMs={intervalMs}
            samples={displayed.samples}
            marks={displayed.marks}
            pinnedTime={pinnedTime}
            focusedCore={focusedCore}
            onPinTime={setPinnedTime}
            onFocusCore={setFocusedCore}
          />
        )}

        {view === 'thermal' && (
          <PerformanceThermal
            device={device}
            connected={connected}
            unauthorized={unauthorized}
            failed={samplingFailed}
            displayPaused={paused}
            windowMs={timeRangeMs}
            samples={displayed.samples}
            events={displayed.events}
            marks={displayed.marks}
            pinnedTime={pinnedTime}
            onPinTime={setPinnedTime}
          />
        )}

        <div
          className={view === 'battery' ? Style.batteryHost : Style.hiddenView}
          hidden={view !== 'battery'}
        >
          <PerformanceBattery
            device={device}
            connected={connected}
            unauthorized={unauthorized}
            failed={samplingFailed}
            displayPaused={paused}
            windowMs={timeRangeMs}
            intervalMs={intervalMs}
            samples={displayed.samples}
            marks={displayed.marks}
          />
        </div>
        {view === 'frequencies' && (
          <PerformanceFrequencies
            device={device}
            connected={connected}
            unauthorized={unauthorized}
            failed={samplingFailed}
            displayPaused={paused}
            windowMs={timeRangeMs}
            intervalMs={intervalMs}
            samples={displayed.samples}
            marks={displayed.marks}
          />
        )}
        {view === 'display' && (
          <PerformanceDisplay
            device={device}
            connected={connected}
            unauthorized={unauthorized}
            failed={samplingFailed}
            displayPaused={paused}
            windowMs={timeRangeMs}
            samples={displayed.samples}
            marks={displayed.marks}
            openEventLog={openEventLog}
          />
        )}
      </main>
    </div>
  )
})
