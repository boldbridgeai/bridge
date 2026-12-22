import { useEffect, useRef } from 'react'

// What's under the ⋯ of the screen in front: each screen (an agent, Meetings, a meeting) keeps its
// ⋯'s items here by its id (an agent's paneId, view:meetings, view:meeting:<id>), so ⌘K offers the
// same under "On This Screen". A screen shows one main action; the rest is a click away in ⋯ and a
// few keys away in ⌘K, on the computer and the phone alike.
const byId = new Map()

// Items as a Menu takes them ({ icon, label, run, disabled }, '-' between groups, false for none).
// The hook gives a ref: the screen puts its ⋯'s items in .current as it draws them (so a screen
// with an early return calls the hook before it).
export function useScreenActions(id) {
  const latest = useRef([])
  useEffect(() => {
    if (!id) return undefined
    const mine = { get: () => latest.current }
    byId.set(id, mine)
    return () => { if (byId.get(id) === mine) byId.delete(id) }
  }, [id])
  return latest
}

// The screen's items, for ⌘K: what can be run now (no separators, nothing turned off).
export function screenActions(id) {
  const items = (id && byId.get(id)?.get()) || []
  return items.filter((x) => x && x !== '-' && !x.disabled && typeof x.run === 'function')
}
