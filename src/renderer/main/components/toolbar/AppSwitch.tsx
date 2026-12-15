import className from 'licia/className'
import Style from './AppSwitch.module.scss'

export default function AppSwitch(props: {
  checked: boolean
  onChange: (checked: boolean) => void
  ariaLabel?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.checked}
      aria-label={props.ariaLabel}
      className={className(Style.switch, { [Style.on]: props.checked })}
      onClick={() => props.onChange(!props.checked)}
    >
      <span className={Style.knob} />
    </button>
  )
}
