/**
 * Opt-in mock ADB device mode.
 *
 * Off unless the AYA_MOCK_DEVICE environment variable is "1" or "true".
 * Everything here is pure so it can be shared by the main process, the
 * renderer and tests.
 */
export const MOCK_ENV = 'AYA_MOCK_DEVICE'
export const MOCK_SERIAL_PREFIX = 'MOCK-'
export const MOCK_BADGE = '模拟'

export function isMockEnabled(
  env: Record<string, string | undefined> = typeof process !== 'undefined'
    ? process.env
    : {}
): boolean {
  const value = (env[MOCK_ENV] ?? '').trim().toLowerCase()
  return value === '1' || value === 'true'
}

export function isMockSerial(id: string | null | undefined): boolean {
  return !!id && id.startsWith(MOCK_SERIAL_PREFIX)
}

/** Mock mode keeps all of its config and history in a separate profile. */
export function mockUserDataPath(realUserData: string): string {
  return realUserData.replace(/[\\/]+$/, '') + '-mock'
}

export interface IMockDeviceState {
  serial: string
  name: string
  connected: boolean
}

export interface IMockInfo {
  enabled: boolean
  devices: IMockDeviceState[]
  exportFailuresPending: number
}
