import { isMockEnabled, isMockSerial } from 'common/mock'
import { MockWorld } from './world'

export { createMockClient } from './client'
export { MockPty } from './pty'
export { mockSpawnAdb, mockPull, DEFAULT_PULL_DELAY_MS } from './spawn'
export { MockLogStream } from './logs'
export { MOCK_PACKAGES } from './shell'
export { MockWorld }

let world: MockWorld | null = null

/** The process-wide mock world. Only meaningful when mock mode is enabled. */
export function getMockWorld(): MockWorld {
  if (!world) world = new MockWorld()
  return world
}

/** True only when mock mode is on AND the id is a mock serial. */
export function mockActive(deviceId: string | null | undefined): boolean {
  return isMockEnabled() && isMockSerial(deviceId)
}
