// Renderer-side access to the shell domain documents (history / favorites /
// custom commands). These now live in the main process FileStore
// (userData/data/shell.json) instead of localStorage, so they can be exported,
// imported and later synced. This module also migrates the legacy localStorage
// keys on first access.

import {
  IDocument,
  SHELL_CUSTOM_COMMANDS_DOMAIN,
  SHELL_FAVORITES_DOMAIN,
  SHELL_HISTORY_DOMAIN,
} from 'common/config/types'
import { normalizeDocument } from 'common/config/migrate'
import { isShellCommand } from '../components/shell/commands'

const LEGACY_KEYS: Record<string, string> = {
  [SHELL_HISTORY_DOMAIN]: 'aya.shell.history',
  [SHELL_FAVORITES_DOMAIN]: 'aya.shell.favorites',
  [SHELL_CUSTOM_COMMANDS_DOMAIN]: 'aya.shell.customCommands',
}

function normalize(domain: string, data: unknown): IDocument {
  if (domain === SHELL_CUSTOM_COMMANDS_DOMAIN) {
    return normalizeDocument(domain, data, { validate: isShellCommand })
  }
  return normalizeDocument(domain, data)
}

/**
 * Load one shell domain document. If the store is still empty and a legacy
 * localStorage key exists, the legacy value is promoted into the store and the
 * key is cleared, so old installs upgrade seamlessly. A non-empty store always
 * wins over legacy data.
 */
export async function loadShellDocument(domain: string): Promise<IDocument> {
  let stored = await main.getShellStore(domain)
  const storedData =
    stored && typeof stored === 'object' ? stored.data : undefined
  const hasStored = Array.isArray(storedData) && storedData.length > 0

  const legacyKey = LEGACY_KEYS[domain]
  if (legacyKey) {
    const raw = localStorage.getItem(legacyKey)
    if (raw) {
      try {
        const parsed = JSON.parse(raw)
        if (!hasStored && Array.isArray(parsed) && parsed.length) {
          stored = normalize(domain, parsed)
          stored.updatedAt = Date.now()
          await main.setShellStore(domain, stored)
        }
      } catch {
        // Unreadable legacy value: just drop the key.
      }
      localStorage.removeItem(legacyKey)
    }
  }

  return normalize(domain, stored)
}

/** Persist one shell domain document. */
export async function saveShellDocument(doc: IDocument): Promise<void> {
  await main.setShellStore(doc.domain, { ...doc, updatedAt: Date.now() })
}
