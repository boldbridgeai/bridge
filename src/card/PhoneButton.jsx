import { useCallback, useState } from 'react'
import { PhoneCard } from '../lazy.jsx'
import { Tick, useMeetings, useElapsed } from '../components/meetings/recording.jsx'
import { needWords } from '../needs.js'
import { t } from '../i18n/index.js'
import './phonebutton.css'

// Bridge AI's icon at the start of a phone's top bar: the one card's button (Phone.jsx, the card the menu
// bar's icon opens on the computer), saying at a glance what that icon does there. A dot while agents
// work, how many need you, and the time by a red dot while a meeting records on this phone: first, as its
// Stop is what you may be looking for.
const clock = (s) => { const n = Math.max(0, Math.floor(s)); const h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60), ss = String(n % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}` }

// needs: how many need you. working: whether any agent is at work. The rest is the card's.
export default function PhoneButton({ needs = 0, working = false, ...card }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const m = useMeetings()
  const rec = m?.rec || null
  const elapsed = useElapsed(rec)
  const says = [rec ? (rec.paused ? t('Paused') : t('Recording')) : null, needs ? needWords(needs) : null, working ? t('Working') : null].filter(Boolean).join(', ')
  return (
    <>
      <button type="button" className={`card-btn${rec ? ' rec' : ''}${rec?.paused ? ' paused' : ''}`} onClick={() => setOpen((v) => !v)} aria-haspopup="dialog" aria-expanded={open} aria-label={says ? `Bridge AI: ${says}` : 'Bridge AI'}>
        <span className="card-btn-mark"><img src={`${import.meta.env.BASE_URL}mark.svg`} alt="" width="24" height="24" />{working && !rec && !needs && <i className="card-btn-work" />}</span>
        {rec && <span className="card-btn-time"><i aria-hidden="true" /><Tick text={clock(elapsed)} /></span>}
        {needs > 0 && <b className="card-btn-n">{needs > 99 ? '99+' : needs}</b>}
      </button>
      {open && <PhoneCard m={m} elapsed={elapsed} onClose={close} {...card} />}
    </>
  )
}
