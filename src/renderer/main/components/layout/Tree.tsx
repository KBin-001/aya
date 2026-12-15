import { observer } from 'mobx-react-lite'
import Style from './Tree.module.scss'
import DomViewer from 'luna-dom-viewer'
import store from '../../store'
import className from 'licia/className'
import { JSX, useEffect, useMemo, useRef, useState } from 'react'
import xpath from 'licia/xpath'
import copy from 'licia/copy'
import { Document, Element } from '@xmldom/xmldom'
import { t } from 'common/util'
import CopyButton from 'share/renderer/components/CopyButton'

interface IProps {
  hierarchy?: Document
  selected: Element | null
  isLoading: boolean
  onSelect?: (el: Element) => void
  onDomViewerCreate?: (domViewer: DomViewer) => void
}

function elementChildren(el: Element): Element[] {
  const out: Element[] = []
  const nodes = el.childNodes
  for (let i = 0; i < nodes.length; i++) {
    const child = nodes[i]
    if (child && child.nodeType === 1) out.push(child as Element)
  }
  return out
}

function shortName(el: Element) {
  const cls = el.getAttribute('class') || el.tagName || ''
  const parts = cls.split('.')
  return parts[parts.length - 1] || cls
}

function collectElements(root: Element, out: Element[] = []) {
  out.push(root)
  for (const child of elementChildren(root)) collectElements(child, out)
  return out
}

export default observer(function Tree(props: IProps) {
  const treeRef = useRef<HTMLDivElement>(null)
  const [collapsed, setCollapsed] = useState<Set<Element>>(new Set())
  const selectedRef = useRef<HTMLDivElement>(null)

  const root = props.hierarchy?.documentElement as Element | undefined

  useEffect(() => {
    setCollapsed(new Set())
  }, [props.hierarchy])

  useEffect(() => {
    if (!props.onDomViewerCreate) return
    const api = {
      expand() {
        setCollapsed(new Set())
      },
      collapse() {
        if (!root) return
        const next = new Set<Element>()
        for (const el of collectElements(root)) {
          if (elementChildren(el).length) next.add(el)
        }
        // keep the root open so the first level stays visible
        next.delete(root)
        setCollapsed(next)
      },
      select() {
        selectedRef.current?.scrollIntoView({ block: 'nearest' })
      },
    }
    props.onDomViewerCreate(api as unknown as DomViewer)
  }, [props.hierarchy, root])

  useEffect(() => {
    if (!props.selected || !root) return
    // reveal ancestors when selection comes from the screenshot
    setCollapsed((prev) => {
      let changed = false
      const next = new Set(prev)
      let parent = props.selected?.parentNode as Element | null
      while (parent && parent.nodeType === 1) {
        if (next.delete(parent)) changed = true
        parent = parent.parentNode as Element | null
      }
      return changed ? next : prev
    })
  }, [props.selected, root])

  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: 'nearest' })
  }, [props.selected, collapsed])

  const path = props.selected
    ? xpath(props.selected as any, true).replace(/@id=/g, '@resource-id=')
    : ''

  const showAttr = !!store.layout.attribute

  const rows = useMemo(() => {
    if (!root) return [] as JSX.Element[]
    const out: JSX.Element[] = []

    const render = (el: Element, depth: number) => {
      const kids = elementChildren(el)
      const isCollapsed = collapsed.has(el)
      const isSelected = props.selected === el
      const text = el.getAttribute('text') || ''
      const resourceId = el.getAttribute('resource-id') || ''
      const extras: string[] = []
      if (showAttr) {
        for (let i = 0; i < el.attributes.length; i++) {
          const attr = el.attributes[i]
          if (!attr.value) continue
          if (IGNORE_ATTRS.includes(attr.name) || attr.name === 'text' || attr.name === 'resource-id' || attr.name === 'class') continue
          extras.push(attr.name + '=' + attr.value)
        }
      }
      out.push(
        <div
          key={out.length}
          ref={isSelected ? selectedRef : undefined}
          className={className(Style.node, { [Style.nodeSelected]: isSelected })}
          style={{ paddingLeft: 8 + depth * 16 }}
          onClick={() => props.onSelect?.(el)}
        >
          <button
            type="button"
            className={className(Style.caret, { [Style.caretHidden]: kids.length === 0 })}
            aria-label={isCollapsed ? '展开' : '折叠'}
            onClick={(e) => {
              e.stopPropagation()
              if (!kids.length) return
              setCollapsed((prev) => {
                const next = new Set(prev)
                if (next.has(el)) next.delete(el)
                else next.add(el)
                return next
              })
            }}
          >
            {kids.length ? (isCollapsed ? '▸' : '▾') : ''}
          </button>
          <span className={Style.nodeName}>{shortName(el)}</span>
          {text ? <span className={Style.nodeText}>{text}</span> : null}
          {resourceId ? <span className={Style.nodeId}>{resourceId}</span> : null}
          {extras.length ? <span className={Style.nodeAttr}>{extras.join('  ')}</span> : null}
        </div>
      )
      if (!isCollapsed) {
        for (const child of kids) render(child, depth + 1)
      }
    }

    render(root, 0)
    return out
  }, [root, collapsed, props.selected, showAttr, props.onSelect])

  let content: JSX.Element | null = null
  if (props.isLoading) {
    content = (
      <div className={Style.empty}>
        <div className={Style.emptyTitle}>正在读取布局</div>
        <div className={Style.emptyDesc}>正在获取界面层级…</div>
      </div>
    )
  } else if (!props.hierarchy) {
    content = (
      <div className={Style.empty}>
        <div className={Style.emptyTitle}>暂无布局</div>
        <div className={Style.emptyDesc}>刷新后显示界面层级。当前没有可展示的布局数据。</div>
      </div>
    )
  } else {
    content = <div className={Style.nodes}>{rows}</div>
  }

  return (
    <div className={Style.container} ref={treeRef}>
      <div className={Style.tree}>{content}</div>
      <div className={Style.xpathContainer}>
        <div className={Style.xpath}>{path || t('componentNotSelected')}</div>
        <CopyButton
          onClick={() => {
            if (path) {
              copy(path)
            }
          }}
        />
      </div>
    </div>
  )
})

const IGNORE_ATTRS = ['id', 'text', 'class', 'x', 'y', 'width', 'height', 'bounds']
