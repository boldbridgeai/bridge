import { useEffect, useState } from 'react'
import { AddAccount, SignInSheet } from '../lazy.jsx'
import { openSettings } from './SignIn.jsx'
// (The sheet's own styles stay with the first page: styles.css goes over them, and other parts use them.)
import './addAccount.css'
import './agentSetup.css'

// Shown by the app, and by an agent's own window (solo: there it shows an account's sign-in as well,
// which the app shows itself, and has no Settings to open).
export default function SignInHost({ solo = false }) {
  const [now, setNow] = useState(null) // { kind, onDone } | { account, … }
  useEffect(() => {
    const on = (e) => { if (e.detail?.kind) setNow(e.detail) }
    window.addEventListener('bridge-sign-in', on)
    if (solo) window.addEventListener('bridge-add-account', on)
    return () => { window.removeEventListener('bridge-sign-in', on); window.removeEventListener('bridge-add-account', on) }
  }, [solo])
  const close = () => setNow(null)
  if (!now) return null
  if (now.account) return <AddAccount initial={now} onClose={close} />
  return <SignInSheet key={now.kind} kind={now.kind} onDone={now.onDone} onClose={close} onKey={solo ? null : () => { close(); openSettings('providers') }} />
}
