// Run with Node 22.6+ and --experimental-strip-types. No browser or desktop permissions required.
import assert from "node:assert/strict"
import test from "node:test"
import { sector, wheelChoices } from "../src/lib/wheel.ts"
import { comboFrom, keysOf } from "../src/lib/shortcuts.ts"

test("the recorder preserves both defaults, accepts punctuation and leaves ordinary typing alone", () => {
  const m = { code: "KeyM", key: "M", shiftKey: true }
  assert.equal(comboFrom({ ...m, ctrlKey: true }), "ctrl+shift+m")
  assert.equal(comboFrom({ ...m, metaKey: true }), "super+shift+m")
  assert.equal(comboFrom({ code: "Comma", key: ",", ctrlKey: true }), "ctrl+comma")
  assert.deepEqual(keysOf("ctrl+comma"), ["Ctrl", ","])
  assert.equal(comboFrom(m), null)
  assert.equal(comboFrom({ code: "F9", key: "F9" }), "f9")
})

const catalog = [
  ["jpeg", "JPEG", "image"], ["png", "PNG", "image"], ["from-pdf-txt", "Text", "pdf"],
  ["mp3", "MP3", "audio", "video"], ["mp4-h264", "MP4", "video"],
].map(([id, label, ...accepts]) => ({ id, label, accepts }))
const choices = (...kinds) => wheelChoices(kinds.map(kind => ({ kind })), catalog)
const labels = list => list.map(action => action.label)

test("only installed encoders appear, and the full tool stays reachable", () => {
  const image = choices("image")
  assert.deepEqual(labels(image), ["Convert", "Compress", "Resize", "Cutout", "Palette", "Read"])
  assert.deepEqual(labels(image[0].menu), ["JPEG", "PNG", "More"])
  assert.equal(image[0].menu.at(-1).tool, "convert")
  assert.equal(image[1].menu[1].settings.level, "balanced")
  assert.equal(image[1].release, image[1].menu[1])
  assert.equal(image[0].release, undefined)
  assert.equal(image[2].menu[1].settings.percent, 50)
})

test("PDF actions pass their exact mode to the editor", () => {
  const pdf = choices("pdf")
  assert.deepEqual(pdf.slice(2).map(action => action.tool), ["pdf-sign", "pdf-split", "pdf-organise", "ocr"])
  assert.equal(pdf[0].menu[0].target, "from-pdf-txt")
  assert.equal(choices("pdf", "image")[1].tool, "pdf-merge")
})

test("batches expose only common operations", () => {
  assert.deepEqual(labels(choices("image", "image")), ["Convert", "Compress", "Resize", "Merge", "Rename"])
  assert.deepEqual(labels(choices("video", "audio")[0].menu), ["MP3", "More"])
  assert.deepEqual(labels(choices("pdf", "video")), ["Compress", "Rename"])
  assert.deepEqual(labels(choices("unknown", "image")), ["Rename"])
  assert.deepEqual(choices(), [])
  assert.deepEqual(wheelChoices([{ kind: "image" }, { problem: "Missing file" }], catalog), [])
})

test("audio extraction and transcription use different routes", () => {
  const video = choices("video")
  assert.equal(video.find(action => action.label === "Audio").menu[0].target, "mp3")
  assert.equal(video.find(action => action.label === "Transcribe").tool, "transcribe")
  assert.ok(!labels(choices("video", "video")).includes("Transcribe"))
})

test("all visible sectors hit clockwise from noon, including both sides of zero", () => {
  for (let count = 1; count <= 6; count++) {
    for (let i = 0; i < count; i++) {
      for (const offset of [-0.49, 0, 0.49]) {
        const angle = 2 * Math.PI * (i + offset) / count
        assert.equal(sector(149 * Math.sin(angle), -149 * Math.cos(angle), count), i)
      }
    }
  }
})

test("the centre and outside can never run an action", () => {
  for (const r of [0, 20, 87.9, 221, 1000]) assert.equal(sector(0, -r, 6), -1)
  assert.equal(sector(0, -149, 0), -1)
})
