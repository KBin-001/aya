// Pure migration/normalisation functions for the configuration model. These
// turn legacy payloads (the old renderer localStorage arrays, or a stored
// document in an unknown shape) into a clean IDocument. Everything here is
// deterministic given the same input and an injected id generator, so it is
// unit-testable in plain Node.

import uuid from 'licia/uuid'
import {
  ICustomCommand,
  IDocument,
  isUuid,
  SCENE_DOMAIN,
} from './types'
import type { IScene } from '../types'

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Normalise a legacy history/favorites array into a deduplicated, trimmed,
 * non-empty list. History is additionally capped at `limit`.
 */
export function normalizeCommandList(
  raw: unknown,
  limit?: number,
): string[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of raw) {
    if (typeof item !== 'string') {
      continue
    }
    const command = item.trim()
    if (!command || seen.has(command)) {
      continue
    }
    seen.add(command)
    out.push(command)
    if (limit !== undefined && out.length >= limit) {
      break
    }
  }
  return out
}

export interface INormalizeCommandsOptions {
  /** Validates a command; defaults to "any non-empty string". */
  validate?: (command: string) => boolean
  /** Generates ids for entries that lack one; defaults to a UUID. */
  nextId?: () => string
}

/**
 * Normalise legacy custom-command entries. Entries with an invalid command or
 * an empty title are dropped; a missing id is filled from `nextId`.
 */
export function normalizeCustomCommands(
  raw: unknown,
  options: INormalizeCommandsOptions = {},
): ICustomCommand[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const validate = options.validate || ((command: string) => command.trim() !== '')
  const nextId = options.nextId || uuid

  const seen = new Set<string>()
  const out: ICustomCommand[] = []
  for (const entry of raw) {
    if (!isPlainObject(entry)) {
      continue
    }
    const title = typeof entry.title === 'string' ? entry.title.trim() : ''
    const command = typeof entry.command === 'string' ? entry.command : ''
    if (!title || !validate(command)) {
      continue
    }
    let id = typeof entry.id === 'string' ? entry.id.trim() : ''
    if (!id) {
      id = nextId()
    }
    if (seen.has(id)) {
      continue
    }
    seen.add(id)
    out.push({ id, title, command })
  }
  return out
}

/**
 * Coerce any stored value into a valid document for `domain`. A value that is
 * already a document is unwrapped first; a bare legacy array is upgraded. Array
 * shell domains get their list normalised; anything unrecognised yields an
 * empty document.
 */
export function normalizeDocument(
  domain: string,
  raw: unknown,
  options: INormalizeCommandsOptions = {},
): IDocument {
  let data: unknown = raw
  let id = domain
  let updatedAt = 0
  let deleted = false

  if (isPlainObject(raw) && raw.domain === domain && 'data' in raw) {
    data = raw.data
    id = typeof raw.id === 'string' ? raw.id : domain
    updatedAt = typeof raw.updatedAt === 'number' ? raw.updatedAt : 0
    deleted = raw.deleted === true
  }

  if (domain === 'shell.history') {
    return {
      domain,
      id,
      updatedAt,
      deleted,
      data: normalizeCommandList(data, 50),
    }
  }
  if (domain === 'shell.favorites') {
    return {
      domain,
      id,
      updatedAt,
      deleted,
      data: normalizeCommandList(data),
    }
  }
  if (domain === 'shell.customCommands') {
    return {
      domain,
      id,
      updatedAt,
      deleted,
      data: normalizeCustomCommands(data, options),
    }
  }
  return { domain, id, updatedAt, deleted, data }
}

/**
 * Convert an on-disk scene (with files referenced by name in its steps) into a
 * document whose `data` carries `attachments` (name -> sha256). Pure: the
 * caller computes the hashes.
 */
export function sceneToDocument(
  scene: IScene,
  attachments: Record<string, string> = {},
): IDocument {
  return {
    domain: SCENE_DOMAIN,
    id: scene.id,
    updatedAt: Date.now(),
    deleted: false,
    data: {
      ...scene,
      attachments,
    },
  }
}

/** Recover the IScene payload from a scene document (drops `attachments`). */
export function documentToScene(doc: IDocument): IScene {
  const data = isPlainObject(doc.data) ? doc.data : {}
  const scene = { ...data } as Record<string, unknown> & IScene
  delete (scene as Record<string, unknown>).attachments
  return scene as IScene
}

/** Ensure a scene has a UUID id; a hand-typed legacy id becomes the slug. */
export function ensureSceneUuid(scene: IScene): IScene {
  if (isUuid(scene.id)) {
    return scene
  }
  const slug = scene.slug || scene.id
  return {
    ...scene,
    id: uuid(),
    slug,
  }
}
