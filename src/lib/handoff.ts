/**
 * Files handed to a tool that reads drops on its own screen (PDF, Read…), for when they arrive
 * before the screen is open: dropped on the index, or sent from the right-click menu.
 */
import { useEffect, useEffectEvent } from "react"
import type { ToolId } from "./tools"

type Delivery = { paths: string[]; action?: string }
const waiting = new Map<ToolId, Delivery>()
const events = new EventTarget()

export function handOff(tool: ToolId, paths: string[], action?: string) {
  waiting.set(tool, { paths, action })
  events.dispatchEvent(new Event(tool))
}

/** Deliver once, even if the tool was already visible when Wheel invoked it. */
export function useHandoff(tool: ToolId, receive: (paths: string[], action?: string) => void, ready = true) {
  const deliver = useEffectEvent(receive)
  useEffect(() => {
    if (!ready) return
    const take = () => {
      const delivery = waiting.get(tool)
      if (!delivery) return
      waiting.delete(tool)
      deliver(delivery.paths, delivery.action)
    }
    events.addEventListener(tool, take)
    take()
    return () => events.removeEventListener(tool, take)
  }, [tool, ready])
}
