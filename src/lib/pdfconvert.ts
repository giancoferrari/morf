/**
 * Convert's PDF formats. The engine has no PDF renderer, so pages are drawn here with pdf.js and
 * the results written through `save_beside`. One page becomes one file; more pages go in a folder.
 */
import { files as fileApi, type JobSettings } from "./engine"
import { folderBeside, forget, openPdf } from "./pdf"
import { basename } from "./utils"

/** Pages wider than this many pixels are drawn smaller, so a poster at 300 dpi can't run out of memory. */
const MAX_SIDE = 8000

export interface WindowJob {
  target: string
  path: string
  settings: JobSettings
  outDir: string | null
  onProgress: (fraction: number) => void
  stopped: () => boolean
}

/** Returns the saved file (or folder) and its size, or null when stopped part way. */
export async function convertPdf(job: WindowJob): Promise<{ output: string; size: number } | null> {
  try {
    return job.target === "from-pdf-txt" ? await toText(job) : await toImages(job)
  } finally {
    forget(job.path)
  }
}

async function toText({ path, outDir, onProgress, stopped }: WindowJob) {
  const doc = await openPdf(path)
  const pages: string[] = []
  for (let n = 1; n <= doc.numPages; n++) {
    if (stopped()) return null
    const content = await (await doc.getPage(n)).getTextContent()
    let text = ""
    for (const item of content.items) {
      if (!("str" in item)) continue
      text += item.str
      if (item.hasEOL) text += "\n"
    }
    pages.push(text.replace(/[ \t]+\n/g, "\n").trim())
    onProgress(n / doc.numPages)
  }
  const text = pages.filter(Boolean).join("\n\n")
  if (!text) throw new Error("This PDF has no text in it, only pictures of pages. Read can pull the words out.")
  const output = await fileApi.saveBeside(path, "", "txt", text + "\n", outDir)
  return { output, size: new TextEncoder().encode(text).length + 1 }
}

async function toImages({ target, path, settings, outDir, onProgress, stopped }: WindowJob) {
  const jpeg = target === "from-pdf-jpeg"
  const ext = jpeg ? "jpg" : "png"
  const dpi = Number(settings.pageDpi ?? "150")
  const quality = (settings.imageQuality ?? 82) / 100
  const doc = await openPdf(path)
  const count = doc.numPages

  // One page sits next to the PDF; several go in a folder, numbered so they sort in order.
  let beside = path
  let folder: string | null = null
  if (count > 1) {
    folder = await folderBeside(path, " (pages)", outDir)
    const sep = folder.includes("\\") ? "\\" : "/"
    beside = `${folder}${sep}${basename(path)}`
  }
  const digits = String(count).length

  let size = 0
  let last = ""
  for (let n = 1; n <= count; n++) {
    if (stopped()) return null
    const page = await doc.getPage(n)
    const base = page.getViewport({ scale: 1 })
    let scale = dpi / 72
    const side = Math.max(base.width, base.height) * scale
    if (side > MAX_SIDE) scale *= MAX_SIDE / side
    const viewport = page.getViewport({ scale })

    const canvas = document.createElement("canvas")
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    const ctx = canvas.getContext("2d")!
    ctx.fillStyle = "#fff"
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvas, viewport }).promise
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, jpeg ? "image/jpeg" : "image/png", quality))
    canvas.width = canvas.height = 0
    page.cleanup()
    if (!blob) throw new Error(`Page ${n} is too big to draw. Try a lower resolution.`)

    const bytes = new Uint8Array(await blob.arrayBuffer())
    last = folder
      ? await fileApi.saveBeside(beside, ` ${String(n).padStart(digits, "0")}`, ext, bytes)
      : await fileApi.saveBeside(beside, "", ext, bytes, outDir)
    size += bytes.length
    onProgress(n / count)
  }
  return { output: folder ?? last, size }
}
