// One-command dev startup: renderer Vite server + fast esbuild watch for
// main/preload + Electron with auto-restart on main/preload rebuild.
//   npm run dev            start everything
//   npm run dev -- --inspect   also expose the main-process inspector on :9229
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const require = createRequire(import.meta.url)
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const electronPath = require('electron')
const esbuild = require('esbuild')

const isWindows = process.platform === 'win32'
const alias = {
  common: path.join(rootDir, 'src/common'),
  share: path.join(rootDir, 'src/share'),
}

// Vite normally provides these replacements; esbuild needs them explicitly.
const commonDefine = {
  'import.meta.env.MODE': '"development"',
  'process.env.NODE_ENV': '"development"',
}

// In CJS output `import.meta.url` is otherwise an empty object.
const importMetaUrlPlugin = {
  name: 'import-meta-url',
  setup(build) {
    build.onLoad({ filter: /[\\/]src[\\/].*\.ts$/ }, async (args) => {
      let contents = await fs.readFile(args.path, 'utf8')
      if (contents.includes('import.meta.url')) {
        contents = contents.replaceAll(
          'import.meta.url',
          'require("url").pathToFileURL(__filename).href'
        )
      }
      return { contents, loader: 'ts' }
    })
  },
}

function bundleOptions(entry, outfile) {
  return {
    entryPoints: [path.join(rootDir, entry)],
    outfile: path.join(rootDir, outfile),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron'],
    alias,
    define: commonDefine,
    plugins: [importMetaUrlPlugin],
    logLevel: 'warning',
  }
}

const watchers = []
let electron = null
let stopping = false
let restarting = false
let restartTimer = null
let rendererServer = null

function log(msg) {
  console.log(`[dev] ${msg}`)
}

function createWatcher(name, entry, outfile) {
  let started = false
  let resolveReady
  const ready = new Promise((resolve) => (resolveReady = resolve))
  const notifyPlugin = {
    name: `${name}-notify`,
    setup(build) {
      build.onEnd((result) => {
        if (result.errors.length > 0) return
        if (!started) {
          started = true
          log(`${name} built -> ${outfile}`)
          resolveReady()
        } else if (!stopping) {
          scheduleRestart(`${name} changed`)
        }
      })
    },
  }
  const ctxPromise = esbuild
    .context({
      ...bundleOptions(entry, outfile),
      plugins: [importMetaUrlPlugin, notifyPlugin],
    })
    .then(async (ctx) => {
      await ctx.watch()
      return ctx
    })
  watchers.push(ctxPromise)
  return { ready, ctxPromise }
}

function startElectron() {
  const mainFile = path.join(rootDir, 'dist/main/index.js')
  const args = []
  if (process.argv.includes('--inspect')) {
    args.push('--inspect=9229')
  }
  args.push(mainFile)
  electron = spawn(electronPath, args, {
    cwd: rootDir,
    stdio: 'inherit',
    env: process.env,
  })
  electron.on('exit', (code) => {
    electron = null
    if (!stopping && !restarting) {
      // User closed the app window: stop the dev session as well.
      shutdown(code ?? 0)
    }
  })
}

function killElectron() {
  const child = electron
  if (!child || child.exitCode !== null) return Promise.resolve()
  return new Promise((resolve) => {
    child.once('exit', () => resolve())
    if (isWindows) {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
      })
    } else {
      child.kill('SIGTERM')
    }
  })
}

function scheduleRestart(reason) {
  if (stopping || restartTimer) return
  log(`${reason}, restarting Electron...`)
  restartTimer = setTimeout(async () => {
    restartTimer = null
    restarting = true
    try {
      await killElectron()
      if (!stopping) startElectron()
    } finally {
      restarting = false
    }
  }, 120)
}

async function shutdown(code = 0) {
  if (stopping) return
  stopping = true
  if (restartTimer) clearTimeout(restartTimer)
  await killElectron()
  for (const ctxPromise of watchers) {
    try {
      const ctx = await ctxPromise
      await ctx.dispose()
    } catch {
      // ignore
    }
  }
  if (rendererServer) {
    try {
      await rendererServer.close()
    } catch {
      // ignore
    }
  }
  process.exit(code)
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))

const startedAt = Date.now()
const main = createWatcher('main', 'src/main/index.ts', 'dist/main/index.js')
const preload = createWatcher(
  'preload',
  'src/preload/index.ts',
  'dist/preload/index.js'
)

try {
  rendererServer = await createServer({
    root: rootDir,
    configFile: path.join(rootDir, 'vite.config.ts'),
    server: { port: 8080, strictPort: true },
  })
  await Promise.all([rendererServer.listen(), main.ready, preload.ready])
} catch (err) {
  console.error(`[dev] startup failed: ${err?.message || err}`)
  await shutdown(1)
}

log(`renderer ready at http://localhost:8080 (${Date.now() - startedAt}ms)`)
log('starting Electron...')
startElectron()
