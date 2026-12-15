import LunaToolbar, {
  LunaToolbarButton,
  LunaToolbarCheckbox,
  LunaToolbarSeparator,
  LunaToolbarSpace,
  LunaToolbarText,
} from 'luna-toolbar/react'
import { observer } from 'mobx-react-lite'
import ToolbarIcon from 'share/renderer/components/ToolbarIcon'
import { t } from 'common/util'
import Style from './Layout.module.scss'
import Tree from './Tree'
import Detail from './Detail'
import Screenshot, { IImage } from './Screenshot'
import className from 'licia/className'
import { useEffect, useRef, useState } from 'react'
import store from '../../store'
import copy from 'licia/copy'
import dataUrl from 'licia/dataUrl'
import each from 'licia/each'
import toNum from 'licia/toNum'
import toStr from 'licia/toStr'
import CopyButton from 'share/renderer/components/CopyButton'
import { xmlToDom } from '../../lib/util'
import { Document, Element } from '@xmldom/xmldom'
import loadImg from 'licia/loadImg'
import download from 'licia/download'
import toBool from 'licia/toBool'
import ImageViewer from 'luna-image-viewer'
import DomViewer from 'luna-dom-viewer'
import isEmpty from 'licia/isEmpty'
import filter from 'licia/filter'
import LunaSplitPane, { LunaSplitPaneItem } from 'luna-split-pane/react'

export default observer(function Layout() {
  const [image, setImage] = useState<IImage>({
    url: '',
    width: 0,
    height: 0,
  })
  const imageViewerRef = useRef<ImageViewer>(null)
  const domViewerRef = useRef<DomViewer>(null)
  const windowHierarchyRef = useRef('')
  const [hierarchy, setHierarchy] = useState<any>(null)
  const [selected, setSelected] = useState<Element | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  const { device, layout } = store

  useEffect(() => {
    refresh()
  }, [])

  async function refresh() {
    if (!device || isLoading) {
      return
    }

    setIsLoading(true)
    try {
      const data = await main.screencap(device.id)
      const url = dataUrl.stringify(data, 'image/png')
      setHierarchy(null)
      setSelected(null)
      loadImg(url, (err, img) => {
        if (!err && img) {
          setImage({
            url,
            width: img.width,
            height: img.height,
          })
        }
      })
      windowHierarchyRef.current = await main.dumpWindowHierarchy(device.id)
      const doc = xmlToDom(windowHierarchyRef.current)
      transformHierarchy(doc, windowHierarchyRef.current)
      setHierarchy(doc)
    } catch {
      setHierarchy(null)
    } finally {
      setIsLoading(false)
    }
  }

  function save() {
    download(windowHierarchyRef.current, 'window_hierarchy.xml', 'text/xml')
  }

  function select(el: Element) {
    if (domViewerRef.current) {
      domViewerRef.current.select(el as any)
    }
    setSelected(el)
  }

  const hasImage = toBool(image.url)

  return (
    <div className={className("panel-with-toolbar", Style.v2Layout)} data-testid="layout-page">
      <div className={Style.v2LayoutChrome}>
        <button type="button" className={Style.v2LayoutBtn} onClick={refresh} disabled={!device}>刷新</button>
        <button type="button" className={Style.v2LayoutBtn} onClick={save} disabled={!windowHierarchyRef.current}>保存</button>
        <button
          type="button"
          className={Style.v2LayoutBtn}
          disabled={!windowHierarchyRef.current}
          onClick={() => copy(windowHierarchyRef.current)}
        >
          复制
        </button>
        <span className={Style.v2LayoutSep} aria-hidden />
        <button type="button" className={Style.v2LayoutBtn} onClick={() => domViewerRef.current?.expand(true)} disabled={!windowHierarchyRef.current}>展开</button>
        <button type="button" className={Style.v2LayoutBtn} onClick={() => domViewerRef.current?.collapse(true)} disabled={!windowHierarchyRef.current}>折叠</button>
        <label className={Style.v2LayoutCheck}>
          <input
            type="checkbox"
            checked={!!layout.attribute}
            onChange={(e) => (layout.attribute = e.target.checked)}
          />
          <span>显示属性</span>
        </label>
        <span className={Style.v2LayoutSep} aria-hidden />
        <button type="button" className={Style.v2LayoutBtn} onClick={() => imageViewerRef.current?.rotate(-90)} disabled={!hasImage}>左转</button>
        <button type="button" className={Style.v2LayoutBtn} onClick={() => imageViewerRef.current?.rotate(90)} disabled={!hasImage}>右转</button>
        <button type="button" className={Style.v2LayoutBtn} onClick={() => imageViewerRef.current?.zoom(0.1)} disabled={!hasImage}>放大</button>
        <button type="button" className={Style.v2LayoutBtn} onClick={() => imageViewerRef.current?.zoom(-0.1)} disabled={!hasImage}>缩小</button>
        <button type="button" className={Style.v2LayoutBtn} onClick={() => imageViewerRef.current?.zoomTo(1)} disabled={!hasImage}>实际大小</button>
        <button type="button" className={Style.v2LayoutBtn} onClick={() => imageViewerRef.current?.reset()} disabled={!hasImage}>重置</button>
        <label className={Style.v2LayoutCheck}>
          <input
            type="checkbox"
            checked={!!layout.border}
            onChange={(e) => (layout.border = e.target.checked)}
          />
          <span>显示边框</span>
        </label>
        <div className={Style.v2LayoutMeta}>
          {image.url ? image.width + '×' + image.height : ''}
        </div>
      </div>
      <div className={className('panel-body', Style.body)}>
        <LunaSplitPane onResize={(weights) => layout.set('weights', weights)}>
          <LunaSplitPaneItem minSize={250} weight={layout.weights[0]}>
            <Tree
              hierarchy={hierarchy}
              isLoading={isLoading}
              onSelect={select}
              selected={selected}
              onDomViewerCreate={(domViewer) => {
                domViewer.expand()
                domViewerRef.current = domViewer
              }}
            />
          </LunaSplitPaneItem>
          <LunaSplitPaneItem minSize={200} weight={layout.weights[1]}>
            <Screenshot
              image={image}
              hierarchy={hierarchy}
              selected={selected}
              onImageViewerCreate={(imageViewer) =>
                (imageViewerRef.current = imageViewer)
              }
              onSelect={select}
            />
          </LunaSplitPaneItem>
          <LunaSplitPaneItem
            minSize={250}
            weight={layout.weights[2]}
            visible={!!selected}
          >
            <Detail selected={selected} />
          </LunaSplitPaneItem>
        </LunaSplitPane>
      </div>
    </div>
  )
})

function changeElType(doc: Document, oldEl: Element, newType: string): Element {
  const newEl = doc.createElement(newType)

  for (const attr of oldEl.attributes) {
    newEl.setAttribute(attr.name, attr.value)
  }

  while (oldEl.firstChild) {
    newEl.appendChild(oldEl.firstChild)
  }

  if (oldEl.parentNode) {
    oldEl.parentNode.replaceChild(newEl, oldEl)
  }

  return newEl
}

function transformHierarchy(hierarchy: Document, windowHierarchy: string) {
  const resourceIds = windowHierarchy.match(/resource-id="([^"]+)"/g) || []
  const resourceIdsMap: Record<string, number> = {}
  each(resourceIds, (resourceId) => {
    const count = resourceIdsMap[resourceId] || 0
    resourceIdsMap[resourceId] = count + 1
  })

  const transformRecursively = (el: Element) => {
    if (!el || el.nodeType !== 1) {
      return
    }
    const className = el.getAttribute('class')
    if (className) {
      el = changeElType(hierarchy, el, className)
    }

    const resourceId = el.getAttribute('resource-id') || ''
    if (resourceId) {
      if (resourceIdsMap[`resource-id="${resourceId}"`] === 1) {
        el.setAttribute('id', resourceId)
      }
    }

    const bounds = el.getAttribute('bounds')
    if (bounds) {
      const match = bounds.match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/)
      if (match) {
        const left = toNum(match[1])
        const top = toNum(match[2])
        const right = toNum(match[3])
        const bottom = toNum(match[4])
        el.setAttribute('x', toStr(left))
        el.setAttribute('y', toStr(top))
        el.setAttribute('width', toStr(right - left))
        el.setAttribute('height', toStr(bottom - top))
      }
    }

    const text = el.getAttribute('text')
    if (text && isEmpty(el.childNodes)) {
      el.appendChild(hierarchy.createTextNode(text))
    } else {
      each(el.childNodes, (child) => transformRecursively(child as Element))
      // for xpath
      // xmldom exposes children as a getter only; assign only when writable.
      try {
        ;(el as any).children = filter(
          el.childNodes,
          (child) => child.nodeType === 1
        )
      } catch {
        // ignore read-only children
      }
    }
  }

  if (hierarchy.documentElement) {
    transformRecursively(hierarchy.documentElement)
  }
}
