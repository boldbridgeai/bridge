// What a dialog needs that hardly changes (the agents installed here, your settings), kept from the
// last time it was asked: what opens with it shows it at once, and asks again behind it. Asked for
// once as the app starts (warm), so New Agent has it before it's first opened.
import { useCallback, useEffect, useState } from 'react'
import { api } from './api.js'

const kept = new Map() // path -> its last answer
const asking = new Map() // path -> the request under way
export const known = (path) => kept.get(path) ?? null
export function ask(path) {
  if (!asking.has(path)) asking.set(path, api(path).then((d) => { kept.set(path, d); return d }).finally(() => asking.delete(path)))
  return asking.get(path)
}
export const warm = (...paths) => { for (const p of paths) if (!kept.has(p)) ask(p).catch(() => {}) }

// { data (null: not known yet), error, refresh }
export function useKnown(path) {
  const [s, set] = useState(() => ({ data: known(path), error: null }))
  const refresh = useCallback(() => ask(path).then((data) => { set({ data, error: null }); return data }, (error) => { set((x) => ({ ...x, error })); throw error }), [path])
  useEffect(() => { refresh().catch(() => {}) }, [refresh])
  return { ...s, refresh }
}
