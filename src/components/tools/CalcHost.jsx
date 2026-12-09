import { Suspense, useEffect, useState } from 'react'
import { lazyRetry } from '../../lazyRetry.js'

// Mounted once (App.jsx), always: Calculate and Convert's dialog, wherever it's asked for (the Tools
// page, the phone's Tools, ⌘K, a calculator by name). Apart from ToolHost.jsx, which needs the
// computer's tools, so the calculator opens with Tools switched off, before the computer's list is
// in, and on a phone with no computer. Its code loads when it first opens.
const CalcDialog = lazyRetry(() => import('./Calculate.jsx').then((m) => ({ default: m.CalcDialog })))

export default function CalcHost() {
  // { at, start }: at, a new number each time it's asked for, so it starts afresh; start, what to
  // open it at, as the word to open it said (Calculate.jsx openCalc: a calculator, or a line).
  const [open, setOpen] = useState(null)
  useEffect(() => {
    // (The phone's own, run on the phone, is PhoneHost's: src/phonetools.)
    const on = (e) => { if (e.detail?.id === 'calc' && e.detail.where !== 'phone' && e.detail.where !== 'away') setOpen({ at: Date.now(), start: e.detail.start || null }) }
    window.addEventListener('bridge-tool', on)
    return () => window.removeEventListener('bridge-tool', on)
  }, [])
  if (!open) return null
  return <Suspense fallback={null}><CalcDialog key={open.at} start={open.start} onClose={() => setOpen(null)} /></Suspense>
}
