import { useEffect, useRef, useState } from 'react'
import className from 'licia/className'
import Style from './AppSelect.module.scss'

export interface AppSelectOption {
  label: string
  value: string
}

export default function AppSelect(props: {
  value: string
  options: AppSelectOption[]
  onChange: (value: string) => void
  ariaLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const current =
    props.options.find((o) => o.value === props.value) || props.options[0]

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className={Style.root} ref={rootRef}>
      <button
        type="button"
        className={className(Style.trigger, { [Style.triggerOpen]: open })}
        aria-label={props.ariaLabel}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={Style.value}>{current?.label}</span>
        <span className={Style.caret} aria-hidden="true" />
      </button>
      {open && (
        <ul className={Style.menu} role="listbox">
          {props.options.map((opt) => (
            <li key={opt.value}>
              <button
                type="button"
                role="option"
                aria-selected={opt.value === props.value}
                className={className(Style.option, {
                  [Style.optionActive]: opt.value === props.value,
                })}
                onClick={() => {
                  props.onChange(opt.value)
                  setOpen(false)
                }}
              >
                {opt.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
