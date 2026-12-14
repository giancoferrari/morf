import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "./index.css"
import App from "./App.tsx"
import { Overlay } from "./screens/Overlay.tsx"
import { Picker } from "./screens/Picker.tsx"
import { Wheel } from "./screens/Wheel.tsx"

// Extra windows share this bundle with the main app. Only the matching screen mounts.
const hash = window.location.hash
const picker = /^#picker-(\d+)$/.exec(hash)

createRoot(document.getElementById("root")!).render(
  <StrictMode>{hash === "#wheel" ? <Wheel /> : hash === "#overlay" ? <Overlay /> : picker ? <Picker index={Number(picker[1])} /> : <App />}</StrictMode>,
)
