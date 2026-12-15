import { app } from 'electron'
import 'share/main/lib/util'
import { isMockEnabled, mockUserDataPath } from 'common/mock'

/**
 * Must be the first import of the main entry (after share/main/lib/util, which
 * sets the real userData path in dev). In mock mode the whole profile
 * (settings, shell history, device store, localStorage) moves to a separate
 * directory so mock devices and history never reach the real config.
 */
if (isMockEnabled()) {
  app.setPath('userData', mockUserDataPath(app.getPath('userData')))
}
