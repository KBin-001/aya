import Style from 'share/renderer/about/App.module.scss'
import icon from '../assets/icon.png'
import { t } from 'share/common/i18n'
import { DISPLAY_NAME, DISPLAY_SUBTITLE } from 'common/brand'

/**
 * About window. Same layout as the upstream share About window, with the
 * display name and subtitle; upstream attribution stays in the README / LICENSE.
 */
export default function App() {
  return (
    <div className={Style.container}>
      <img src={icon} />
      <div>{DISPLAY_NAME}</div>
      <div style={{ fontSize: 12, opacity: 0.75 }} data-testid="about-subtitle">
        {DISPLAY_SUBTITLE}
      </div>
      <div>
        {t('version')} {VERSION}
      </div>
      <div style={{ fontSize: 11, opacity: 0.6, marginTop: 6 }} data-testid="about-upstream">
        基于开源项目 AYA（liriliri / surunzi）· AGPL-3.0
      </div>
    </div>
  )
}
