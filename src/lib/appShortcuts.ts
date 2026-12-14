import { useSyncExternalStore } from "react"
import { loadJSON, saveJSON } from "./prefs"
import { comboFrom } from "./shortcuts"
import { TOOLS, type ToolId } from "./tools"
import { isMac } from "./utils"

const mod = isMac ? "super+" : "ctrl+"
type Command = ToolId | "search" | "settings" | "back" | "next" | "previous" | "open"
type Entry = { id: Command; name: string; initial: string; navigation?: string }
export const commands: Entry[] = [
  { id: "search", name: "Search tools and actions", initial: mod + "k" },
  { id: "settings", name: "Settings", initial: mod + "comma" },
  { id: "back", name: "Back to the index", initial: "", navigation: "Esc" },
  { id: "previous", name: "Previous tool", initial: "", navigation: "↑ ←" },
  { id: "next", name: "Next tool", initial: "", navigation: "↓ →" },
  { id: "open", name: "Open the tool in focus", initial: "", navigation: "Enter" },
  ...TOOLS.map(t => ({ id: t.id, name: t.name, initial: t.shortcut ? mod + t.shortcut : "" })),
]
type Bindings = Partial<Record<Command, string>>
const defaults = Object.fromEntries(commands.map(c => [c.id, c.initial])) as Bindings
let bindings: Bindings = { ...defaults, ...loadJSON<Bindings>("shortcuts", {}) }
const listeners = new Set<() => void>()

export function useAppShortcuts() {
  return useSyncExternalStore((fn) => {
    listeners.add(fn)
    return () => listeners.delete(fn)
  }, () => bindings)
}

export function assignShortcut(id?: Command, combo = "") {
  bindings = id ? { ...bindings, [id]: combo } : defaults
  saveJSON("shortcuts", bindings)
  listeners.forEach(fn => fn())
}

export function shortcutConflict(combo: string, except?: Command) {
  const match = combo && commands.find(c => c.id !== except && bindings[c.id] === combo)
  return match ? `Already used by ${match.name}.` : ""
}

export function appCommand(e: KeyboardEvent) {
  if (e.defaultPrevented || e.isComposing || e.getModifierState?.("AltGraph")) return
  const combo = comboFrom(e)
  if (combo) return commands.find(c => bindings[c.id] === combo)?.id
}
