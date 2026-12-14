import { useEffect, useEffectEvent, useRef, useState, type CSSProperties } from "react"
import { invoke } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"
import { Mark } from "@/components/Logo"
import { catalog, inTauri, inspect, reveal, type Target } from "@/lib/engine"
import { getPrefs, refreshPrefs } from "@/lib/prefs"
import { clearQueue, runWheelJob, stopQueue, useQueue, type QueueItem, type QueueOp } from "@/lib/queue"
import { useApplyTheme } from "@/lib/theme"
import { cn, formatBytes } from "@/lib/utils"
import { sector, wheelChoices, type Choice, type Selection } from "@/lib/wheel"
import "./wheel.css"

function useSignal<T>(name: string, handler: (data: T) => void) {
  const fn = useEffectEvent(handler)
  useEffect(() => {
    if (!inTauri) return
    const off = listen<T>(name, ({ payload }) => fn(payload))
    return () => { void off.then((dispose) => dispose()) }
  }, [name])
}

export function Wheel() {
  useApplyTheme()
  const [request, setRequest] = useState<Selection | null>(null)
  const [targets, setTargets] = useState<Target[] | null>(null)
  useEffect(() => {
    document.documentElement.classList.add("wheel-root")
    void catalog().then(setTargets).catch(() => setTargets([]))
    let disposed = false
    const receive = async () => {
      const session = inTauri
        ? await invoke<Selection | null>("wheel_request")
        : { id: 1, files: await inspect(["Dusk.jpg"]) }
      if (!session || disposed) return
      refreshPrefs()
      setRequest(session)
    }
    const off = inTauri ? listen("morf://wheel-open", () => void receive()) : Promise.resolve(() => {})
    void off.then(receive)
    return () => {
      disposed = true
      void off.then((fn) => fn())
    }
  }, [])

  if (!request || !targets) return null
  return <WheelSession key={request.id} request={request} actions={wheelChoices(request.files, targets)} onClose={() => setRequest(null)} />
}

type Panel = { op: QueueOp; name: string; results?: QueueItem[]; error?: string }
type Placement = { held: boolean; start: [number, number] }

function hit(e: React.MouseEvent<HTMLDivElement>, count: number) {
  const rect = e.currentTarget.getBoundingClientRect()
  return sector((e.clientX - rect.left) * 440 / rect.width - 220, (e.clientY - rect.top) * 440 / rect.height - 220, count)
}

function WheelSession({ request, actions, onClose }: { request: Selection; actions: Choice[]; onClose: () => void }) {
  const { id, files, error } = request
  const [branch, setBranch] = useState<Choice & { menu: Choice[] } | null>(null)
  const [active, setActive] = useState(-1)
  const [held, setHeld] = useState(false)
  const [panel, setPanel] = useState<Panel | null>(null)
  const [closing, setClosing] = useState(false)
  const busy = useRef(false)
  const releasing = useRef(false)
  const gone = useRef(false)
  const options = branch?.menu ?? actions
  const selected = options[active]
  const pointer = useRef(-1)
  // Ignore pointer events synthesised by the OS while the hidden window is being moved.
  const origin = useRef<Placement["start"] | null | undefined>(inTauri ? undefined : null)
  const [turn, setTurn] = useState(0)
  const title = files.length === 1 ? files[0].name : `${files.length} files`
  const size = formatBytes(files.reduce((sum, f) => sum + f.size, 0))

  useEffect(() => {
    if (!inTauri) return
    let disposed = false
    void invoke<Placement>("wheel_present", { id }).then(({ held, start }) => {
      if (disposed) return
      origin.current = start
      setHeld(held && !releasing.current)
    }).catch(() => { if (!disposed) void invoke("wheel_close", { id }) })
    return () => { disposed = true }
  }, [id])

  const highlight = (i: number) => {
    if (i >= 0) {
      const degrees = 360 * i / options.length
      setTurn((angle) => angle + ((degrees - angle % 360 + 540) % 360) - 180)
    }
    setActive(i)
  }
  const close = (tool?: string) => {
    if (gone.current || busy.current) return
    gone.current = true
    setClosing(true)
    const hide = async () => {
      if (inTauri) await invoke("wheel_close", { id, tool: tool ?? null })
      if (panel) clearQueue(panel.op)
      onClose()
      if (!inTauri) window.close()
    }
    window.setTimeout(() => void hide(), getPrefs().reduceMotion || window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 100)
  }
  const change = (next: typeof branch) => {
    pointer.current = -1
    setBranch(next)
    highlight(-1)
  }
  const back = () => branch && !panel ? change(null) : close()
  const stop = () => {
    if (busy.current && panel) void stopQueue(panel.op)
  }
  const choose = async (option?: Choice, release = false) => {
    if (!option || busy.current || gone.current || panel || error) return
    if ("menu" in option) {
      if (release && option.release) {
        await choose({ ...option.release, label: `${option.label} · ${option.release.label}` })
      } else change(option)
      return
    }
    if ("tool" in option) return close(option.tool)
    const { op, target, settings, label } = option
    const name = branch ? `${branch.label} · ${label}` : label
    busy.current = true
    setPanel({ op, name })
    try {
      const results = await runWheelJob(files, op, target, { ...settings, hardware: getPrefs().hardware })
      setPanel({ op, name, results })
    } catch (e) {
      setPanel({ op, name, error: String(e) })
    } finally {
      busy.current = false
    }
  }

  useSignal<number>("morf://wheel-release", (released) => {
    if (released !== id) return
    releasing.current = true
    setHeld(false)
    if (held && pointer.current >= 0) void choose(options[pointer.current], true)
  })
  useSignal("morf://wheel-dismiss", () => close())

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat && !e.key.startsWith("Arrow")) return
      if (e.key === "Escape") {
        if (busy.current) stop()
        else back()
      } else if (e.key === "Backspace") back()
      else if (!panel && !error) {
        const step = e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 1
        if (e.key.startsWith("Arrow") || e.key === "Tab") {
          const delta = e.shiftKey ? -1 : step
          pointer.current = -1
          highlight(((active < 0 && delta < 0 ? 0 : active) + delta + options.length) % options.length)
        } else if (e.key === "Enter" || e.key === " ") void choose(selected)
        else if (/^[1-6]$/.test(e.key)) void choose(options[Number(e.key) - 1])
        else return
      } else return
      e.preventDefault()
    }
    const blur = () => { if (inTauri) close() }
    window.addEventListener("keydown", key)
    window.addEventListener("blur", blur)
    return () => {
      window.removeEventListener("keydown", key)
      window.removeEventListener("blur", blur)
    }
  })

  const message = error || (!options.length && "No actions for this selection.")
  const pitch = 360 / (options.length || 1)
  const radius = 207
  const length = 2 * Math.PI * radius
  const hint = !selected ? (branch ? "Click to go back" : size)
    : "menu" in selected ? (held && selected.release ? `Release · ${selected.release.label}` : `${selected.menu.length} choices`)
    : "tool" in selected ? "Open in Morf" : "Save a copy"
  return (
    <main className={cn("wheel-stage", closing && "is-closing")}
      onPointerDown={(e) => { if (e.currentTarget === e.target) close() }}
      onContextMenu={(e) => { e.preventDefault(); back() }}>
      {panel ? <Progress panel={panel} onStop={stop} onClose={() => close()} /> : message ? (
        <div className="wheel-note" role="alert">
          <Mark className="h-7" />
          <p className="text-[17px]/[22px] tracking-tight">{message}</p>
          <button className="wheel-button" onClick={() => close()}>Close</button>
        </div>
      ) : (
        <div className="wheel-disc" role="menu" tabIndex={-1} aria-label={branch?.label ?? "Morf Wheel"}
          aria-activedescendant={selected ? `choice-${active}` : undefined}
          onPointerMove={(e) => {
            // Some webviews report zero movement even during a drag. Use absolute positions.
            if (origin.current === undefined) return
            if (origin.current && Math.hypot(e.clientX - origin.current[0], e.clientY - origin.current[1]) < 5) return
            origin.current = null
            const i = hit(e, options.length)
            if (i === pointer.current && i === active) return
            pointer.current = i
            highlight(i)
          }}
          onPointerLeave={() => { pointer.current = -1; highlight(-1) }}
          onClick={(e) => {
            const i = hit(e, options.length)
            if (i >= 0) void choose(options[i])
            else back()
          }}>
          <svg className="wheel-dial" viewBox="0 0 440 440" aria-hidden="true">
            <circle cx="220" cy="220" r="88" fill="none" stroke="var(--hair-strong)" />
            {Array.from({ length: 120 }, (_, i) =>
              <path key={i} transform={`rotate(${i * 3} 220 220)`} d={i % 5 === 0 ? "M220 10v8" : "M220 10v3"} stroke={i % 5 ? "var(--hair)" : "var(--hair-strong)"} />
            )}
            {options.length > 1 && options.map((o, i) =>
              <path key={o.label} transform={`rotate(${pitch*(i+.5)} 220 220)`} d="M220 24V132" stroke="var(--hair)" />
            )}
            <g className="wheel-arc" style={{ transform: `rotate(${turn}deg)`, opacity: selected ? 1 : 0 }}>
              <circle cx="220" cy="220" r={radius} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"
                strokeDasharray={`${length/options.length-18} ${length}`} transform={`rotate(${-90-pitch/2+9*360/length} 220 220)`} />
              <circle cx="220" cy="132" r="4" fill="var(--signal)" />
            </g>
          </svg>
          <div className="wheel-options" key={branch?.label ?? "main"}>
            {options.map((choice, i) => {
              const radians = i * Math.PI * 2 / options.length
              return (
                <button key={choice.label} role="menuitem" id={`choice-${i}`} tabIndex={-1}
                  style={{ left: 220 + 149 * Math.sin(radians), top: 220 - 149 * Math.cos(radians), "--i": i } as CSSProperties}
                  className={cn("wheel-item", active === i && "is-active")}
                  onClick={(e) => { e.stopPropagation(); void choose(choice) }}>
                  <span className="label">{String(i + 1).padStart(2, "0")}</span>
                  <span className={cn("wheel-name", choice.label.length > 7 && "is-long")}>{choice.label}{"menu" in choice && <sup>({choice.menu.length})</sup>}</span>
                </button>
              )
            })}
          </div>
          <button className="wheel-hub" tabIndex={-1} aria-label={branch ? "Back" : "Close"}
            onClick={(e) => { e.stopPropagation(); back() }}>
            <Mark className="h-7" />
            <span className="wheel-file" title={title}>{branch?.label ?? title}</span>
            <span aria-live="polite" className="wheel-hint label">{hint}</span>
          </button>
        </div>
      )}
    </main>
  )
}

function Progress({ panel, onStop, onClose }: { panel: Panel; onStop: () => void; onClose: () => void }) {
  const { items } = useQueue(panel.op)
  const done = panel.results?.filter((item) => item.state === "done" && item.output) ?? []
  const unchanged = panel.results?.filter((item) => item.state === "done" && !item.output).length ?? 0
  const saved = done[0]?.output
  const error = panel.error ?? panel.results?.find((i) => i.state === "failed")?.error
  const ended = !!panel.results || !!panel.error
  const progress = items.reduce((sum, item) => sum + Math.max(0, item.progress), 0) / (items.length || 1)
  const fallback = done.some((item) => item.fallback)
  const before = done.reduce((n, item) => n + item.file.size, 0)
  const after = done.reduce((n, item) => n + (item.outSize ?? 0), 0)
  const summary = saved ? items.length === 1 ? "Saved a copy" : `Saved ${done.length} of ${items.length}`
    : error ? "Couldn’t save" : unchanged ? "Already small" : "Stopped"
  return <section className="wheel-note" role="status">
    <Mark className="h-6" />
    <span className="label text-ink-3">{panel.name}</span>
    <p className="text-[28px]/[31px] tracking-[-0.04em]">
      {ended ? summary : `${Math.round(progress * 100)}%`}
    </p>
    {after > 0 && <span className="label text-ink-3">{formatBytes(before)} → {formatBytes(after)}</span>}
    {!ended && <progress className="h-1 w-full accent-ink" max={1} value={progress} />}
    {fallback && <span>Saved to Downloads</span>}
    {unchanged > 0 && <span className="text-sm">{unchanged === 1 ? "One file was" : `${unchanged} files were`} already as small as possible.</span>}
    {error && <p className="max-h-24 overflow-auto text-sm break-words">{error}</p>}
    <div className="flex items-center gap-4">
      {saved && <button className="label focus-ring" onClick={() => void reveal(saved)}>Show file</button>}
      <button className="wheel-button" onClick={ended ? onClose : onStop}>{ended ? "Done" : "Stop"}</button>
    </div>
  </section>
}
