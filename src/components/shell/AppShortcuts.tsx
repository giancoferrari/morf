import { useState } from "react"
import { SettingsGroup, SettingsRow } from "@/components/ui/settings-panel"
import { Button } from "@/components/ui/button"
import { commands, assignShortcut, shortcutConflict, useAppShortcuts } from "@/lib/appShortcuts"
import { useWheelSettings } from "@/lib/wheelSettings"
import { TOOLS } from "@/lib/tools"
import { ShortcutButton } from "./ShortcutButton"

export function AppShortcuts({ dictate }: { dictate: string | null }) {
  const bindings = useAppShortcuts()
  const wheel = useWheelSettings()
  const [error, setError] = useState({ id: "", text: "" })
  const row = ({ id, name, navigation }: typeof commands[number]) => (
    <SettingsRow key={id} label={name} description={error.id === id ? error.text : navigation && `Also available with ${navigation}`}>
      <ShortcutButton label={name} shortcut={bindings[id] ?? ""} clearable onChange={(combo) => {
        const conflict = shortcutConflict(combo, id) ||
          (combo && combo === wheel.shortcut ? "Already used by Morf Wheel." :
            combo && combo === dictate ? "Already used by Dictate." :
            /^(ctrl|super)\+[acvxzy]$/.test(combo) ? "Reserved for editing." : "")
        setError({ id: conflict ? id : "", text: conflict })
        if (!conflict) assignShortcut(id, combo)
      }} />
    </SettingsRow>
  )
  const split = commands.length - TOOLS.length
  return <>
    <SettingsGroup title="Anywhere in Morf">
      <SettingsRow label="App shortcuts" description="Click a shortcut, then press new keys. Backspace clears it.">
        <Button size="sm" variant="outline" onClick={() => { assignShortcut(); setError({ id: "", text: "" }) }}>Restore defaults</Button>
      </SettingsRow>
      {commands.slice(0, split).map(row)}
    </SettingsGroup>
    <SettingsGroup title="Open a tool">{commands.slice(split).map(row)}</SettingsGroup>
  </>
}
