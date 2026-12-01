import memoize from 'licia/memoize'
import FileStore from 'licia/FileStore'
import { getUserDataPath } from 'share/main/lib/util'
import {
  emptyDocument,
  SHELL_CUSTOM_COMMANDS_DOMAIN,
  SHELL_FAVORITES_DOMAIN,
  SHELL_HISTORY_DOMAIN,
} from 'common/config/types'

export const getMainStore = memoize(function () {
  return new FileStore(getUserDataPath('data/main.json'), {})
})

// The terminal shell's user data: history, favorites and custom commands.
// Each is stored as a single domain document keyed by its domain name.
export const getShellStore = memoize(function () {
  return new FileStore(getUserDataPath('data/shell.json'), {
    version: 1,
    [SHELL_HISTORY_DOMAIN]: emptyDocument(SHELL_HISTORY_DOMAIN),
    [SHELL_FAVORITES_DOMAIN]: emptyDocument(SHELL_FAVORITES_DOMAIN),
    [SHELL_CUSTOM_COMMANDS_DOMAIN]: emptyDocument(
      SHELL_CUSTOM_COMMANDS_DOMAIN,
    ),
  })
})

export const getScreencastStore = memoize(function () {
  return new FileStore(getUserDataPath('data/screencast.json'), {
    settings: {},
    alwaysOnTop: false,
  })
})

export const getDevicesStore = memoize(function () {
  return new FileStore(getUserDataPath('data/devices.json'), {
    remoteDevices: [],
  })
})

export const getSettingsStore = memoize(function () {
  return new FileStore(getUserDataPath('data/settings.json'), {
    version: 1,
    language: 'system',
    theme: 'system',
    useNativeTitlebar: false,
    adbPath: '',
    killAdbWhenExit: false,
  })
})
