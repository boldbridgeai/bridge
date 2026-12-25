import { useState } from 'react'
import { BASE, onThisComputer } from '../../api.js'
import { useFeature } from '../../trials.js'
import { useRemote, remoteDo } from './remote.js'

export const desktop = () => (window.bridgeApp?.desktop && window.bridgeApp.remote ? window.bridgeApp : null)

// active: look at all (the devices menu looks only while it's open). always: with Remote Screen and Preview
// off too (Which Devices May Connect, Screen Sharing Notifications).
export function useControl(active = true, always = false) {
  const here = onThisComputer()
  const on = useFeature('remote-screen')
  const r = useRemote(BASE, 4000, (on || always) && active)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const set = async (want) => {
    setBusy(true)
    setErr(null)
    try {
      // Turned on at a Mac: macOS's own Accessibility question now, never before.
      if (want && r.data?.os === 'mac' && r.data?.access?.password) await desktop()?.remote.controlAsk().catch(() => null)
      await remoteDo(BASE, '/control', { on: want })
      r.refresh()
    } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }
  return { on, here, data: r.data, error: r.error, busy, err, set, refresh: r.refresh }
}
