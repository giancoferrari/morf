/** "ctrl+shift+space" → ["Ctrl", "Shift", "Space"] for the key caps. */
export function keysOf(shortcut: string): string[] {
  return shortcut.split("+").map((k) => {
    const l = k.toLowerCase()
    if (l === "comma") return ","
    if (l === "backquote") return "`"
    if (l === "ctrl" || l === "control") return "Ctrl"
    if (l === "alt" || l === "option") return navigator.userAgent.includes("Mac") ? "⌥" : "Alt"
    if (l === "shift") return "Shift"
    if (l === "super" || l === "meta" || l === "cmd" || l === "command") return navigator.userAgent.includes("Mac") ? "⌘" : "Win"
    return l.length === 1 ? l.toUpperCase() : l[0].toUpperCase() + l.slice(1)
  })
}

/** Turns a keydown into the plugin's shortcut syntax. Needs a modifier and a non-modifier key. */
export function comboFrom(e: Pick<KeyboardEvent, "ctrlKey" | "shiftKey" | "altKey" | "metaKey" | "code" | "key">): string | null {
  const mods: string[] = []
  if (e.ctrlKey) mods.push("ctrl")
  if (e.altKey) mods.push("alt")
  if (e.metaKey) mods.push("super")
  if (e.shiftKey) mods.push("shift")
  const code = e.code || (e.key === "," ? "Comma" : /^[a-z]$/i.test(e.key) ? "Key" + e.key.toUpperCase() : e.key)
  let key: string | null = null
  if (code === "Space") key = "space"
  else if (/^Key[A-Z]$/.test(code)) key = code.slice(3).toLowerCase()
  else if (/^Digit\d$/.test(code)) key = code.slice(5)
  else if (/^F\d{1,2}$/.test(code)) key = code.toLowerCase()
  else if (["Backquote", "Comma", "Enter", "Insert", "Home", "End", "PageUp", "PageDown"].includes(code)) key = code.toLowerCase()
  if (!key) return null
  // Shift on its own still types capitals, symbols and spaces in other apps.
  if (!e.ctrlKey && !e.altKey && !e.metaKey && !/^f\d+$|^insert$/.test(key)) return null
  return [...mods, key].join("+")
}
