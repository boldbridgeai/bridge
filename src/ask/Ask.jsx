import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { VoiceSetup, MicFix } from '../components/Composer.jsx'
import { api } from '../api.js'
import { t } from '../i18n/index.js'
import { sentTo } from '../sendbox.js'
import { useDictation, getState, configure, press, release, finish, cancel, dismiss, retry, targetFromFocus, keysPlatform } from '../dictation/controller.js'
import { Morph, Listening, Working, Done } from '../dictation/Pill.jsx'
import { route, wantsPicture } from '../../shared/ask/route.js'
import { sayWhen } from '../../shared/ask/when.js'
import '../dictation/dictation.css'
import './ask.css'

// Ask From Any App's window (?anywhere=1, desktop/askapp.js): over whatever app you're in, in the middle
// at the top, as dictation's pill is. ⌘⇧J tapped there: a box to type in, with what's open and
// selected in that app on one line above it (× takes it off) and who it goes to ("To Chief of Staff",
// or the agent whose name you start with, or "A reminder"); Enter sends it. Held: it listens, the
// same line above, and what you said goes when you let go. Then it waits for the answer, which
// comes back here (the agent's last reply after your message, once it's done working), to Paste
// into the app you asked from, Copy, or Open in Bridge AI. "Remind me to…" says when it'll remind
// you, with Undo, and offers a time when you gave none; a reminder that comes due shows here too,
// with Done and Later. A picture of the window goes only when you ask for one: its button, or
// saying so ("take a screenshot", "look at my screen"). What it needs allowed (Accessibility for
// what's selected, Screen Recording for a picture, Finder for its files) is asked here, the first
// time, saying why. The dictation key, held while you type, puts what you say in the box.
const app = () => window.bridgeApp?.ask || {}
const WIDTH = 480
// How long it waits for an answer before saying it's in Bridge AI.
const WAIT_MS = 10 * 60_000
// Why the answer wasn't pasted (desktop/askapp.js paste's answers).
const WHY = {
  accessibility: () => t('Pasting needs Accessibility.'),
  secure: () => t('Secure input is on (a password field, or Secure Keyboard Entry), so it wasn\'t pasted.'),
  moved: () => t('Another app is in front now, so it wasn\'t pasted.'),
  focus: () => t('Bridge AI was in front, so it wasn\'t pasted.'),
  held: () => t('A key was still held down, so it wasn\'t pasted.'),
  unknown: () => t('Bridge AI couldn\'t tell which app to paste into, so it wasn\'t pasted. Copy it instead.'),
  lines: () => t('It has more than one line, and here Bridge AI can\'t tell what it would go into, so it isn\'t typed in. Copy it instead.'),
  terminal: (x) => t('{app} is a terminal, where each of these {n} lines would run as a command.', { app: x?.app || t('That app'), n: x?.lines || 2 }),
  failed: () => t('Couldn\'t paste it there.'),
}
// An answer as it's shown and pasted (desktop/askapp.js answerText does the same as it pastes): line
// breaks of every kind as one, no control or bidi characters, none at its ends.
const plain = (v) => String(v ?? '').replace(/\r\n?|[\u000B\u000C\u0085\u2028\u2029]/g, '\n').replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069\u200B-\u200D\u2060\uFEFF]/g, '').trim()
const pasteKey = () => (keysPlatform() === 'darwin' ? '⌘V' : 'Ctrl+V')
const clipText = (s, n) => { const x = String(s || '').replace(/\s+/g, ' ').trim(); return x.length > n ? `${x.slice(0, n - 1)}…` : x }
// When a reminder is, in words ("tomorrow at 9:00 AM").
const whenSaid = (at) => (at ? sayWhen(at, new Date()) : '')
const later = (mins) => new Date(Date.now() + mins * 60e3).toISOString()
const at = (h, plusDays = 0) => { const d = new Date(); d.setDate(d.getDate() + plusDays); d.setHours(h, 0, 0, 0); return d.toISOString() }

export default function Ask() {
  const s = useDictation()
  const [view, setView] = useState('idle') // idle | press | typing | listening | sending | waiting | answer | reminder | due | tool | note
  const [ctx, setCtx] = useState(null) // what's in front: { app, kind, title, document, url, text, files, never, mail, needs, more }
  const [ctxOn, setCtxOn] = useState(true) // × takes it off, for this ask
  const [picture, setPicture] = useState(null) // { image, width, height }
  const [picNote, setPicNote] = useState(null) // why there's no picture
  const [text, setText] = useState('')
  const [to, setTo] = useState(null) // a pane picked from the list (null: by your words)
  const [picking, setPicking] = useState(false)
  const [targets, setTargets] = useState({ agents: [], chief: null, tools: [] })
  const [sent, setSent] = useState(null) // the server's answer to the ask
  const [answer, setAnswer] = useState(null) // { text, name, paneId }
  const [done, setDone] = useState(null) // what was done, said for a moment
  const [err, setErr] = useState(null)
  const [why, setWhy] = useState(null) // why the answer wasn't pasted
  const [due, setDue] = useState([]) // reminders that came due
  const [made, setMade] = useState(null) // a reminder just made
  const [tool, setTool] = useState(null) // what a tool gave back
  const [shown, setShown] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const [room, setRoom] = useState(48)
  const [status, setStatus] = useState(null) // the desktop app's: { cap: { paste, picture, … } }
  const area = useRef(null)
  const menu = useRef(null)
  const n0 = useRef(0) // this press's number (the desktop app's), so an earlier one's news doesn't land
  const run = useRef(0) // each ask: a later one stops the last one's wait
  const voice = useRef(false) // what the controller hears is this window's ask (not words for the box)
  const lastAt = useRef(0) // the result last sent
  const hideTimer = useRef(null)
  const goTimer = useRef(null)
  const ctxRef = useRef(null) // what's in front, as it is now (a spoken ask waits for the rest of it)
  const away = useRef(false) // closed while it waited: the answer brings the window back
  const [stuck, setStuck] = useState(null) // the agent asked needs you (a permission, a question) before it can answer
  const [keep, setKeep] = useState(false) // the window's title, page and file go though nothing's selected
  const [take, setTake] = useState(false) // the desktop's selection, from an app that may not be the one in front, goes
  const [whyApp, setWhyApp] = useState(null) // the terminal a paste would go into, waiting for your OK
  const [checkPic, setCheckPic] = useState(false) // a picture your words asked for, shown before it goes
  const putCtx = (c) => { ctxRef.current = c; setCtx(c) }

  const loadStatus = () => app().status?.().then((x) => { if (x) setStatus(x) }, () => {})
  const loadTargets = () => api('/ask/targets').then(setTargets, () => {})
  useEffect(() => {
    document.title = t('Ask')
    api('/config').then((c) => configure(c.dictation || {}), () => {})
    loadStatus()
  }, [])
  // Gone: it fades, then the window hides; unless a reminder came due meanwhile, which shows then.
  const dueRef = useRef([])
  const hide = () => {
    clearTimeout(goTimer.current)
    setLeaving(true)
    goTimer.current = setTimeout(() => {
      setLeaving(false); setPicking(false); dismiss()
      if (dueRef.current.length) { setView('due'); return }
      setView('idle')
      app().hide?.()
    }, 140)
  }
  const hideIn = (ms) => { clearTimeout(hideTimer.current); hideTimer.current = setTimeout(hide, ms) }
  const reset = () => {
    clearTimeout(hideTimer.current); clearTimeout(goTimer.current); setLeaving(false)
    putCtx(null); setCtxOn(true); setPicture(null); setPicNote(null); setText(''); setTo(null); setPicking(false); setStuck(null); setKeep(false); setTake(false); setWhyApp(null); setCheckPic(false)
    away.current = false
    setSent(null); setAnswer(null); setDone(null); setErr(null); setWhy(null); setMade(null); setTool(null)
    run.current++
    setShown((x) => x + 1)
  }

  // ---------- From the desktop app ----------
  useEffect(() => {
    const on = (e) => handle(e.detail || {})
    window.addEventListener('bridge-ask', on)
    app().ready?.().then((list) => { for (const d of list || []) handle(d) }, () => {})
    return () => window.removeEventListener('bridge-ask', on)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  function handle(d) {
    if (d.type === 'reminder') {
      if (!d.reminder?.id || dueRef.current.some((x) => x.id === d.reminder.id)) return
      dueRef.current = [...dueRef.current, d.reminder]
      setDue(dueRef.current)
      setView((v) => (v === 'idle' ? 'due' : v))
      return
    }
    // A new press: what the last one showed goes.
    if (['press', 'down', 'type'].includes(d.type) && Number.isFinite(d.n) && d.n !== n0.current) { n0.current = d.n; reset(); loadTargets(); loadStatus() }
    if (Number.isFinite(d.n) && d.n !== n0.current) return
    if (d.type === 'press') setView('press')
    else if (d.type === 'context') putCtx(d.context || null)
    else if (d.type === 'down') startVoice(d.at)
    else if (d.type === 'up') release(d.at)
    else if (d.type === 'type') setView('typing')
    else if (d.type === 'cancel') { if (voice.current) { voice.current = false; cancel() } hide() } else if (d.type === 'close') hide()
  }
  function startVoice(at) {
    voice.current = true
    setView('listening')
    press({ kind: 'hud', anywhere: true, app: null, sentence: true }, at)
  }
  // What you said: sent as soon as it's here.
  useEffect(() => {
    const r = s.result
    if (!voice.current || !r?.text || lastAt.current === r.at) return
    lastAt.current = r.at
    voice.current = false
    send(r.text, 'voice')
  }, [s.result?.at]) // eslint-disable-line react-hooks/exhaustive-deps
  // The dictation key while you type in the box: what you say goes in the box, at the cursor.
  useEffect(() => {
    const on = (e) => {
      const d = e.detail || {}
      if (view !== 'typing') return
      if (d.type === 'down') { voice.current = false; press(targetFromFocus(), d.at) } else if (d.type === 'up') release(d.at)
      else if (d.type === 'cancel') cancel()
    }
    window.addEventListener('bridge-dictate-key', on)
    return () => window.removeEventListener('bridge-dictate-key', on)
  }, [view])
  // A voice that couldn't be heard (too short, nothing said, the mic or the speech model to set up):
  // said here.
  useEffect(() => { if (voice.current && (s.note || s.setup) && s.phase === 'idle') { voice.current = false; setView('note') } }, [s.note, s.setup, s.phase])

  // ---------- The window ----------
  const phase = s.phase === 'opening' || s.phase === 'listening' ? 'listening' : s.phase === 'working' ? 'working' : view === 'waiting' || view === 'sending' ? 'waiting' : view
  useEffect(() => { app().phase?.(phase) }, [phase])
  useLayoutEffect(() => { app().size?.(WIDTH, Math.ceil(12 + room + (picking && menu.current ? 6 + menu.current.offsetHeight : 0) + 16)) }, [room, picking, targets.agents.length])
  useEffect(() => {
    if (!app().pointer) return
    let over = false
    const say = (v) => { if (v !== over) { over = v; app().pointer(v) } }
    const move = (e) => say(!!e.target?.closest?.('.ask, .ask-menu'))
    const out = () => say(false)
    document.addEventListener('mousemove', move)
    document.documentElement.addEventListener('mouseleave', out)
    return () => { document.removeEventListener('mousemove', move); document.documentElement.removeEventListener('mouseleave', out) }
  }, [])
  // The box has the cursor as it shows, and again once the window has the keyboard.
  useLayoutEffect(() => { if (view === 'typing') area.current?.focus() }, [view, shown])
  useEffect(() => { const f = () => { if (view === 'typing') area.current?.focus() }; window.addEventListener('focus', f); return () => window.removeEventListener('focus', f) }, [view])

  // ---------- Who it goes to ----------
  const routed = text.trim() ? route(text, { agents: targets.agents, tools: targets.tools }) : null
  const picked = to ? targets.agents.find((a) => a.id === to) : null
  const toLabel = picked ? t('To {name}', { name: picked.name })
    : routed?.kind === 'reminder' ? t('A reminder') : routed?.kind === 'tool' ? t('Runs {name}', { name: routed.name })
      : routed?.kind === 'agent' ? t('To {name}', { name: routed.name }) : t('To Chief of Staff')

  // ---------- Sending, and the answer ----------
  // What goes of what's in front: nothing once × took it off, nor from an app never read or Mail; the
  // window's title, page and file only with something selected or when you kept them; the desktop's
  // selection from an app that may not be this one only when you said to (take).
  const goes = () => {
    const c = ctxRef.current
    if (!c || !ctxOn || c.never || c.mail) return null
    const { more: _m, needs: _n, unsure, ...rest } = c
    if (unsure && take && !rest.text) rest.text = unsure
    if (!rest.text && !rest.files?.length && !keep) { delete rest.title; delete rest.url; delete rest.document }
    return rest
  }
  async function send(words, via) {
    const said = String(words || '').trim()
    if (!said) return
    const me = ++run.current
    setErr(null)
    setView('sending')
    // What's still coming of what's in front (Finder's files, a selection read once the key was let
    // go): a moment more for it.
    const until = Date.now() + 2500
    while (ctxRef.current?.more && Date.now() < until) await new Promise((ok) => setTimeout(ok, 100))
    if (me !== run.current) return
    // Asked for in what was said: a picture of the window, shown in the box with your words first (or
    // why there's none), to send with Ask or take off with ×; nothing goes till you say.
    const pic = picture
    if (!pic && !checkPic && via === 'voice' && status?.cap?.picture && wantsPicture(said) && ctxRef.current && !ctxRef.current.never && !ctxRef.current.mail) {
      await takePicture()
      if (me !== run.current) return
      setText(said); setCheckPic(true); setView('typing'); app().keys?.(true)
      return
    }
    if (me !== run.current) return
    app().keys?.(false)
    let r
    try {
      // (× took what's selected off, but a picture's still on: only which app it's of goes with it, for
      // the server to check it may be sent.)
      const c = ctxRef.current
      const context = goes() || (pic?.image && c && !c.never && !c.mail ? { app: c.app, bundle: c.bundle } : null)
      r = await api('/ask', { method: 'POST', body: { text: said, via, ...(to ? { to } : {}), context, ...(keep ? { keep: true } : {}), ...(pic?.image ? { picture: pic.image } : {}) } })
    } catch (e) { if (me === run.current) { setErr(e.message); setView('note') } return }
    if (me !== run.current) return
    setSent(r)
    if (r.kind === 'reminder') { setMade(r.reminder); setView('reminder'); hideIn(r.reminder.at ? 6000 : 15000); return }
    if (r.kind === 'tool') { setTool({ ...r, ...(typeof r.text === 'string' ? { text: plain(r.text) } : {}) }); setView('tool'); return }
    setView('waiting')
    wait(me, r, said)
  }
  // The agent's last reply after your message, once it's done working (the same on two looks in a
  // row: an agent can stop for a moment between steps). Closed meanwhile, the window comes back with
  // it. Stopped on a permission or a question: said, with Open, and it waits on.
  async function wait(me, r, said) {
    const end = Date.now() + WAIT_MS
    const mark = String(r.mark || said).slice(0, 120)
    let last = null
    while (Date.now() < end && me === run.current) {
      await new Promise((ok) => setTimeout(ok, 1500))
      if (me !== run.current) return
      const [tr, tg] = await Promise.all([api(`/agents/${encodeURIComponent(r.paneId)}/transcript`).catch(() => null), api('/ask/targets').catch(() => null)])
      if (me !== run.current) return
      const status = tg?.agents?.find((a) => a.id === r.paneId)?.status
      setStuck(status === 'blocked' ? r.name : null)
      const msgs = tr?.messages || []
      let q = -1
      for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === 'user' && String(msgs[i].text || '').includes(mark)) { q = i; break }
      if (q < 0) continue
      const reply = msgs.slice(q + 1).filter((m) => m.role === 'assistant' && String(m.text || '').trim()).at(-1)
      const text = reply ? plain(reply.text) || null : null
      const settled = !!text && status !== 'working' && status !== 'blocked' && text === last
      last = status === 'working' ? null : text
      if (!settled) continue
      setStuck(null)
      setAnswer({ text, name: r.name, paneId: r.paneId })
      setView('answer')
      if (away.current) { away.current = false; app().show?.() }
      api('/ask/outcome', { method: 'POST', body: { outcome: 'answered', ...(r.picture ? { picture: r.picture } : {}) } }).catch(() => {})
      return
    }
    if (me !== run.current) return
    api('/ask/outcome', { method: 'POST', body: { outcome: 'none', ...(r.picture ? { picture: r.picture } : {}) } }).catch(() => {})
    if (away.current) return
    setErr(t('{name} is still on it. The answer will be in Bridge AI.', { name: r.name }))
    setView('note')
  }
  const copy = async (words) => {
    const me = run.current
    await (app().copy ? app().copy(words) : navigator.clipboard.writeText(words)).catch(() => {})
    api('/ask/outcome', { method: 'POST', body: { outcome: 'copied' } }).catch(() => {})
    if (me !== run.current) return
    setDone(t('Copied. Press {key} to paste it.', { key: pasteKey() }))
    hideIn(2200)
  }
  // lines: you said yes to more than one line going into a terminal.
  const paste = async (words, lines = false) => {
    setWhy(null)
    setWhyApp(null)
    const me = run.current
    const x = await app().paste?.(words, { lines }).catch(() => null)
    if (me !== run.current) return
    if (x?.error === 'terminal') { setWhy('terminal'); setWhyApp({ app: x.app || ctx?.app || null, lines: x.lines || null }); return }
    if (x?.pasted) {
      api('/ask/outcome', { method: 'POST', body: { outcome: 'pasted' } }).catch(() => {})
      setDone(x.read === false ? t('Nothing took it there, so it\'s on the clipboard: press {key} to paste it.', { key: pasteKey() }) : ctx?.app ? t('Pasted into {app}', { app: ctx.app }) : t('Pasted'))
      hideIn(x.read === false ? 3500 : 1200)
    } else setWhy(WHY[x?.error] ? x.error : 'failed')
  }
  const open = () => { app().open?.(answer?.paneId || sent?.paneId || null); hide() }

  // The box's mic: what you say goes in the box, at the cursor, to send as you would what you type
  // (where a key can't be held to talk, Wayland, it's the way to talk; anywhere, it's there).
  const boxListening = !voice.current && (s.phase === 'opening' || s.phase === 'listening')
  const micInBox = () => {
    if (boxListening) { finish(); return }
    if (s.phase !== 'idle') return
    voice.current = false
    dismiss()
    const el = area.current
    if (!el) return
    app().keys?.(true)
    press({ kind: 'field', el, sel: [el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length], sentence: true })
    release(Date.now()) // a click: it listens until it's clicked again
  }

  // ---------- A picture of the window ----------
  async function takePicture() {
    setPicNote(null)
    const x = await app().picture?.().catch(() => null)
    if (x?.image) { setPicture(x); return x }
    setPicNote(x?.error === 'screen' ? 'screen' : 'window')
    return null
  }

  // ---------- Reminders ----------
  // (Each only for this ask: pressed again meanwhile, the next one's window is left as it is.)
  const undo = async () => {
    const id = made?.id
    setDone(t('Reminder deleted')); setMade(null); hideIn(1500)
    if (id) await api(`/reminders/${encodeURIComponent(id)}`, { method: 'DELETE' }).catch((e) => setErr(e.message))
  }
  const retime = async (iso) => {
    if (!made) return
    const me = run.current
    const r = await api(`/reminders/${encodeURIComponent(made.id)}`, { method: 'PATCH', body: { at: iso } }).catch((e) => { setErr(e.message); return null })
    if (me === run.current && r?.reminder) { setMade(r.reminder); hideIn(4000) }
  }
  const dueNow = due[0] || null
  // Done, or later: off the window at once (the next due, or it goes), then saved.
  const settle = async (patch) => {
    if (!dueNow) return
    const id = dueNow.id
    dueRef.current = dueRef.current.filter((x) => x.id !== id)
    setDue(dueRef.current)
    if (!dueRef.current.length && view === 'due') hide()
    if (Object.keys(patch).length) await api(`/reminders/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch }).catch((e) => setErr(e.message))
  }

  // ---------- What it shows ----------
  // (Listening for an ask said, not for words in the box: that's the box's own mic.)
  const listening = view === 'listening' && s.phase !== 'working'
  const shows = view === 'idle' && dueNow ? 'due' : listening ? 'listening' : view === 'listening' ? 'working' : view
  const card = !['listening', 'working', 'press', 'idle'].includes(shows)
  const canPaste = !!status?.cap?.paste && !!app().paste
  const ctxLine = ctx && <Context ctx={ctx} on={ctxOn} onOff={() => setCtxOn(false)} allow={(what) => app().allow?.(what)} keep={keep} onKeep={() => setKeep((v) => !v)} take={take} onTake={() => setTake((v) => !v)} />
  // Who it goes to may act without asking (Full Access, for Chief of Staff its helpers too): said.
  const target = picked || (routed?.kind === 'agent' ? targets.agents.find((a) => a.id === routed.id) : routed?.kind === 'chief' || !routed ? targets.agents.find((a) => a.chief) || (targets.chiefFull ? { name: t('Chief of Staff'), full: true } : null) : null)
  const fullLine = target?.full && <p className="ask-why ask-full small" role="note"><Icon name="alert" size={12} /> {t('{name} has Full Access: what goes along could make it act without asking you.', { name: target.chief ? t('Chief of Staff') : target.name })}</p>
  const pic = picture && (
    <div className="ask-pic">
      <img src={picture.image} alt="" />
      <span className="grow">{checkPic ? t('Your words asked for a picture of the window. It goes when you press Ask; × takes it off.') : ctx?.app ? t('A picture of {app}\'s window goes along', { app: ctx.app }) : t('A picture of the window goes along')}</span>
      <button type="button" className="dp-x" onClick={() => setPicture(null)} aria-label={t('Take the picture off')} title={t('Take the picture off')}><Icon name="x" size={12} /></button>
    </div>
  )
  const picWhy = picNote && (
    <p className="ask-why small" role="status"><Icon name="info" size={12} /> {picNote === 'screen'
      ? <>{t('A picture needs Screen Recording. Turn on Bridge AI Screen there, then reopen it.')} <button type="button" className="link-btn" onClick={() => app().allow?.('screen')}>{t('Open System Settings')}</button></>
      : t('Couldn\'t take a picture of that window.')}</p>
  )
  const toBtn = (
    <button type="button" className="dp-to ask-to" onClick={() => setPicking((v) => !v)} aria-haspopup="menu" aria-expanded={picking}>
      <span>{toLabel}</span> <Icon name="down" size={11} />
    </button>
  )
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); hide() }
    else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(text, checkPic ? 'voice' : 'typed') }
  }
  return (
    <div className={`ask-root${leaving || shows === 'idle' ? ' leaving' : ''}`}>
      <Morph key={shown} className={`ask${card ? ' card' : ''}`} role="dialog" aria-label={t('Ask')} onSize={(z) => setRoom(z.h)}>
        {shows === 'press' && <div className="dp-row"><span className="ask-mark" aria-hidden="true"><Icon name="sparkle" size={13} /></span><span className="dp-what">{t('Ask…')}</span></div>}
        {shows === 'listening' && (
          <div className="ask-listening">
            {ctxLine}
            {fullLine}
            <Listening s={s} to={<span className="dp-to" title={t('Say an agent\'s name first to ask it')}>{t('To Chief of Staff')}</span>} hint={t('Let go to ask · Esc cancels')} onCancel={() => { voice.current = false; cancel(); hide() }} onStop={finish} />
          </div>
        )}
        {shows === 'working' && <Working s={s} />}
        {shows === 'typing' && (
          <div className="dp-card ask-box">
            {ctxLine}
            {fullLine}
            <textarea ref={area} className="ask-text" rows={2} value={text} spellCheck placeholder={t('Ask Chief of Staff, or start with an agent\'s name…')} aria-label={t('What to ask')} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} onPointerDown={() => app().keys?.(true)} />
            {pic}
            {picWhy}
            {s.phase !== 'idle' && !voice.current && <p className="ask-why small"><Icon name="mic" size={12} /> {s.phase === 'working' ? t('Writing out what you said…') : t('Listening… click the mic again when you\'re done.')}</p>}
            {s.note && !voice.current && s.phase === 'idle' && <p className="ask-why small" role="status"><Icon name="info" size={12} /> {s.note}</p>}
            {s.setup && !voice.current && <div className="hud-setup">{s.setup.mic ? <MicFix stale={s.setup.stale} onClose={dismiss} /> : <VoiceSetup initial={s.setup} onReady={retry} onClose={dismiss} />}</div>}
            <div className="ask-actions">
              {toBtn}
              <span className="grow" />
              <button type="button" className={`btn small ask-mic${boxListening ? ' on' : ''}`} data-phase={voice.current ? 'idle' : s.phase} onClick={micInBox} aria-pressed={boxListening} aria-label={boxListening ? t('Done talking') : t('Talk instead')} title={boxListening ? t('Done talking') : t('Talk instead: what you say goes in the box')}><Icon name={boxListening ? 'check' : 'mic'} size={12} /></button>
              {status?.cap?.picture && !picture && ctx && !ctx.never && !ctx.mail && <button type="button" className="btn small" onClick={takePicture} title={t('A picture of the window goes along with what you ask')}><Icon name="camera" size={12} /> {t('Picture of the window')}</button>}
              <button type="button" className="btn small primary" onClick={() => send(text, checkPic ? 'voice' : 'typed')} disabled={!text.trim()}>{t('Ask')}</button>
            </div>
          </div>
        )}
        {(shows === 'sending' || shows === 'waiting') && (
          <div className="dp-row ask-wait" role="status">
            <span className="ask-mark" aria-hidden="true"><Icon name={sent?.kind === 'agent' ? 'chat' : 'helm'} size={13} /></span>
            <span className="dp-what">{stuck ? t('{name} needs you before it can answer.', { name: stuck }) : shows === 'sending' ? t('Asking…') : sent?.queued ? sentTo(sent, sent.name) : sent?.started ? t('Starting Chief of Staff for this…') : t('Asking {name}…', { name: sent?.name || t('Chief of Staff') })}</span>
            {stuck && <button type="button" className="btn small" onClick={open}>{t('Open')}</button>}
            <span className="dp-acts"><button type="button" className="dp-x" onClick={() => { away.current = true; hide() }} aria-label={t('Close')} title={t('Close. The answer comes back here when it\'s ready.')}><Icon name="x" size={13} /></button></span>
          </div>
        )}
        {shows === 'answer' && answer && (
          <div className="dp-card ask-answer">
            <div className="hud-row"><span className="ask-mark" aria-hidden="true"><Icon name={sent?.kind === 'agent' ? 'chat' : 'helm'} size={13} /></span><b className="ask-who">{answer.name}</b>{ctx?.app && <span className="muted small">{t('about {app}', { app: ctx.app })}</span>}<span className="grow" /><button type="button" className="dp-x" onClick={hide} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={12} /></button></div>
            <p className="ask-said">{answer.text}</p>
            {why && <p className="ask-why small" role="status"><Icon name="info" size={12} /> {WHY[why](whyApp)}{why === 'accessibility' && <> <button type="button" className="link-btn" onClick={() => app().allow?.('accessibility')}>{t('Allow it')}</button></>}{why === 'terminal' && <> <button type="button" className="link-btn" onClick={() => paste(answer.text, true)}>{whyApp?.lines ? t('Paste all {n} lines anyway', { n: whyApp.lines }) : t('Paste anyway')}</button></>}</p>}
            {done ? <p className="hud-done" role="status"><Icon name="check" size={12} /> {done}</p> : (
              <div className="ask-actions">
                <button type="button" className="btn small" onClick={open}><Icon name="external" size={12} /> {t('Open')}</button>
                <span className="grow" />
                <button type="button" className="btn small" onClick={() => copy(answer.text)}>{t('Copy')}</button>
                {canPaste && <button type="button" className="btn small primary" onClick={() => paste(answer.text)}>{ctx?.app ? t('Paste into {app}', { app: ctx.app }) : t('Paste')}</button>}
              </div>
            )}
          </div>
        )}
        {shows === 'reminder' && (made || done) && (
          <div className="dp-card ask-reminder">
            {done ? <p className="hud-done" role="status"><Icon name="check" size={12} /> {done}</p> : <>
              <div className="hud-row"><span className="ask-mark" aria-hidden="true"><Icon name="bell" size={13} /></span><span className="ask-rem">{made.at ? t('I\'ll remind you {when}: {what}', { when: whenSaid(made.at), what: made.text }) : t('A reminder with no time yet: {what}', { what: made.text })}</span><span className="grow" /><button type="button" className="dp-x" onClick={hide} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={12} /></button></div>
              <div className="ask-actions">
                <button type="button" className="link-btn" onClick={undo}>{t('Undo')}</button>
                <span className="grow" />
                {!made.at && <>
                  <button type="button" className="btn small" onClick={() => retime(later(60))}>{t('In an hour')}</button>
                  <button type="button" className="btn small" onClick={() => retime(at(18))}>{t('This evening')}</button>
                  <button type="button" className="btn small" onClick={() => retime(at(9, 1))}>{t('Tomorrow morning')}</button>
                </>}
              </div>
            </>}
          </div>
        )}
        {shows === 'due' && dueNow && (
          <div className="dp-card ask-due" role="alert">
            <div className="hud-row"><span className="ask-mark due" aria-hidden="true"><Icon name="bell" size={13} /></span><b className="ask-who">{t('Reminder')}</b>{due.length > 1 && <span className="muted small">{t('{n} more', { n: due.length - 1 })}</span>}<span className="grow" /><button type="button" className="dp-x" onClick={() => settle({})} aria-label={t('Close')} title={t('Close. It stays in Settings › Meetings & Voice › Ask From Any App.')}><Icon name="x" size={12} /></button></div>
            <p className="ask-said">{dueNow.text}</p>
            {dueNow.app && <p className="muted small ask-made">{t('Made in {app}', { app: dueNow.app })}</p>}
            <div className="ask-actions">
              <button type="button" className="btn small" onClick={() => settle({ at: later(10) })}>{t('In 10 minutes')}</button>
              <button type="button" className="btn small" onClick={() => settle({ at: at(9, 1) })}>{t('Tomorrow')}</button>
              <span className="grow" />
              <button type="button" className="btn small primary" onClick={() => settle({ done: true })}><Icon name="check" size={12} /> {t('Done')}</button>
            </div>
          </div>
        )}
        {shows === 'tool' && tool && (
          <div className="dp-card ask-answer">
            <div className="hud-row"><span className="ask-mark" aria-hidden="true"><Icon name="tool" size={13} /></span><b className="ask-who">{tool.name}</b><span className="grow" /><button type="button" className="dp-x" onClick={hide} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={12} /></button></div>
            <p className="ask-said">{tool.text || tool.file || t('Done.')}</p>
            {done ? <p className="hud-done" role="status"><Icon name="check" size={12} /> {done}</p> : (tool.text || tool.file) && (
              <div className="ask-actions"><span className="grow" />
                <button type="button" className="btn small" onClick={() => copy(tool.text || tool.file)}>{t('Copy')}</button>
                {tool.text && canPaste && <button type="button" className="btn small primary" onClick={() => paste(tool.text)}>{t('Paste')}</button>}
              </div>
            )}
          </div>
        )}
        {shows === 'note' && (
          <div className="dp-card">
            {s.setup && !err ? (
              <div className="hud-setup">{s.setup.mic ? <MicFix stale={s.setup.stale} onClose={hide} /> : <VoiceSetup initial={s.setup} onReady={retry} onClose={hide} />}</div>
            ) : (
              <div className="hud-row">
                <span className="hud-note">{err || s.note}</span>
                {sent?.paneId && <button type="button" className="btn small" onClick={open}>{t('Open')}</button>}
                <button type="button" className="dp-x" onClick={hide} aria-label={t('Close')} title={t('Close')}><Icon name="x" size={12} /></button>
              </div>
            )}
          </div>
        )}
      </Morph>
      {picking && shows === 'typing' && (
        <div className="hud-menu ask-menu" role="menu" ref={menu}>
          <button type="button" role="menuitem" className={!to ? 'on' : ''} onClick={() => { setTo(null); setPicking(false); area.current?.focus() }}><Icon name="wand" size={12} /> <span>{t('By what I write')}</span></button>
          {targets.agents.map((a) => (
            <button key={a.id} type="button" role="menuitem" data-pane={a.id} className={a.id === to ? 'on' : ''} onClick={() => { setTo(a.id); setPicking(false); area.current?.focus() }}>
              <Icon name={a.chief ? 'helm' : 'chat'} size={12} /> <span>{a.name}</span>
            </button>
          ))}
          {!targets.chief && <p className="muted small">{t('Chief of Staff starts when you ask it something.')}</p>}
        </div>
      )}
    </div>
  )
}

// What's in front, on one line: the app, what's selected (the text, or the files), and its window
// and page, which go only with something selected or when you keep them (Send the page too); × takes
// it all off for this ask. The desktop's own selection on Linux, which may be another app's, shown
// apart and sent only when you say (Send it too). Or why nothing came along: never read (Messages, a
// password manager), Mail's switch off, Accessibility or Finder not allowed yet (with Allow).
function Context({ ctx, on, onOff, allow, keep, onKeep, take, onTake }) {
  if (ctx.never) return <p className="ask-ctx off small"><Icon name="lock" size={12} /> <span>{t('Nothing from {app} goes along.', { app: ctx.app || t('this app') })}</span></p>
  if (ctx.mail) return <p className="ask-ctx off small"><Icon name="mail" size={12} /> <span>{t('What\'s open in Mail goes along once you turn it on in Settings › Meetings & Voice › Ask From Any App.')}</span></p>
  const picked = !!ctx.text || !!ctx.files?.length
  const page = ctx.title && ctx.title !== ctx.app ? clipText(ctx.title, 60) : ctx.url ? clipText(ctx.url.replace(/^https?:\/\//, ''), 50) : ctx.document ? clipText(ctx.document.split(/[\\/]/).pop(), 50) : null
  const chosen = [ctx.text ? `“${clipText(ctx.text, 70)}”` : null,
    ctx.files?.length ? (ctx.files.length === 1 ? clipText(ctx.files[0].split(/[\\/]/).pop(), 50) : t('{n} files', { n: ctx.files.length })) : null].filter(Boolean)
  const pageGoes = !!page && (picked || keep)
  return (
    <>
      {on && (ctx.app || chosen.length || page) ? (
        <p className="ask-ctx small" title={[ctx.app, ctx.title, ctx.url, ctx.document, ...(ctx.files || [])].filter(Boolean).join('\n')}>
          <span className="ask-dot" aria-hidden="true" />
          <span className="ask-ctx-t">{[ctx.app, ...(pageGoes ? [page] : []), ...chosen].filter(Boolean).join(' · ')}</span>
          {ctx.more && <span className="muted">{t('…')}</span>}
          {page && !picked && <button type="button" className={`link-btn ask-keep${keep ? ' on' : ''}`} aria-pressed={keep} onClick={onKeep} title={keep ? t('Its window\'s title and page go along') : t('Nothing\'s selected, so its window\'s title and page stay here unless you send them')}>{keep ? t('Page goes along') : t('Send the page too')}</button>}
          <button type="button" className="dp-x" onClick={onOff} aria-label={t('Don\'t send what\'s selected')} title={t('Don\'t send what\'s selected')}><Icon name="x" size={11} /></button>
        </p>
      ) : !on ? <p className="ask-ctx off small"><span>{t('Nothing from {app} goes along.', { app: ctx.app || t('the app') })}</span></p> : null}
      {on && ctx.unsure && !ctx.text && (
        <p className="ask-ctx ask-unsure small"><span className="ask-ctx-t">{t('Your desktop\'s selection, maybe from another app: “{text}”', { text: clipText(ctx.unsure, 60) })}</span>
          <button type="button" className={`link-btn ask-keep${take ? ' on' : ''}`} aria-pressed={take} onClick={onTake}>{take ? t('It goes along') : t('Send it too')}</button></p>
      )}
      {on && ctx.needs === 'accessibility' && <p className="ask-why small"><Icon name="info" size={12} /> {t('What you\'ve selected can go along once Bridge AI Screen has Accessibility.')} <button type="button" className="link-btn" onClick={() => allow('accessibility')}>{t('Allow it')}</button></p>}
      {on && ctx.needs === 'automation' && <p className="ask-why small"><Icon name="info" size={12} /> {t('Finder\'s selected files go along once Bridge AI may ask Finder.')} <button type="button" className="link-btn" onClick={() => allow('automation')}>{t('Allow it')}</button></p>}
    </>
  )
}
