import filter from 'licia/filter'
import find from 'licia/find'
import type { IDevice } from 'common/types'

export type ReconcileAction =
  /** Nothing selected and nothing to select. */
  | 'none'
  /** Pick `device` (first start / nothing selected, not locked). */
  | 'select'
  /** The selected device is still listed; `device` is its fresh record. */
  | 'keep'
  /** The selected device vanished; keep it selected but flag it. */
  | 'disconnected'

export interface ReconcileResult {
  action: ReconcileAction
  device: IDevice | null
  disconnectedDeviceId: string | null
}

/** ADB reports these two types only when the device can actually run commands. */
export function isOnlineDevice(device: IDevice | null | undefined): boolean {
  return !!device && (device.type === 'device' || device.type === 'emulator')
}

/** Single source of truth for whether the selected device is usable right now. */
export function isDeviceConnected(
  device: IDevice | null | undefined,
  disconnectedDeviceId: string | null | undefined
): boolean {
  return isOnlineDevice(device) && disconnectedDeviceId !== device!.id
}

/**
 * Decide what the selected device becomes after a device-list refresh.
 *
 * The one hard rule: a selected device that disappears is never replaced by
 * another device. It stays selected and is flagged as disconnected until it
 * comes back or the user picks another one.
 *
 * A reboot/flash may change the ADB transport id or the reported serial.
 * When the old id is gone, the selection is unlocked, and exactly one device
 * is online, adopt that device so the app does not stay stuck on a dead id.
 * Offline/unauthorized rows never count as online candidates and never hide
 * an online record for the same id.
 */
export function reconcileDevices(
  current: IDevice | null,
  devices: IDevice[],
  locked: boolean
): ReconcileResult {
  if (!current) {
    if (locked || !devices.length) {
      return { action: 'none', device: null, disconnectedDeviceId: null }
    }
    // Prefer a usable device even if an offline/unauthorized row comes first.
    const online = find(devices, isOnlineDevice) || devices[0]
    return { action: 'select', device: online, disconnectedDeviceId: null }
  }

  const sameIdRecords = filter(devices, ({ id }) => id === current.id)
  const sameIdOnline = find(sameIdRecords, isOnlineDevice)
  // Multiple records for one serial may exist during a reconnect; prefer the
  // online row so an offline duplicate cannot keep the target offline.
  const stillThere = sameIdOnline || sameIdRecords[0]

  const onlineDevices = filter(devices, isOnlineDevice)
  const onlyOnline = onlineDevices.length === 1 ? onlineDevices[0] : null

  if (stillThere) {
    if (isOnlineDevice(stillThere)) {
      return { action: 'keep', device: stillThere, disconnectedDeviceId: null }
    }
    // The old id is only present as an offline/unauthorized record. If exactly
    // one other device is online and the selection is unlocked, follow that
    // online record: a reboot/flash can change the reported serial, and an
    // offline leftover must not keep the session stuck.
    if (!locked && onlyOnline && onlyOnline.id !== stillThere.id) {
      return { action: 'select', device: onlyOnline, disconnectedDeviceId: null }
    }
    return { action: 'keep', device: stillThere, disconnectedDeviceId: null }
  }

  // The old id vanished entirely. A reboot or flash can bring the same board
  // back under a new ADB serial, so an unlocked session with exactly one
  // online device adopts that device instead of staying stuck on the dead id.
  // Locked sessions and multi-device setups still require an explicit pick.
  if (!locked && onlyOnline) {
    return { action: 'select', device: onlyOnline, disconnectedDeviceId: null }
  }

  return {
    action: 'disconnected',
    device: current,
    disconnectedDeviceId: current.id,
  }
}
