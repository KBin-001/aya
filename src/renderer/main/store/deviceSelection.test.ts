import { describe, expect, it } from 'vitest'
import { reconcileDevices } from './deviceSelection'
import type { IDevice } from 'common/types'

function dev(
  id: string,
  overrides: Partial<IDevice> = {}
): IDevice {
  return {
    id,
    name: id,
    serialno: id,
    androidVersion: '14',
    sdkVersion: '34',
    type: 'device',
    ...overrides,
  }
}

describe('reconcileDevices', () => {
  const a = dev('MOCK-0001')
  const b = dev('MOCK-0002')

  it('selects the first online device when nothing is selected and unlocked', () => {
    expect(reconcileDevices(null, [a, b], false).device).toBe(a)
  })

  it('does not select anything while locked with no selection', () => {
    expect(reconcileDevices(null, [a, b], true).action).toBe('none')
  })

  it('prefers an online device over an offline row on first selection', () => {
    const offline = dev('MOCK-OFF', { type: 'offline' })
    const r = reconcileDevices(null, [offline, a], false)
    expect(r.action).toBe('select')
    expect(r.device).toBe(a)
  })

  it('keeps the selected device and refreshes its record', () => {
    const fresh = { ...b, name: 'renamed' }
    const r = reconcileDevices(b, [a, fresh], false)
    expect(r.action).toBe('keep')
    expect(r.device).toBe(fresh)
    expect(r.disconnectedDeviceId).toBeNull()
  })

  it('prefers the online record when the same id appears twice', () => {
    const offline = dev('MOCK-0001', { type: 'offline' })
    const online = dev('MOCK-0001')
    const r = reconcileDevices(a, [offline, online], false)
    expect(r.action).toBe('keep')
    expect(r.device).toBe(online)
  })

  it('adopts the only online replacement with the same hardware serialno when unlocked', () => {
    const replacement = dev('MOCK-0001-NEW', { serialno: a.serialno })
    const r = reconcileDevices(a, [replacement], false)
    expect(r.action).toBe('select')
    expect(r.device).toBe(replacement)
    expect(r.disconnectedDeviceId).toBeNull()
  })

  it('adopts a new id when the old serial is still listed as offline', () => {
    const oldOffline = dev('MOCK-0001', { type: 'offline' })
    const replacement = dev('MOCK-0001-NEW', { serialno: a.serialno })
    const r = reconcileDevices(a, [oldOffline, replacement], false)
    expect(r.action).toBe('select')
    expect(r.device).toBe(replacement)
  })

  it('adopts the only online device when the old id remains offline under a new serial', () => {
    const oldOffline = dev('7A5082612550000290', { type: 'offline' })
    const replacement = dev('58315386509924')
    const r = reconcileDevices(oldOffline, [oldOffline, replacement], false)
    expect(r.action).toBe('select')
    expect(r.device).toBe(replacement)
  })

  it('adopts a new transport id even if the offline duplicate lost serialno', () => {
    const current = dev('192.168.1.5:5555', { serialno: 'HARDWARE-1' })
    const oldOffline = dev('192.168.1.5:5555', {
      serialno: '192.168.1.5:5555',
      type: 'offline',
    })
    const replacement = dev('USB-1', { serialno: 'HARDWARE-1' })
    const r = reconcileDevices(current, [oldOffline, replacement], false)
    expect(r.action).toBe('select')
    expect(r.device).toBe(replacement)
  })

  it('adopts the only online device after the selected id vanishes', () => {
    // Reboot/flash can change the reported serial. With one online device and
    // an unlocked selection, stay usable instead of holding the dead id.
    const r = reconcileDevices(a, [b], false)
    expect(r.action).toBe('select')
    expect(r.device).toBe(b)
    expect(r.disconnectedDeviceId).toBeNull()
  })

  it('never silently switches while locked or with multiple online devices', () => {
    const replacement = dev('MOCK-0001-NEW', { serialno: a.serialno })
    const lockedResult = reconcileDevices(a, [replacement], true)
    expect(lockedResult.action).toBe('disconnected')
    expect(lockedResult.device).toBe(a)
    expect(lockedResult.disconnectedDeviceId).toBe('MOCK-0001')

    const c = dev('MOCK-0003')
    const multiResult = reconcileDevices(a, [replacement, c], false)
    expect(multiResult.action).toBe('disconnected')
    expect(multiResult.device).toBe(a)
  })

  it('ignores offline/unauthorized rows when counting online replacements', () => {
    const offline = dev('MOCK-OFF', { type: 'offline' })
    const replacement = dev('MOCK-0001-NEW', { serialno: a.serialno })
    const r = reconcileDevices(a, [offline, replacement], false)
    expect(r.action).toBe('select')
    expect(r.device).toBe(replacement)
  })

  it('adopts the only online device even when its serial changed', () => {
    const replacement = dev('58315386509924', {
      serialno: '58315386509924',
      name: 'UNISOC ums9370_full',
    })
    const current = dev('7A5082612550000290', {
      serialno: '7A5082612550000290',
      name: 'ZYB ZPD1322',
    })
    const r = reconcileDevices(current, [replacement], false)
    expect(r.action).toBe('select')
    expect(r.device).toBe(replacement)
  })

  it('flags disconnect when the list becomes empty', () => {
    const r = reconcileDevices(a, [], false)
    expect(r.action).toBe('disconnected')
    expect(r.device).toBe(a)
  })

  it('clears the flag when the same device reconnects', () => {
    const gone = reconcileDevices(a, [], false)
    expect(gone.action).toBe('disconnected')
    const back = reconcileDevices(gone.device, [a, b], false)
    expect(back.action).toBe('keep')
    expect(back.device?.id).toBe('MOCK-0001')
    expect(back.disconnectedDeviceId).toBeNull()
  })
})
