import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const root = 'D:/桌面/AYA/aya'
const outDir = path.join(root, '.scratch/shell-phase1')
mkdirSync(outDir, { recursive: true })
const electron = path.join(root, 'node_modules/electron/dist/electron.exe')
const child = spawn(
  electron,
  ['--remote-debugging-port=9224', root],
  { cwd: root, stdio: 'ignore' }
)

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function pageTarget() {
  const started = Date.now()
  while (Date.now() - started < 20000) {
    try {
      const response = await fetch('http://127.0.0.1:9224/json')
      const targets = await response.json()
      const page = targets.find((item) => item.type === 'page' && item.webSocketDebuggerUrl)
      if (page) return page
    } catch {
      // not ready
    }
    await sleep(400)
  }
  throw new Error('debugger page not found')
}

function cdp(ws) {
  let id = 0
  const pending = new Map()
  ws.addEventListener('message', (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message)
      pending.delete(message.id)
    }
  })
  return (method, params = {}) =>
    new Promise((resolve, reject) => {
      const callId = ++id
      const timer = setTimeout(() => {
        pending.delete(callId)
        reject(new Error(`timeout ${method}`))
      }, 8000)
      pending.set(callId, (message) => {
        clearTimeout(timer)
        if (message.error) {
          reject(new Error(JSON.stringify(message.error)))
          return
        }
        resolve(message.result)
      })
      ws.send(JSON.stringify({ id: callId, method, params }))
    })
}

try {
  const page = await pageTarget()
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve)
    ws.addEventListener('error', reject)
  })
  const call = cdp(ws)
  await call('Runtime.enable')
  await call('DOM.enable')
  await call('CSS.enable')
  await sleep(1500)
  const info = await call('Runtime.evaluate', {
    expression: `(() => {
      const nodes = [...document.body.childNodes].map((node) => ({
        name: node.nodeName,
        className: node.className || '',
        text: (node.textContent || '').slice(0, 180),
      }))
      const styles = [...document.querySelectorAll('style')].map((node) => ({
        parent: node.parentElement && node.parentElement.tagName,
        display: getComputedStyle(node).display,
        text: (node.textContent || '').slice(0, 80),
      }))
      const probe = document.createElement('div')
      document.body.appendChild(probe)
      const bar = document.querySelector('.cet-titlebar')
      const before = getComputedStyle(probe).display
      const barBefore = getComputedStyle(bar).display
      const sheets = [...document.styleSheets]
      for (const sheet of sheets) {
        try { sheet.disabled = true } catch { /* ignore */ }
      }
      const after = getComputedStyle(probe).display
      const barAfter = getComputedStyle(bar).display
      const headAfter = getComputedStyle(document.head).display
      const bodyMargin = getComputedStyle(document.body).margin
      const probeNamespace = probe.namespaceURI
      for (const sheet of sheets) {
        try { sheet.disabled = false } catch { /* ignore */ }
      }
      probe.remove()
      const probeInfo = {
        before,
        after,
        barBefore,
        barAfter,
        headAfter,
        bodyMargin,
        probeNamespace,
        sheets: sheets.map((sheet) => ({
          href: sheet.href,
          disabled: sheet.disabled,
          rules: sheet.cssRules ? sheet.cssRules.length : -1,
        })),
      }
      const style = document.querySelector('style')
      const hits = []
      for (const sheet of document.styleSheets) {
        let rules
        try { rules = sheet.cssRules } catch (error) {
          hits.push('blocked ' + (sheet.href || 'inline'))
          continue
        }
        const walk = (list) => {
          for (const rule of list) {
            if (rule.cssRules) walk(rule.cssRules)
            if (!rule.selectorText || !rule.style || !rule.style.display) continue
            try {
              if (style.matches(rule.selectorText) || document.head.matches(rule.selectorText)) {
                hits.push(rule.selectorText + ' => ' + rule.style.display + ' @ ' + (sheet.href || 'inline'))
              }
            } catch {
              // ignore invalid selectors
            }
          }
        }
        walk(rules)
      }
      return {
        probeInfo,
        href: location.href,
        contentType: document.contentType,
        compatMode: document.compatMode,
        doctype: document.doctype && document.doctype.name,
        headDisplay: getComputedStyle(document.head).display,
        styleDisplay: getComputedStyle(style).display,
        styleRects: style.getClientRects().length,
        headRects: document.head.getClientRects().length,
        hits,
        nodes,
      }
    })()`,
    returnByValue: true,
  })
  console.log(JSON.stringify(info.result?.value ?? info, null, 2))
  const iframeProbe = await call('Runtime.evaluate', {
    expression: `(async () => {
      const frame = document.createElement('iframe')
      frame.srcdoc = '<!DOCTYPE html><html><head></head><body><div id="d">x</div><style id="s">x{}</style></body></html>'
      document.body.appendChild(frame)
      await new Promise((resolve) => { frame.onload = resolve })
      const doc = frame.contentDocument
      const view = frame.contentWindow
      const result = {
        div: view.getComputedStyle(doc.getElementById('d')).display,
        style: view.getComputedStyle(doc.getElementById('s')).display,
        head: view.getComputedStyle(doc.head).display,
        bodyMargin: view.getComputedStyle(doc.body).margin,
      }
      frame.remove()
      return result
    })()`,
    awaitPromise: true,
    returnByValue: true,
  })
  console.log(JSON.stringify(iframeProbe.result?.value ?? iframeProbe, null, 2))
  const doc = await call('DOM.getDocument', { depth: 1 })
  const head = await call('DOM.querySelector', {
    nodeId: doc.root.nodeId,
    selector: 'head',
  })
  const div = await call('DOM.querySelector', {
    nodeId: doc.root.nodeId,
    selector: 'div',
  })
  const divMatched = await call('CSS.getMatchedStylesForNode', { nodeId: div.nodeId })
  const divDisplay = (divMatched.matchedCSSRules || [])
    .filter((entry) => (entry.rule?.style?.cssProperties || []).some((prop) => prop.name === 'display'))
    .map((entry) => ({
      origin: entry.rule.origin,
      selector: entry.rule.selectorList?.text,
      value: entry.rule.style.cssProperties.find((prop) => prop.name === 'display')?.value,
    }))
  console.log(JSON.stringify({ divDisplay }, null, 2))
  const matched = await call('CSS.getMatchedStylesForNode', { nodeId: head.nodeId })
  const rules = (matched.matchedCSSRules || []).map((entry) => ({
    origin: entry.rule?.origin,
    selector: entry.rule?.selectorList?.text,
    props: (entry.rule?.style?.cssProperties || []).map((prop) => prop.name + ':' + prop.value).slice(0, 6),
  }))
  console.log(JSON.stringify({
    keys: Object.keys(matched),
    count: rules.length,
    rules: rules.slice(0, 20),
  }, null, 2))
  const shot = await call('Page.captureScreenshot', { format: 'png' })
  const file = path.join(outDir, 'compiled.png')
  writeFileSync(file, Buffer.from(shot.data, 'base64'))
  console.log(file)
  ws.close()
} finally {
  spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
}
