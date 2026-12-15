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

  it('never silently switches when the selected device disappears', () => {
    for (const locked of [false, true]) {
      const r = reconcileDevices(a, [b], locked)
      expect(r.action).toBe('disconnected')
      expect(r.device).toBe(a)
      expect(r.disconnectedDeviceId).toBe('MOCK-0001')
    }
  })

  it('flags disconnect when the list becomes empty', () => {
    const r = reconcileDevices(a, [], false)
    expect(r.action).toBe('disconnected')
    expect(r.device).toBe(a)
  })

  it('clears the flag when the same device reconnects', () => {
    const gone = reconcileDevices(a, [b], false)
    const back = reconcileDevices(gone.device, [a, b], false)
    expect(back.action).toBe('keep')
    expect(back.device?.id).toBe('MOCK-0001')
    expect(back.disconnectedDeviceId).toBeNull()
  })
})
