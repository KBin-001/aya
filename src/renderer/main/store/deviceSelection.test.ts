import { describe, expect, it } from 'vitest'
import { reconcileDevices } from './deviceSelection'
import type { IDevice } from 'common/types'

function dev(id: string): IDevice {
  return {
    id,
    name: id,
    serialno: id,
    androidVersion: '14',
    sdkVersion: '34',
    type: 'device',
  }
}

describe('reconcileDevices', () => {
  const a = dev('MOCK-0001')
  const b = dev('MOCK-0002')

  it('selects the first device when nothing is selected and unlocked', () => {
    expect(reconcileDevices(null, [a, b], false).device).toBe(a)
  })

  it('does not select anything while locked with no selection', () => {
    expect(reconcileDevices(null, [a, b], true).action).toBe('none')
  })

  it('keeps the selected device and refreshes its record', () => {
    const fresh = { ...b, name: 'renamed' }
    const r = reconcileDevices(b, [a, fresh], false)
    expect(r.action).toBe('keep')
    expect(r.device).toBe(fresh)
    expect(r.disconnectedDeviceId).toBeNull()
  })

  it('adopts the only online replacement when unlocked', () => {
    const r = reconcileDevices(a, [b], false)
    expect(r.action).toBe('select')
    expect(r.device).toBe(b)
    expect(r.disconnectedDeviceId).toBeNull()
  })

  it('never silently switches while locked or with multiple devices', () => {
    const lockedResult = reconcileDevices(a, [b], true)
    expect(lockedResult.action).toBe('disconnected')
    expect(lockedResult.device).toBe(a)
    expect(lockedResult.disconnectedDeviceId).toBe('MOCK-0001')

    const c = dev('MOCK-0003')
    const multiResult = reconcileDevices(a, [b, c], false)
    expect(multiResult.action).toBe('disconnected')
    expect(multiResult.device).toBe(a)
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
