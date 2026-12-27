import type { CSSProperties, ReactNode } from 'react'
import { useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { useUnloadProtection } from './editor'
import { timecode } from './model'
export function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
  finish,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit?: string
  onChange: (v: number) => void
  finish: () => void
}) {
  return (
    <label className="slider">
      <span>{label}</span>
      <input
        aria-label={label}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(+e.target.value)}
        onBlur={finish}
        onPointerUp={finish}
        onKeyUp={finish}
        style={{ '--level': max > min ? ((value - min) / (max - min)) * 100 + '%' : '0%' } as CSSProperties}
      />
      <output>
        {+value.toFixed(2)}
        {unit}
      </output>
    </label>
  )
}
export function Timing({
  label,
  value,
  min,
  max,
  onChange,
  finish,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (n: number) => void
  finish: () => void
}) {
  const [pending, setPending] = useState(false)
  useUnloadProtection(pending)
  return (
    <label className="timing">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        key={value}
        defaultValue={value}
        onChange={(event) => setPending(event.currentTarget.valueAsNumber !== value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        onBlur={(e) => {
          setPending(false)
          const n = e.currentTarget.valueAsNumber
          if (Number.isFinite(n) && n !== value) onChange(Math.round(Math.min(max, Math.max(min, n))))
          e.currentTarget.value = String(value)
          finish()
        }}
      />
      <small>{timecode(value)}</small>
    </label>
  )
}
export function ModalBox({
  title,
  children,
  close,
}: {
  title: string
  children: ReactNode
  close?: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    // Close before React detaches the dialog, while native focus restoration
    // can still find the opener.
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close?.()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close?.()
      }}
    >
      <div className="dialogBody">
        <div className="row">
          <h2>{title}</h2>
          {close && (
            <button aria-label="Close" className="icon" onClick={close}>
              <X />
            </button>
          )}
        </div>
        {children}
      </div>
    </dialog>
  )
}
