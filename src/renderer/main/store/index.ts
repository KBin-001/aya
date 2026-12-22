import { action, computed, makeObservable, observable, runInAction } from 'mobx'
import isStr from 'licia/isStr'
import find from 'licia/find'
import BaseStore from 'share/renderer/store/BaseStore'
import { Settings } from './settings'
import { Application } from './application'
import { Process } from './process'
import { Webview } from './webview'
import { File } from './file'
import { Layout } from './layout'
import { installPackages, setMainStore } from '../../lib/util'
import { setMemStore } from 'share/renderer/lib/util'
import isEmpty from 'licia/isEmpty'
import { IDevice } from 'common/types'
import type { IMockInfo } from 'common/mock'
import { isDeviceConnected, reconcileDevices } from './deviceSelection'
import logSession from './logSession'

const SIDEBAR_KEY = 'aya.v2.sidebarCollapsed'
const LOCK_KEY = 'aya.v2.deviceLocked'
const DUAL_DEBUG_KEY = 'aya.v2.shellDualDebug'

class Store extends BaseStore {
  devices: IDevice[] = []
  device: IDevice | null = null
  panel: string = 'overview'
  settings = new Settings()
  application = new Application()
  process = new Process()
  webview = new Webview()
  file = new File()
  layout = new Layout()
  ready = false
  /** When true, refuse switching away from the locked target device. */
  deviceLocked = false
  sidebarCollapsed = false
  /** Shell page: terminal + bottom log (同屏调试). Layout toggle, not a page. */
  shellDualDebug = true
  statusMessage = ''
  /** Optional platform hint from overview (e.g. ums9370_full). */
  devicePlatformHint = ''
  /** Device id that disappeared while selected — do not silent-switch. */
  disconnectedDeviceId: string | null = null
  /** AYA_MOCK_DEVICE mode: simulated devices, separate profile. */
  mockEnabled = false
  mockInfo: IMockInfo | null = null
  /** Monotonic token so an older async device list cannot overwrite a newer one. */
  private refreshRequestId = 0

  constructor() {
    super()

    makeObservable(this, {
      devices: observable,
      device: observable,
      panel: observable,
      settings: observable,
      ready: observable,
      deviceLocked: observable,
      sidebarCollapsed: observable,
      shellDualDebug: observable,
      statusMessage: observable,
      devicePlatformHint: observable,
      disconnectedDeviceId: observable,
      mockEnabled: observable,
      mockInfo: observable,
      connectedDeviceId: computed,
      selectDevice: action,
      selectPanel: action,
      setDeviceLocked: action,
      setSidebarCollapsed: action,
      setShellDualDebug: action,
      setStatusMessage: action,
      setDevicePlatformHint: action,
    })

    this.bindEvent()
    this.init()
  }

  selectDevice = (device: string | IDevice | null): boolean => {
    let next: IDevice | null = null
    if (isStr(device)) {
      next = find(this.devices, ({ id }) => id === device) || null
    } else {
      next = device
    }

    const nextId = next ? next.id : null
    const curId = this.device ? this.device.id : null

    if (
      this.deviceLocked &&
      curId &&
      nextId &&
      nextId !== curId
    ) {
      this.statusMessage = 'Device locked — unlock to switch'
      return false
    }

    this.device = next
    this.disconnectedDeviceId = null
    if (nextId !== curId) {
      this.devicePlatformHint = ''
    }
    setMainStore('device', this.device)
    return true
  }

  selectPanel(panel: string) {
    this.panel = panel
    setMainStore('panel', panel)
  }

  setDeviceLocked(locked: boolean) {
    this.deviceLocked = locked
    try {
      localStorage.setItem(LOCK_KEY, locked ? '1' : '0')
    } catch {
      /* ignore */
    }
  }

  setSidebarCollapsed(collapsed: boolean) {
    this.sidebarCollapsed = collapsed
    try {
      localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0')
    } catch {
      /* ignore */
    }
  }

  setShellDualDebug(on: boolean) {
    this.shellDualDebug = on
    try {
      localStorage.setItem(DUAL_DEBUG_KEY, on ? '1' : '0')
    } catch {
      /* ignore */
    }
  }

  setStatusMessage(msg: string) {
    this.statusMessage = msg
  }

  setDevicePlatformHint(hint: string) {
    this.devicePlatformHint = hint
  }

  /**
   * The selected device id only when it is really online: type must be
   * device/emulator and it must not carry a stale disconnected flag.
   * Terminal, shell chrome and log dock all read this same value.
   */
  get connectedDeviceId(): string {
    if (!this.device) return ''
    return isDeviceConnected(this.device, this.disconnectedDeviceId)
      ? this.device.id
      : ''
  }

  private async init() {
    try {
      this.sidebarCollapsed = localStorage.getItem(SIDEBAR_KEY) === '1'
      this.deviceLocked = localStorage.getItem(LOCK_KEY) === '1'
      const dual = localStorage.getItem(DUAL_DEBUG_KEY)
      if (dual === '0') this.shellDualDebug = false
      if (dual === '1') this.shellDualDebug = true
    } catch {
      /* ignore */
    }

    const panel = await main.getMainStore('panel')
    if (panel) {
      runInAction(() => (this.panel = panel))
    }

    const device = await main.getMainStore('device')
    if (device) {
      runInAction(() => (this.device = device))
    }
    logSession.attachExportEvents()
    await this.loadMockInfo()
    await this.refreshDevices()

    this.ready = true

    const openFile = await main.getOpenFile('.apk')
    if (openFile && this.device) {
      installPackages(this.device.id, [openFile])
    }
  }

  loadMockInfo = async () => {
    try {
      const info = await main.getMockInfo()
      runInAction(() => {
        this.mockEnabled = !!info.enabled
        this.mockInfo = info.enabled ? info : null
      })
    } catch {
      /* older main process: mock mode simply stays off */
    }
  }

  refreshDevices = async () => {
    // Device change events can fire while an earlier getDevices() is still in
    // flight. Only the newest request is allowed to publish state, otherwise a
    // stale list (usually an old "offline" snapshot) overwrites a fresh one.
    const requestId = ++this.refreshRequestId
    if (this.mockEnabled) {
      await this.loadMockInfo()
      if (requestId !== this.refreshRequestId) return
    }
    let devices: IDevice[] = []
    try {
      devices = await main.getDevices()
    } catch (err) {
      if (requestId !== this.refreshRequestId) return
      runInAction(() => {
        this.statusMessage = ''
      })
      console.error('refreshDevices failed', err)
      return
    }
    if (requestId !== this.refreshRequestId) return
    runInAction(() => {
      this.devices = devices
      setMemStore('devices', devices)
    })

    const result = reconcileDevices(this.device, devices, this.deviceLocked)
    if (result.action === 'select') {
      this.selectDevice(result.device)
      return
    }
    if (result.action === 'keep') {
      runInAction(() => {
        this.device = result.device
        this.disconnectedDeviceId = null
        if (this.statusMessage.startsWith('Target device disconnected')) {
          this.statusMessage = ''
        }
      })
      setMainStore('device', this.device)
      return
    }
    if (result.action === 'disconnected') {
      // Keep the selected target identity and flag it: shell/log sessions stay
      // bound to it, and we never silently switch to another device.
      runInAction(() => {
        this.device = result.device
        this.disconnectedDeviceId = result.disconnectedDeviceId
        this.statusMessage = isEmpty(devices)
          ? 'Target device disconnected'
          : 'Target device disconnected — reconnect or unlock to pick another'
      })
      if (this.device) setMainStore('device', this.device)
    }
  }

  private bindEvent() {
    main.on('changeDevice', this.refreshDevices)
    main.on('refreshDevices', this.refreshDevices)
    main.on('selectDevice', this.selectDevice)
    main.on('installPackage', async (path: string) => {
      if (this.device) {
        await installPackages(this.device.id, [path])
      }
    })
  }
}

export default new Store()
