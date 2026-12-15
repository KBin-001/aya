import { observer } from 'mobx-react-lite'
import Style from './Screenshot.module.scss'
import dataUrl from 'licia/dataUrl'
import toBool from 'licia/toBool'
import fileSize from 'licia/fileSize'
import base64 from 'licia/base64'
import convertBin from 'licia/convertBin'
import download from 'licia/download'
import loadImg from 'licia/loadImg'
import className from 'licia/className'
import LunaImageViewer from 'luna-image-viewer/react'
import ImageViewer from 'luna-image-viewer'
import { useEffect, useRef, useState } from 'react'
import store from '../../store'
import { t } from 'common/util'
import { copyData } from 'share/renderer/lib/util'
import dateFormat from 'licia/dateFormat'

export default observer(function Screenshot() {
  const [image, setImage] = useState<{
    data: string
    url: string
    width: number
    height: number
    size: number
  } | null>(null)
  const imageViewerRef = useRef<ImageViewer>(null)

  useEffect(() => {
    recapture()
  }, [])

  function save() {
    const blob = convertBin(image!.data, 'Blob')
    download(blob, `screenshot-${dateFormat('yyyymmddHHMM')}.png`, 'image/png')
  }

  function copy() {
    copyData(image!.data, 'image/png')
  }

  async function recapture() {
    if (store.device) {
      const data = await main.screencap(store.device.id)
      const url = dataUrl.stringify(data, 'image/png')
      loadImg(url, (err, img) => {
        setImage({
          data,
          url,
          width: img.width,
          height: img.height,
          size: base64.decode(data).length,
        })
        // round2f-fit: ensure preview is readable on large stages
        window.setTimeout(() => {
          const v = imageViewerRef.current as any
          if (!v) return
          try {
            if (typeof v.zoomTo === 'function') v.zoomTo(1)
            else if (typeof v.zoom === 'function') v.zoom(1)
          } catch {
            /* ignore */
          }
        }, 50)
      })
    }
  }

  const hasImage = toBool(image)

  return (
    <div
      className={className(Style.container, Style.v2Screen)}
      data-testid="screen-page"
    >
      <div className={Style.v2ScreenChrome}>
        <button
          type="button"
          className={Style.v2ScreenToolBtn}
          disabled={!store.device}
          onClick={recapture}
        >
          {t('recapture')}
        </button>
        <button
          type="button"
          className={Style.v2ScreenToolBtn}
          disabled={!hasImage}
          onClick={save}
        >
          {t('save')}
        </button>
        <button
          type="button"
          className={Style.v2ScreenToolBtn}
          disabled={!hasImage}
          onClick={copy}
        >
          复制图像
        </button>
        <span className={Style.v2ScreenToolSep} aria-hidden />
        <button
          type="button"
          className={Style.v2ScreenToolBtn}
          disabled={!hasImage}
          onClick={() => imageViewerRef.current?.rotate(-90)}
          title={t('rotateLeft')}
        >
          左转
        </button>
        <button
          type="button"
          className={Style.v2ScreenToolBtn}
          disabled={!hasImage}
          onClick={() => imageViewerRef.current?.rotate(90)}
          title={t('rotateRight')}
        >
          右转
        </button>
        <button
          type="button"
          className={Style.v2ScreenToolBtn}
          disabled={!hasImage}
          onClick={() => imageViewerRef.current?.zoom(0.1)}
          title={t('zoomIn')}
        >
          放大
        </button>
        <button
          type="button"
          className={Style.v2ScreenToolBtn}
          disabled={!hasImage}
          onClick={() => imageViewerRef.current?.zoom(-0.1)}
          title={t('zoomOut')}
        >
          缩小
        </button>
        <div className={Style.v2ScreenToolMeta}>
          {hasImage
            ? image!.width + ' × ' + image!.height + '  ' + fileSize(image!.size)
            : store.device
              ? '尚未截取'
              : t('deviceNotConnected')}
        </div>
      </div>
      <div className={Style.v2ScreenLayout}>
        <div className={className('panel-body', Style.v2ScreenStage)}>
          {hasImage ? (
            <>
              <img
                className={Style.v2ScreenImg}
                src={image!.url}
                alt=""
                draggable={false}
              />
              <div className={Style.v2ScreenViewerHidden} aria-hidden>
                <LunaImageViewer
                  className={undefined}
                  image={image!.url}
                  onCreate={(viewer) => (imageViewerRef.current = viewer)}
                />
              </div>
            </>
          ) : (
            <div className={Style.v2ScreenEmpty}>
              <h2>屏幕</h2>
              <p>{store.device ? '点击截取当前画面' : t('deviceNotConnected')}</p>
              <button
                type="button"
                className={Style.v2ScreenCapture}
                disabled={!store.device}
                onClick={recapture}
              >
                {t('recapture')}
              </button>
            </div>
          )}
        </div>
        {hasImage && (
          <aside className={Style.v2ScreenSide}>
            <h3 className={Style.v2ScreenSideTitle}>截图信息</h3>
            <dl className={Style.v2ScreenMeta}>
              <dt>状态</dt>
              <dd>已截取</dd>
              <dt>分辨率</dt>
              <dd>{image!.width + ' × ' + image!.height}</dd>
              <dt>大小</dt>
              <dd>{fileSize(image!.size)}</dd>
              <dt>设备</dt>
              <dd>{store.device ? store.device.name : t('deviceNotConnected')}</dd>
            </dl>
          </aside>
        )}
      </div>
    </div>
  )

})
