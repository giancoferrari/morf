import type { FileInfo, JobSettings, Target } from "./engine"
import type { QueueOp } from "./queue"

export interface Selection {
  id: number
  files: FileInfo[]
  error?: string
}
type QuickAction = { label: string; op: QueueOp; target?: string; settings: JobSettings }
export type Choice =
  | { label: string; menu: Choice[]; release?: QuickAction }
  | { label: string; tool: string }
  | QuickAction

const open = (label: string, tool: string): Choice => ({ label, tool })
const formats = (ids: string[], targets: Target[]): Choice[] =>
  ids.flatMap((id) => {
    const target = targets.find((t) => t.id === id)
    return target ? [{ label: target.label, target: id, op: "convert" as const, settings: {} }] : []
  })

export function wheelChoices(files: FileInfo[], catalog: Target[]): Choice[] {
  if (!files.length || files.some((file) => file.problem)) return []
  const all = (...kinds: string[]) => files.every((file) => kinds.includes(file.kind))
  const one = files.length === 1
  const actions: Choice[] = []
  const targets = catalog.filter((target) => files.every((file) => target.accepts.includes(file.kind)))
  if (targets.length) {
    const ids = all("image") ? ["jpeg", "png", "webp", "avif", "pdf-image"]
      : all("pdf") ? ["from-pdf-png", "from-pdf-jpeg", "from-pdf-txt"]
      : all("video") ? ["mp4-h264", "webm-vp9", "gif", "mkv"]
      : ["mp3", "wav", "flac", "m4a-aac"]
    actions.push({ label: "Convert", menu: [...formats(ids, targets), open("More", "convert")] })
  }
  if (all("image", "pdf", "video", "audio")) {
    const levels = ["light", "balanced", "strong"] as const
    const presets = levels.map((level) => ({ label: level[0].toUpperCase() + level.slice(1), op: "compress" as const, settings: { level } }))
    actions.push({ label: "Compress", menu: [...presets, open("More", "compress")], release: presets.find((p) => p.settings.level === "balanced") })
  }
  if (all("image")) {
    actions.push({ label: "Resize", menu: [
      ...[75, 50, 25].map((percent) => ({ label: percent + "%", op: "resize" as const, settings: { resizeMode: "percent" as const, percent } })),
      open("More", "resize"),
    ] })
    if (one) actions.push(open("Cutout", "cutout"), open("Palette", "palette"))
  }
  if (all("pdf") && one) actions.push(open("Sign", "pdf-sign"), open("Split", "pdf-split"), open("Organise", "pdf-organise"))
  if (all("image", "pdf")) actions.push(one ? open("Read", "ocr") : open("Merge", "pdf-merge"))
  if (all("video")) {
    const audio = formats(["mp3", "wav", "flac", "m4a-aac"], targets)
    if (audio.length) actions.push({ label: "Audio", menu: audio })
  }
  if (all("audio", "video") && one) actions.push(open("Transcribe", "transcribe"))
  if (actions.length < 6) actions.push(open("Rename", "rename"))
  return actions
}

/** Sectors centred on twelve o'clock, clockwise. The hub is deliberately neutral. */
export function sector(x: number, y: number, count: number) {
  const radius = Math.hypot(x, y)
  if (radius < 88 || radius > 220 || count < 1) return -1
  const turn = Math.atan2(x, -y) / (Math.PI * 2)
  return (Math.round(turn * count) + count) % count
}
