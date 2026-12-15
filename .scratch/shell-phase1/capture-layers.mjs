import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const root = 'D:/桌面/AYA/aya'
const outDir = path.join(root, '.scratch/shell-phase1')
mkdirSync(outDir, { recursive: true })

const electron = path.join(root, 'node_modules/electron/dist/electron.exe')
const userData = path.join(outDir, 'user-data')
const child = spawn(
  electron,
  [
    `--user-data-dir=${userData}`,
    '--remote-debugging-port=9224',
    root,
  ],
  { cwd: root, stdio: 'ignore', windowsHide: false }
)

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function pageTarget() {
  const started = Date.now()
  while (Date.now() - started < 25000) {
    try {
      const response = await fetch('http://127.0.0.1:9224/json')
      const targets = await response.json()
      const page = targets.find((item) => item.type === 'page' && item.webSocketDebuggerUrl)
      if (page) {
        return page
      }
    } catch {
      // debugger is not up yet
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
  await sleep(1200)

  const opened = await call('Runtime.evaluate', {
    expression: `(() => {
      const nodes = [...document.querySelectorAll('div,span,li,a,button')]
      const el = nodes.find((node) => node.textContent.trim() === '终端' && node.childElementCount === 0)
      if (!el) return 'missing'
      ;(el.closest('[id]') || el.parentElement || el).click()
      el.click()
      return el.outerHTML.slice(0, 180)
    })()`,
    returnByValue: true,
  })

  await sleep(800)
  const seeded = await call('Runtime.evaluate', {
    expression: `(() => {
      const xterm = document.querySelector('.xterm')
      if (!xterm) return 'no-xterm'
      let node = xterm
      let term = null
      while (node && !term) {
        const key = Object.keys(node).find((name) => name.startsWith('__reactFiber$'))
        let fiber = key ? node[key] : null
        while (fiber) {
          let hook = fiber.memoizedState
          while (hook) {
            const current = hook.memoizedState && hook.memoizedState.current
            if (current && typeof current.writeln === 'function' && typeof current.onRender === 'function') {
              term = current
              break
            }
            hook = hook.next
          }
          if (term) break
          fiber = fiber.return
        }
        node = node.parentElement
      }
      if (!term) return 'no-terminal'
      term.writeln('gpio-136 (                |reset-gpios        ) out lo')
      term.writeln('gpio-141 (                |power-down-gpios   ) out lo')
      term.writeln('gpio-142 (                |power-down-gpios   ) out lo')
      term.writeln('gpio-144 (                |avdd-gpios         ) out lo')
      term.writeln('gpio-172 (                |chip_en            ) out lo')
      term.writeln('gpio-173 (                |reset              ) out lo')
      term.writeln('gpio-174 (                |int_ap             ) in  lo IRQ')
      term.writeln('')
      term.write('ums9370:/ # ')
      return 'seeded rows=' + term.rows
    })()`,
    returnByValue: true,
  })

  await sleep(500)
  const layout = await call('Runtime.evaluate', {
    expression: `(() => {
      const rule = document.querySelector('[class*="promptRule"]')
      const cursor = document.querySelector('.xterm-cursor')
      const header = document.querySelector('[class*="termHeader"]')
      const sheet = document.querySelector('[class*="termSheet"]')
      const box = (el) => el ? el.getBoundingClientRect().toJSON() : null
      return {
        seeded: ${JSON.stringify(seeded.result?.value ?? seeded)},
        opened: ${JSON.stringify(opened.result?.value ?? null)},
        rule: rule ? { top: rule.style.top, opacity: rule.style.opacity, box: box(rule) } : null,
        cursor: box(cursor),
        header: box(header),
        sheet: box(sheet),
        copy: !!document.body.innerText.includes('复制本次输出'),
      }
    })()`,
    returnByValue: true,
  })

  const shot = await call('Page.captureScreenshot', { format: 'png' })
  const file = path.join(outDir, 'layers.png')
  writeFileSync(file, Buffer.from(shot.data, 'base64'))
  console.log(JSON.stringify(layout.result?.value ?? layout, null, 2))
  console.log(file)
  ws.close()
} finally {
  spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
}
