import path from 'node:path'
import fs from 'fs-extra'
import { createHash } from 'crypto'
import { dialog } from 'electron'
import log from 'share/common/log'
import { handleEvent } from 'share/main/lib/util'
import { getScenesDir } from './scene'
import { getSettingsStore, getShellStore } from './store'
import { createZip, readZip } from './zip'
import {
  CONFIG_SCHEMA_VERSION,
  EXPORT_FORMAT,
  IExportEnvelope,
  IDocument,
  SCENE_DOMAIN,
  SETTINGS_DOMAIN,
  SHELL_CUSTOM_COMMANDS_DOMAIN,
  SHELL_FAVORITES_DOMAIN,
} from 'common/config/types'
import {
  documentToScene,
  ensureSceneUuid,
  normalizeCommandList,
  normalizeCustomCommands,
  normalizeDocument,
  sceneToDocument,
} from 'common/config/migrate'
import {
  IConfigImportMode,
  IExportConfigResult,
  IImportConfigResult,
  IScene,
} from 'common/types'
import pkg from '../../../package.json'

const logger = log('config')

// Settings that describe the local machine rather than the user's
// preferences, and therefore must never travel in an export file.
const MACHINE_LOCAL_SETTINGS = ['adbPath', 'openAtLogin']

function sha256(data: Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

interface ISceneAttachment {
  name: string
  hash: string
  data: Buffer
}

async function collectSceneAttachments(
  sceneDir: string,
  scene: IScene,
): Promise<ISceneAttachment[]> {
  const out: ISceneAttachment[] = []
  const seen = new Set<string>()
  for (const step of scene.steps || []) {
    const name = (step as any).apk || (step as any).src
    if (!name || typeof name !== 'string' || path.isAbsolute(name)) {
      continue
    }
    if (seen.has(name)) {
      continue
    }
    seen.add(name)
    const file = path.join(sceneDir, name)
    if (!(await fs.pathExists(file))) {
      continue
    }
    const data = await fs.readFile(file)
    out.push({ name, hash: sha256(data), data })
  }
  return out
}

async function buildSettingsDocument(): Promise<IDocument> {
  const raw = (getSettingsStore() as unknown as { _data: Record<string, any> })
    ._data
  const data: Record<string, any> = {}
  for (const key of Object.keys(raw)) {
    if (key === 'version' || MACHINE_LOCAL_SETTINGS.includes(key)) {
      continue
    }
    data[key] = raw[key]
  }
  return {
    domain: SETTINGS_DOMAIN,
    id: SETTINGS_DOMAIN,
    updatedAt: Date.now(),
    deleted: false,
    data,
  }
}

async function collectDocuments(): Promise<{
  documents: IDocument[]
  files: Array<{ name: string; data: Buffer }>
}> {
  const documents: IDocument[] = []
  const files: Array<{ name: string; data: Buffer }> = []
  const seenHashes = new Set<string>()

  documents.push(await buildSettingsDocument())

  const shellStore = getShellStore()
  documents.push(
    normalizeDocument(
      SHELL_FAVORITES_DOMAIN,
      shellStore.get(SHELL_FAVORITES_DOMAIN),
    ),
    normalizeDocument(
      SHELL_CUSTOM_COMMANDS_DOMAIN,
      shellStore.get(SHELL_CUSTOM_COMMANDS_DOMAIN),
    ),
  )

  const scenesDir = getScenesDir()
  if (await fs.pathExists(scenesDir)) {
    const entries = await fs.readdir(scenesDir, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isDirectory()) {
        continue
      }
      const sceneFile = path.join(scenesDir, entry.name, 'scene.json')
      if (!(await fs.pathExists(sceneFile))) {
        continue
      }
      let scene: IScene | null = null
      try {
        scene = await fs.readJson(sceneFile)
      } catch {
        scene = null
      }
      if (!scene || !scene.id || !Array.isArray(scene.steps)) {
        continue
      }
      const attachments = await collectSceneAttachments(
        path.join(scenesDir, entry.name),
        scene,
      )
      const byName: Record<string, string> = {}
      for (const attachment of attachments) {
        byName[attachment.name] = `sha256:${attachment.hash}`
        if (!seenHashes.has(attachment.hash)) {
          seenHashes.add(attachment.hash)
          files.push({
            name: `files/${attachment.hash}`,
            data: attachment.data,
          })
        }
      }
      documents.push(sceneToDocument(scene, byName))
    }
  }

  return { documents, files }
}

const exportConfig = async (): Promise<IExportConfigResult> => {
  const { documents, files } = await collectDocuments()
  const envelope: IExportEnvelope = {
    format: EXPORT_FORMAT,
    schemaVersion: CONFIG_SCHEMA_VERSION,
    appVersion: pkg.version,
    exportedAt: new Date().toISOString(),
    documents,
  }

  const result = await dialog.showSaveDialog({
    title: '导出配置',
    defaultPath: `aya-config-${Date.now()}.zip`,
    filters: [{ name: 'AYA 配置文件', extensions: ['zip'] }],
  })
  if (result.canceled || !result.filePath) {
    return { filePath: '', included: [] }
  }

  const zip = createZip([
    { name: 'manifest.json', data: Buffer.from(JSON.stringify(envelope), 'utf8') },
    ...files,
  ])
  await fs.writeFile(result.filePath, zip)

  return { filePath: result.filePath, included: documents.map((d) => d.domain) }
}

async function applySettings(doc: IDocument) {
  const settingsStore = getSettingsStore()
  const data = doc.data && typeof doc.data === 'object' ? doc.data : {}
  for (const key of Object.keys(data)) {
    if (key === 'version' || MACHINE_LOCAL_SETTINGS.includes(key)) {
      continue
    }
    settingsStore.set(key, data[key])
  }
}

function mergeCommands(
  local: IDocument,
  incoming: IDocument,
): IDocument {
  const localItems = normalizeCustomCommands(local.data)
  const incomingItems = normalizeCustomCommands(incoming.data)
  const byId = new Map<string, any>()
  for (const item of localItems) {
    byId.set(item.id, item)
  }
  for (const item of incomingItems) {
    if (!byId.has(item.id)) {
      byId.set(item.id, item)
    }
  }
  return {
    ...incoming,
    updatedAt: Date.now(),
    data: Array.from(byId.values()),
  }
}

function mergeLists(local: IDocument, incoming: IDocument): IDocument {
  const merged = Array.from(
    new Set([...normalizeCommandList(local.data), ...normalizeCommandList(incoming.data)]),
  )
  return { ...incoming, updatedAt: Date.now(), data: merged }
}

async function applyScene(
  doc: IDocument,
  mode: IConfigImportMode,
  files: Map<string, Buffer>,
) {
  let scene = documentToScene(doc)
  scene = ensureSceneUuid(scene)
  const sceneDir = path.join(getScenesDir(), scene.id)

  if (mode === 'merge' && (await fs.pathExists(sceneDir))) {
    return
  }

  await fs.ensureDir(sceneDir)
  await fs.writeJson(path.join(sceneDir, 'scene.json'), scene, { spaces: 2 })

  const attachments =
    doc.data && typeof doc.data === 'object' ? doc.data.attachments : null
  if (attachments && typeof attachments === 'object') {
    for (const name of Object.keys(attachments)) {
      const hash = attachments[name]
      if (typeof hash !== 'string' || !hash.startsWith('sha256:')) {
        continue
      }
      const entry = files.get(`files/${hash.slice('sha256:'.length)}`)
      if (!entry) {
        continue
      }
      const safeName = path.basename(name)
      if (!safeName) {
        continue
      }
      await fs.writeFile(path.join(sceneDir, safeName), entry)
    }
  }
}

async function applyDocument(
  doc: IDocument,
  mode: IConfigImportMode,
  files: Map<string, Buffer>,
): Promise<boolean> {
  if (!doc || typeof doc !== 'object') {
    return false
  }
  switch (doc.domain) {
    case SETTINGS_DOMAIN:
      await applySettings(doc)
      return true
    case SHELL_FAVORITES_DOMAIN: {
      const shellStore = getShellStore()
      if (mode === 'replace') {
        shellStore.set(
          SHELL_FAVORITES_DOMAIN,
          normalizeDocument(SHELL_FAVORITES_DOMAIN, doc.data),
        )
      } else {
        const local = normalizeDocument(
          SHELL_FAVORITES_DOMAIN,
          shellStore.get(SHELL_FAVORITES_DOMAIN),
        )
        shellStore.set(
          SHELL_FAVORITES_DOMAIN,
          mergeLists(local, normalizeDocument(SHELL_FAVORITES_DOMAIN, doc.data)),
        )
      }
      return true
    }
    case SHELL_CUSTOM_COMMANDS_DOMAIN: {
      const shellStore = getShellStore()
      if (mode === 'replace') {
        shellStore.set(
          SHELL_CUSTOM_COMMANDS_DOMAIN,
          normalizeDocument(SHELL_CUSTOM_COMMANDS_DOMAIN, doc.data),
        )
      } else {
        const local = normalizeDocument(
          SHELL_CUSTOM_COMMANDS_DOMAIN,
          shellStore.get(SHELL_CUSTOM_COMMANDS_DOMAIN),
        )
        shellStore.set(
          SHELL_CUSTOM_COMMANDS_DOMAIN,
          mergeCommands(
            local,
            normalizeDocument(SHELL_CUSTOM_COMMANDS_DOMAIN, doc.data),
          ),
        )
      }
      return true
    }
    case SCENE_DOMAIN:
      await applyScene(doc, mode, files)
      return true
    default:
      return false
  }
}

const importConfig = async (
  mode: IConfigImportMode,
): Promise<IImportConfigResult> => {
  const result = await dialog.showOpenDialog({
    title: '导入配置',
    properties: ['openFile'],
    filters: [{ name: 'AYA 配置文件', extensions: ['zip'] }],
  })
  if (result.canceled || !result.filePaths[0]) {
    return { mode, cancelled: true, imported: 0, skipped: 0 }
  }

  const buf = await fs.readFile(result.filePaths[0])
  const files = readZip(buf)
  const manifest = files.get('manifest.json')
  if (!manifest) {
    throw new Error('不是有效的 AYA 配置文件')
  }

  let envelope: IExportEnvelope
  try {
    envelope = JSON.parse(manifest.toString('utf8'))
  } catch {
    throw new Error('不是有效的 AYA 配置文件')
  }
  if (envelope.format !== EXPORT_FORMAT) {
    throw new Error('不是有效的 AYA 配置文件')
  }

  let imported = 0
  let skipped = 0
  for (const doc of envelope.documents || []) {
    if (await applyDocument(doc, mode, files)) {
      imported++
    } else {
      skipped++
    }
  }

  return { mode, cancelled: false, imported, skipped }
}

export function init() {
  logger.info('init')

  handleEvent('exportConfig', exportConfig)
  handleEvent('importConfig', importConfig)
}
