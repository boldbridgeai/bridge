// The models starred in the picker, kept in your settings (favoriteModels), so your phone has the
// same: each as "<agent> <model id>" ("claude claude-opus-5-6", "chat openai:gpt-6.3-astra").
import { useCallback, useState } from 'react'
import { api, settingsChanged, usePoll } from '../../api.js'

const same = (list, of, row) => list.filter((f) => f.startsWith(`${of} `) && row.ids.includes(f.slice(of.length + 1)))
export function useFavorites() {
  const { data } = usePoll('/config', 10 * 60 * 1000)
  const [mine, setMine] = useState(null) // as changed here, until your settings have it
  const list = mine || data?.favoriteModels || []
  const toggle = useCallback((of, row) => {
    const had = same(list, of, row)
    const next = had.length ? list.filter((f) => !had.includes(f)) : [...list, `${of} ${row.id}`].slice(-60)
    setMine(next)
    api('/settings', { method: 'PATCH', body: { favoriteModels: next.length ? next : null } }).then(() => settingsChanged()).catch(() => setMine(null))
  }, [list])
  return { list, toggle, has: (of, row) => same(list, of, row).length > 0 }
}
