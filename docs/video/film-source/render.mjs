// Renders the Morf brand film (index.html) frame by frame in headless Chrome, then encodes it.
// Fonts and the logo come from website/assets; run fetch-ffmpeg first. Output: docs/video/morf-film.mp4.
//   node render.mjs 60            → frames/ at 60 fps, then morf-film.mp4
//   node render.mjs 2 preview     → a few frames per second into preview/ for checking
import { spawn, execFileSync } from "node:child_process"
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const FPS = Number(process.argv[2] || 60)
const preview = process.argv[3] === "preview"
const OUT = join(here, preview ? "preview" : "frames")
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe"
const repo = join(here, "..", "..", "..")
const FFMPEG = join(repo, "src-tauri", "binaries", process.platform === "win32" ? "ffmpeg-x86_64-pc-windows-msvc.exe" : "ffmpeg")
const PORT = 9555

const server = spawn("python", ["-m", "http.server", "4401", "--directory", repo], { stdio: "ignore" })
const chrome = spawn(CHROME, [
  "--headless=new", `--remote-debugging-port=${PORT}`, "--window-size=1920,1080", "--hide-scrollbars",
  "--force-device-scale-factor=1", "--disable-gpu-vsync", "--font-render-hinting=none",
  `--user-data-dir=${join(here, ".chrome")}`, "about:blank",
], { stdio: "ignore" })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const done = () => { chrome.kill(); server.kill() }

try {
  let targets
  for (let i = 0; i < 50; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json(); if (targets.some((t) => t.type === "page")) break } catch {}
    await sleep(200)
  }
  const page = targets.find((t) => t.type === "page")
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r) => (ws.onopen = r))
  let id = 0
  const pending = new Map()
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id) } }
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })) })
  const ev = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description)
    return r.result?.result?.value
  }

  await send("Page.enable")
  await send("Emulation.setDeviceMetricsOverride", { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false })
  await send("Page.navigate", { url: "http://127.0.0.1:4401/docs/video/film-source/index.html" })
  await sleep(1500)
  const duration = await ev("window.ready")
  console.log("duration", duration.toFixed(2), "s")

  rmSync(OUT, { recursive: true, force: true })
  mkdirSync(OUT)
  const total = Math.ceil(duration * FPS)
  for (let f = 0; f < total; f++) {
    await ev(`seek(${(f / FPS).toFixed(5)})`)
    const shot = await send("Page.captureScreenshot", { format: preview ? "jpeg" : "png", quality: preview ? 80 : undefined, captureBeyondViewport: false })
    writeFileSync(join(OUT, `f${String(f).padStart(5, "0")}.${preview ? "jpg" : "png"}`), Buffer.from(shot.result.data, "base64"))
    if (f % 300 === 0) console.log(`frame ${f}/${total}`)
  }
  ws.close()
  done()

  if (preview) {
    execFileSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-framerate", String(FPS), "-i", join(OUT, "f%05d.jpg"),
      "-vf", "scale=384:-1,tile=8x12:padding=4:color=gray", "-frames:v", "1", join(here, "preview.png")])
    console.log("preview.png")
  } else {
    execFileSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", "-framerate", String(FPS), "-i", join(OUT, "f%05d.png"),
      "-c:v", "libx264", "-preset", "slow", "-crf", "14", "-pix_fmt", "yuv420p", "-movflags", "+faststart", join(here, "..", "morf-film.mp4")])
    console.log("morf-film.mp4")
  }
} catch (e) {
  done()
  throw e
}
