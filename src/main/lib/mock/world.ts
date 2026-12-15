import { EventEmitter } from 'node:events'
import { MOCK_SPECS, MockDeviceSpec } from './spec'
import { buildFs, MockFs } from './fs'
import { runMockScript, ShellCtx } from './shell'
import type { IMockInfo } from 'common/mock'

interface MockDevice {
  spec: MockDeviceSpec
  connected: boolean
  fs: MockFs
  bootedAt: number
}

/**
 * In-memory simulated ADB server state. Nothing here touches disk, the real
 * config store or a real device. Disconnecting removes the device from the
 * list and makes every call against it fail like a vanished adb device.
 */
export class MockWorld {
  private devices = new Map<string, MockDevice>()
  private events = new EventEmitter()
  private exportFailures = 0

  constructor(
    specs: MockDeviceSpec[] = MOCK_SPECS,
    private now: () => number = () => Date.now()
  ) {
    for (const spec of specs) {
      this.devices.set(spec.serial, {
        spec,
        connected: true,
        fs: buildFs(spec),
        bootedAt: this.now() - 3 * 3600_000,
      })
    }
  }

  onChange(fn: () => void): () => void {
    this.events.on('change', fn)
    return () => this.events.off('change', fn)
  }

  specs(): MockDeviceSpec[] {
    return [...this.devices.values()].map((d) => d.spec)
  }

  /** Serials currently visible in `adb devices`. */
  connectedSerials(): string[] {
    return [...this.devices.values()]
      .filter((d) => d.connected)
      .map((d) => d.spec.serial)
  }

  has(serial: string): boolean {
    return this.devices.has(serial)
  }

  isConnected(serial: string): boolean {
    return !!this.devices.get(serial)?.connected
  }

  setConnected(serial: string, connected: boolean) {
    const dev = this.devices.get(serial)
    if (!dev || dev.connected === connected) return
    dev.connected = connected
    this.events.emit('change')
  }

  /** The device behind `serial`, or the error adb gives for a vanished one. */
  require(serial: string): MockDevice {
    const dev = this.devices.get(serial)
    if (!dev || !dev.connected) {
      throw new Error(`device '${serial}' not found`)
    }
    return dev
  }

  shellCtx(serial: string): ShellCtx {
    const dev = this.require(serial)
    return {
      spec: dev.spec,
      fs: dev.fs,
      uptimeMs: this.now() - dev.bootedAt,
      cwd: '/',
    }
  }

  runShell(serial: string, script: string): string {
    return runMockScript(script, this.shellCtx(serial))
  }

  fsOf(serial: string): MockFs {
    return this.require(serial).fs
  }

  /** Make the next `attempts` pull attempts fail (export + its adb root retry). */
  failNextExport(attempts = 2) {
    this.exportFailures = attempts
  }

  consumeExportFailure(): boolean {
    if (this.exportFailures <= 0) return false
    this.exportFailures--
    return true
  }

  info(): IMockInfo {
    return {
      enabled: true,
      devices: [...this.devices.values()].map((d) => ({
        serial: d.spec.serial,
        name: d.spec.name,
        connected: d.connected,
      })),
      exportFailuresPending: this.exportFailures,
    }
  }
}
