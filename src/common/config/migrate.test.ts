import { describe, expect, it } from 'vitest'
import {
  documentToScene,
  ensureSceneUuid,
  normalizeCommandList,
  normalizeCustomCommands,
  normalizeDocument,
  sceneToDocument,
} from './migrate'
import { isUuid } from './types'

describe('normalizeCommandList', () => {
  it('returns [] for non-arrays', () => {
    expect(normalizeCommandList(null)).toEqual([])
    expect(normalizeCommandList('x')).toEqual([])
    expect(normalizeCommandList({})).toEqual([])
  })

  it('trims, deduplicates and drops empty/duplicate entries', () => {
    expect(normalizeCommandList([' ls ', '', 'ls', 1, '  pwd  '])).toEqual([
      'ls',
      'pwd',
    ])
  })

  it('caps at the given limit', () => {
    expect(normalizeCommandList(['a', 'b', 'c'], 2)).toEqual(['a', 'b'])
  })
})

describe('normalizeCustomCommands', () => {
  const validate = (command: string) => command.trim() !== ''

  it('returns [] for non-arrays', () => {
    expect(normalizeCustomCommands(null, { validate })).toEqual([])
  })

  it('drops entries without a title or a valid command', () => {
    const raw = [
      { id: '1', title: 'ok', command: 'ls' },
      { id: '2', title: '', command: 'ls' },
      { id: '3', title: 'bad', command: '   ' },
      { command: 'no-title' },
    ]
    expect(normalizeCustomCommands(raw, { validate })).toEqual([
      { id: '1', title: 'ok', command: 'ls' },
    ])
  })

  it('fills missing ids deterministically via nextId', () => {
    let n = 0
    const raw = [
      { title: 'a', command: 'ls' },
      { id: 'keep', title: 'b', command: 'pwd' },
    ]
    const result = normalizeCustomCommands(raw, {
      validate,
      nextId: () => `gen-${++n}`,
    })
    expect(result.map((c) => c.id)).toEqual(['gen-1', 'keep'])
  })
})

describe('normalizeDocument', () => {
  it('upgrades a bare legacy history array into a document', () => {
    const doc = normalizeDocument('shell.history', [' ls ', 'ls', ' pwd '])
    expect(doc.domain).toBe('shell.history')
    expect(doc.id).toBe('shell.history')
    expect(doc.deleted).toBe(false)
    expect(doc.data).toEqual(['ls', 'pwd'])
  })

  it('passes through an already-shaped document', () => {
    const doc = normalizeDocument('settings', {
      domain: 'settings',
      id: 'settings',
      updatedAt: 5,
      deleted: true,
      data: { language: 'zh-CN' },
    })
    expect(doc.updatedAt).toBe(5)
    expect(doc.deleted).toBe(true)
    expect(doc.data).toEqual({ language: 'zh-CN' })
  })

  it('returns an empty document for unknown shapes', () => {
    const doc = normalizeDocument('shell.favorites', 42)
    expect(doc.data).toEqual([])
  })
})

describe('scene document mapping', () => {
  it('round-trips a scene through document form', () => {
    const scene = {
      id: '123e4567-e89b-12d3-a456-426614174000',
      name: 'audio',
      steps: [{ type: 'install', apk: 'Test.apk' }],
    } as any
    const doc = sceneToDocument(scene, { 'Test.apk': 'sha256:abc' })
    expect(doc.domain).toBe('scene')
    expect(doc.id).toBe(scene.id)
    expect(doc.data.attachments).toEqual({ 'Test.apk': 'sha256:abc' })
    expect(documentToScene(doc)).toEqual(scene)
  })

  it('promotes a hand-typed id to a UUID and keeps it as the slug', () => {
    const scene = { id: 'audio_test', name: 'audio', steps: [] } as any
    const migrated = ensureSceneUuid(scene)
    expect(isUuid(migrated.id)).toBe(true)
    expect(migrated.slug).toBe('audio_test')
  })

  it('keeps an existing UUID id untouched', () => {
    const id = '123e4567-e89b-12d3-a456-426614174000'
    const migrated = ensureSceneUuid({ id, name: 'x', steps: [] } as any)
    expect(migrated.id).toBe(id)
    expect(migrated.slug).toBeUndefined()
  })
})
