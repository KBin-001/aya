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

/**
 * Decide what the selected device becomes after a device-list refresh.
 *
 * The one hard rule: a selected device that disappears is never replaced by
 * another device. It stays selected and is flagged as disconnected until it
 * comes back or the user picks another one.
 */
export function reconcileDevices(
  current: IDevice | null,
  devices: IDevice[],
  locked: boolean
): ReconcileResult {
  if (!current) {
    if (devices.length && !locked) {
      return { action: 'select', device: devices[0], disconnectedDeviceId: null }
    }
    return { action: 'none', device: null, disconnectedDeviceId: null }
  }
  const stillThere = find(devices, ({ id }) => id === current.id)
  if (stillThere) {
    return { action: 'keep', device: stillThere, disconnectedDeviceId: null }
  }
  // 设备刷机或重启后可能以新序列号重新上线，而旧序列号不再出现。
  // 未锁定设备且当前只有一个在线设备时，自动接管它，避免应用卡在失效的旧选择上；
  // 处于设备锁定状态或同时存在多个设备时，仍不静默切换。
  if (!locked && devices.length === 1) {
    const only = devices[0]
    if (only.type === 'device' || only.type === 'emulator') {
      return { action: 'select', device: only, disconnectedDeviceId: null }
    }
  }
  return { action: 'disconnected', device: current, disconnectedDeviceId: current.id }
}
