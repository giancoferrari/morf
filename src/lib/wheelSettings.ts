import { useSyncExternalStore } from "react"
import { invoke } from "@tauri-apps/api/core"
import { inTauri } from "./engine"
import { loadJSON, saveJSON } from "./prefs"
import { isMac } from "./utils"

const defaults = { enabled: false, shortcut: isMac ? "super+shift+m" : "ctrl+shift+m" }
type Config = typeof defaults
let state = { ...loadJSON("wheel", defaults), error: "", pending: false }
let started = false
const listeners = new Set<() => void>()

function update(patch: Partial<typeof state>) {
  state = { ...state, ...patch }
  listeners.forEach((f) => f())
}

export function useWheelSettings() {
  return useSyncExternalStore((fn) => {
    listeners.add(fn)
    return () => listeners.delete(fn)
  }, () => state)
}

export async function configureWheel(patch: Partial<Config>) {
  if (state.pending) return
  const enabled = patch.enabled ?? state.enabled
  const shortcut = patch.shortcut ?? state.shortcut
  update({ pending: true, error: "" })
  try {
    if (inTauri) await invoke("set_wheel_shortcut", { shortcut: enabled ? shortcut : null })
    saveJSON("wheel", { enabled, shortcut })
    update({ enabled, shortcut })
  } catch (e) {
    update({ error: String(e) })
  } finally {
    update({ pending: false })
  }
}

export function startWheel() {
  if (started) return
  started = true
  if (state.enabled) {
    update({ enabled: false })
    void configureWheel({ enabled: true })
  }
}

export const resetWheel = () => configureWheel(defaults)
