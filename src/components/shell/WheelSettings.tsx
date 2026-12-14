import { useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { SettingsGroup, SettingsRow, SettingsSwitch } from "@/components/ui/settings-panel"
import { Button } from "@/components/ui/button"
import { inTauri, pickFiles } from "@/lib/engine"
import { shortcutConflict } from "@/lib/appShortcuts"
import { ShortcutButton } from "./ShortcutButton"
import { isMac } from "@/lib/utils"
import { configureWheel, useWheelSettings } from "@/lib/wheelSettings"

export function WheelSettings() {
  const { enabled, shortcut, error, pending } = useWheelSettings()
  const [previewError, setPreviewError] = useState("")
  const tryWheel = async () => {
    if (!inTauri) return void window.open("#wheel", "_blank")
    setPreviewError("")
    try {
      const paths = await pickFiles(undefined, true)
      if (paths.length) await invoke("wheel_preview", { paths })
    } catch (e) {
      setPreviewError(String(e))
    }
  }

  return (
    <SettingsGroup title="Morf Wheel">
      <SettingsRow label="Use Morf Wheel" description={`Select files on the desktop or in ${isMac ? "Finder" : "File Explorer"}. Morf stays in the ${isMac ? "menu bar" : "tray"} when you close the window.`}>
        <SettingsSwitch aria-label="Use Morf Wheel" checked={enabled} disabled={pending} onCheckedChange={(v) => void configureWheel({ enabled: v })} />
      </SettingsRow>
      <SettingsRow label="Wheel shortcut" description="Hold, move towards an action, then release. Or tap and click.">
        <ShortcutButton label="wheel" shortcut={shortcut} disabled={pending} onChange={(next) => {
          const conflict = shortcutConflict(next)
          setPreviewError(conflict)
          if (!conflict) void configureWheel({ shortcut: next })
        }} />
      </SettingsRow>
      <SettingsRow label="Try the wheel" description={inTauri ? "Choose files to see their actions. Quick actions keep the originals." : "Preview the wheel with a sample picture."}>
        <Button size="sm" variant="outline" onClick={() => void tryWheel()}>{inTauri ? "Choose files" : "Preview"}</Button>
      </SettingsRow>
      {(error || previewError) && <p role="alert" className="px-4 py-3 text-[13px] text-signal">{error || previewError}</p>}
    </SettingsGroup>
  )
}
