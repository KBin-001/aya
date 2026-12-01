// Shared configuration model: the "domain document" schema used by local
// persistence, one-click export/import and (later) sync. This module is pure —
// no Electron, Node or DOM imports — so it can be unit-tested in plain Node.

/** Identifiers of the synchronisable configuration domains. */
export const SHELL_HISTORY_DOMAIN = 'shell.history'
export const SHELL_FAVORITES_DOMAIN = 'shell.favorites'
export const SHELL_CUSTOM_COMMANDS_DOMAIN = 'shell.customCommands'
export const SETTINGS_DOMAIN = 'settings'
export const SCENE_DOMAIN = 'scene'

/** Current schema version of a single document and of the export envelope. */
export const CONFIG_SCHEMA_VERSION = 1
/** Discriminator stamped into every export file. */
export const EXPORT_FORMAT = 'aya-config'

/** A user-created terminal command (shell.customCommands domain). */
export interface ICustomCommand {
  id: string
  title: string
  command: string
}

/**
 * A single synchronisable document. `id` is unique within `domain`; for the
 * single-document domains (settings, shell.history, shell.favorites,
 * shell.customCommands) it equals the domain name, while every scene is its own
 * document keyed by its UUID.
 */
export interface IDocument {
  domain: string
  id: string
  /** Millisecond epoch timestamp of the last write. */
  updatedAt: number
  /** Tombstone for deletions (retained so sync can propagate deletes). */
  deleted: boolean
  /** Domain-specific payload. */
  data: any
}

/** The envelope wrapping every export file (manifest.json inside the zip). */
export interface IExportEnvelope {
  format: string
  schemaVersion: number
  appVersion: string
  exportedAt: string
  documents: IDocument[]
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** True when `value` looks like a generated UUID (not a hand-typed slug). */
export function isUuid(value: string): boolean {
  return UUID_RE.test(value)
}

/** A fresh, empty document for one of the array-backed shell domains. */
export function emptyDocument(domain: string): IDocument {
  return {
    domain,
    id: domain,
    updatedAt: 0,
    deleted: false,
    data: [],
  }
}
