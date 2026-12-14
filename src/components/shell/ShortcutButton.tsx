import { useState } from "react"
import { comboFrom, keysOf } from "@/lib/shortcuts"

type Props = {
  label: string
  shortcut: string
  disabled?: boolean
  clearable?: boolean
  onChange: (value: string) => void
}

export function ShortcutButton({ label, shortcut, disabled, clearable, onChange }: Props) {
  const [record, setRecord] = useState(false)
  const [hint, setHint] = useState("")
  return (
    <button
      type="button"
      className="chatcn-focus h-8 min-w-28 rounded-md bg-paper-2 px-3 font-mono text-[12px] transition-colors hover:bg-paper-3 aria-pressed:bg-ink aria-pressed:text-paper"
      aria-pressed={record}
      aria-label={`Change ${label} shortcut`}
      disabled={disabled}
      onClick={(e) => { e.currentTarget.focus(); setHint(""); setRecord(true) }}
      onBlur={() => setRecord(false)}
      onKeyDown={(e) => {
        if (!record || e.key === "Tab") return
        e.stopPropagation()
        e.preventDefault()
        if (e.key === "Escape") return setRecord(false)
        if (e.repeat || ["Control", "Shift", "Alt", "Meta"].includes(e.key)) return
        const clear = clearable && ["Backspace", "Delete"].includes(e.key)
        const next = comboFrom(e)
        if (!clear && !next) return setHint("Add a modifier")
        setRecord(false)
        onChange(clear ? "" : next!)
      }}
    >
      {record ? hint || "Press keys…" : shortcut ? keysOf(shortcut).join(" + ") : "Set shortcut"}
    </button>
  )
}
