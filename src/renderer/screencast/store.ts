import BaseStore from 'share/renderer/store/BaseStore'
import { IDevice } from 'common/types'
import { action, makeObservable, observable, runInAction, toJS } from 'mobx'
import ScrcpyClient from './lib/ScrcpyClient'
import { ScrcpyOptions3_1 } from '@yume-chan/scrcpy'
import defaults from 'licia/defaults'

class Store extends BaseStore {
  device!: IDevice
  scrcpyClient!: ScrcpyClient
  alwaysOnTop = false
  settings = defaultSettings
  screenOff = false
  recording = false
  /** Bumped by restartScrcpy so the Screencast view remounts cleanly. */
  scrcpyEpoch = 0
  constructor() {
    super()

    makeObservable(this, {
      alwaysOnTop: observable,
      settings: observable,
      device: observable,
      screenOff: observable,
      recording: observable,
      scrcpyEpoch: observable,
      setAlwaysOnTop: action,
      turnOnScreen: action,
      turnOffScreen: action,
      startRecording: action,
      stopRecording: action,
      restartScrcpy: action,
    })

    this.init()
    this.bindEvent()
  }
  setAlwaysOnTop(val: boolean) {
    this.alwaysOnTop = val
    main.setScreencastStore('alwaysOnTop', val)
    main.setScreencastAlwaysOnTop(val)
  }
  turnOnScreen() {
    this.screenOff = false
    this.scrcpyClient.turnOnScreen()
  }
  turnOffScreen() {
    this.screenOff = true
    this.scrcpyClient.turnOffScreen()
  }
  startRecording() {
    this.recording = true
    this.scrcpyClient.startRecording()
  }
  stopRecording() {
    this.recording = false
    this.scrcpyClient.stopRecording()
  }
  private createClient(device: IDevice) {
    const client = new ScrcpyClient(
      device.id,
      new ScrcpyOptions3_1({
        audio: true,
        videoBitRate: this.settings.videoBitRate,
        maxSize: this.settings.maxSize,
        clipboardAutosync: true,
        stayAwake: true,
      })
    )
    client.on('close', () => {
      if (this.device?.id === device.id) {
        this.setDevice(null)
      }
    })
    return client
  }
  /** Tear down a stuck session and start a fresh scrcpy client. */
  restartScrcpy() {
    if (!this.device) return
    try {
      this.scrcpyClient?.destroy()
    } catch {
      /* ignore */
    }
    this.scrcpyClient = this.createClient(this.device)
    this.screenOff = false
    this.scrcpyEpoch++
  }
  async setDevice(device: IDevice | null) {
    if (device === null) {
      main.closeScreencast()
    } else {
      const deviceSettings = await main.getScreencastStore('settings')
      let settings = defaultSettings
      if (deviceSettings[device.id]) {
        settings = deviceSettings[device.id]
        defaults(settings, defaultSettings)
      }

      runInAction(() => {
        this.settings = settings
        this.screenOff = false
        this.device = device
      })

      this.scrcpyClient = this.createClient(device)
      this.scrcpyEpoch++
    }
  }
  async setSettings(name: string, val: any) {
    runInAction(() => (this.settings[name] = val))
    const deviceSettings = await main.getScreencastStore('settings')
    deviceSettings[this.device.id] = toJS(this.settings)
    main.setScreencastStore('settings', deviceSettings)
  }
  private async init() {
    const device = await main.getMainStore('device')
    this.setDevice(device)
    const alwaysOnTop = await main.getScreencastStore('alwaysOnTop')
    if (alwaysOnTop) {
      main.setScreencastAlwaysOnTop(true)
      runInAction(() => (this.alwaysOnTop = true))
    }
  }
  private bindEvent() {
    main.on('changeMainStore', (name: string, val: any) => {
      if (name === 'device') {
        this.setDevice(val)
      }
    })
    main.on('focusWin', async () => {
      const text = await navigator.clipboard.readText()
      this.scrcpyClient.setClipboard(text)
    })
  }
}

const defaultSettings = {
  videoBitRate: 8000000,
  maxSize: 0,
}

export default new Store()
