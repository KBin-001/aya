import { afterEach, describe, expect, it } from 'vitest'
import os from 'node:os'
import path from 'node:path'
import fs from 'fs-extra'
import { isMockEnabled, isMockSerial, mockUserDataPath } from 'common/mock'
import { MockWorld } from './world'
import { mockPull } from './spawn'
import { UNSUPPORTED } from './shell'

describe('mock toggle', () => {
  it('is off by default', () => {
    expect(isMockEnabled({})).toBe(false)
    expect(isMockEnabled({ AYA_MOCK_DEVICE: '' })).toBe(false)
    expect(isMockEnabled({ AYA_MOCK_DEVICE: '0' })).toBe(false)
    expect(isMockEnabled({ AYA_MOCK_DEVICE: 'no' })).toBe(false)
  })

  it('is on only for 1 / true', () => {
    expect(isMockEnabled({ AYA_MOCK_DEVICE: '1' })).toBe(true)
    expect(isMockEnabled({ AYA_MOCK_DEVICE: 'TRUE' })).toBe(true)
  })

  it('is off in this test process (env var not set by default)', () => {
    expect(process.env.AYA_MOCK_DEVICE).toBeUndefined()
    expect(isMockEnabled()).toBe(false)
  })

  it('uses a separate profile directory', () => {
    expect(mockUserDataPath('/home/u/.config/AYA')).toBe('/home/u/.config/AYA-mock')
    expect(mockUserDataPath('C:\\Users\\u\\AppData\\Roaming\\AYA\\')).toBe(
      'C:\\Users\\u\\AppData\\Roaming\\AYA-mock'
    )
  })

  it('only treats MOCK- serials as mock', () => {
    expect(isMockSerial('MOCK-0001')).toBe(true)
    expect(isMockSerial('R58M123456')).toBe(false)
    expect(isMockSerial(null)).toBe(false)
  })
})

describe('MockWorld', () => {
  it('has at least two labeled devices', () => {
    const w = new MockWorld()
    const serials = w.connectedSerials()
    expect(serials.length).toBeGreaterThanOrEqual(2)
    expect(serials).toContain('MOCK-0001')
    expect(w.info().devices.every((d) => isMockSerial(d.serial))).toBe(true)
  })

  it('disconnect removes only that device and makes it unusable', () => {
    const w = new MockWorld()
    const events: number[] = []
    w.onChange(() => events.push(1))
    w.setConnected('MOCK-0001', false)
    expect(w.connectedSerials()).not.toContain('MOCK-0001')
    expect(w.connectedSerials()).toContain('MOCK-0002')
    expect(() => w.require('MOCK-0001')).toThrow(/not found/)
    expect(events.length).toBe(1)
    w.setConnected('MOCK-0001', true)
    expect(w.connectedSerials()).toContain('MOCK-0001')
    expect(() => w.require('MOCK-0001')).not.toThrow()
  })
})

describe('mock shell', () => {
  const w = new MockWorld()
  const run = (cmd: string) => w.runShell('MOCK-0001', cmd)

  it('answers getprop, uname -r, wakeup_count and ls', () => {
    expect(run('getprop ro.product.model')).toMatch(/\S/)
    expect(run('uname -r')).toMatch(/\d+\.\d+/)
    expect(run('cat /sys/power/wakeup_count')).toMatch(/\d/)
    expect(run('ls /sdcard').length).toBeGreaterThan(0)
  })

  it('answers unknown commands with the unsupported message', () => {
    expect(run('frobnicate --now')).toContain(UNSUPPORTED)
    expect(UNSUPPORTED).toBe('mock: command not supported')
  })
})

describe('mock export', () => {
  const dirs: string[] = []
  afterEach(async () => {
    for (const d of dirs.splice(0)) await fs.remove(d)
  })
  async function tmp() {
    const d = await fs.mkdtemp(path.join(os.tmpdir(), 'aya-mock-'))
    dirs.push(d)
    return d
  }

  it('writes a real folder of simulated files with progress', async () => {
    const w = new MockWorld()
    const dest = path.join(await tmp(), 'out')
    const lines: string[] = []
    const r = await mockPull(w, 'MOCK-0001', '/sdcard', dest, {
      delayMs: 0,
      onLine: (l) => lines.push(l),
    })
    expect(r.code).toBe(0)
    const files = await fs.readdir(dest)
    expect(files).toContain('MOCK_EXPORT_README.txt')
    expect(files.length).toBeGreaterThan(1)
    expect(lines.some((l) => /\d+%/.test(l))).toBe(true)
  })

  it('can be forced to fail, then succeeds on retry', async () => {
    const w = new MockWorld()
    const dest = path.join(await tmp(), 'out')
    w.failNextExport(1)
    const failed = await mockPull(w, 'MOCK-0001', '/sdcard', dest, { delayMs: 0 })
    expect(failed.code).not.toBe(0)
    expect(failed.stderr).toContain('mock')
    const retried = await mockPull(w, 'MOCK-0001', '/sdcard', dest, { delayMs: 0 })
    expect(retried.code).toBe(0)
  })
})
