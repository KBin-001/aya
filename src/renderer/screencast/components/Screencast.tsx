import { observer } from 'mobx-react-lite'
import store from '../store'
import { useEffect, useRef, useState } from 'react'
import Style from './Screencast.module.scss'
import endWith from 'licia/endWith'
import { LoadingBar } from 'share/renderer/components/loading'
import { installPackages } from '../../lib/util'
import { t } from 'common/util'

const START_TIMEOUT_MS = 20000

export default observer(function Screencast() {
  const { device, scrcpyClient } = store
  const screenContainerRef = useRef<HTMLDivElement>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    preload.setTitle(device.name)

    // Capture the client for this mount so cleanup does not destroy a newer
    // instance created by restartScrcpy before remount.
    const client = scrcpyClient
    let cancelled = false
    setIsLoading(true)
    setError(null)

    let timer: ReturnType<typeof setTimeout> | undefined
    async function start() {
      try {
        const video = await Promise.race([
          client.getVideo(),
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('timeout')), START_TIMEOUT_MS)
          }),
        ])
        if (cancelled) return
        video.stream.pipeTo(video.decoder.writable)
        screenContainerRef.current!.appendChild(video.decoder.renderer.element)
        setIsLoading(false)
      } catch (err) {
        if (cancelled) return
        try {
          client.destroy()
        } catch {
          /* ignore */
        }
        setIsLoading(false)
        const timedOut = err instanceof Error && err.message === 'timeout'
        setError(timedOut ? t('screencastTimeout') : t('screencastFailed'))
      } finally {
        if (timer) clearTimeout(timer)
      }
    }
    start()

    return () => {
      cancelled = true
      try {
        client.destroy()
      } catch {
        /* ignore */
      }
    }
  }, [store.scrcpyEpoch])

  async function onDrop(e: React.DragEvent) {
    e.preventDefault()

    const files = e.dataTransfer.files
    const apkPaths: string[] = []
    for (let i = 0, len = files.length; i < len; i++) {
      const path = preload.getPathForFile(files[i])
      if (!endWith(path, '.apk')) {
        continue
      }
      apkPaths.push(path)
    }
    await installPackages(device.id, apkPaths)
  }

  return (
    <div
      ref={screenContainerRef}
      className={Style.container}
      onDrop={onDrop}
      onDragOver={(e) => e.preventDefault()}
    >
      {isLoading && <LoadingBar />}
      {error && (
        <div className={Style.errorPanel} role="alert">
          <div className={Style.errorMessage}>{error}</div>
          <button
            type="button"
            className={Style.retryButton}
            onClick={() => store.restartScrcpy()}
          >
            {t('screencastRetry')}
          </button>
        </div>
      )}
    </div>
  )
})
