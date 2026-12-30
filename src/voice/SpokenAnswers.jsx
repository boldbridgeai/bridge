import { useEffect, useRef, useState } from 'react'
import Icon from '../components/Icon.jsx'
import { api } from '../api.js'
import { how, onVoices, prefs, setPrefs, speaker, unlock, choice, keyOf, tier, basic, naturalKey, download, sampleOf } from './speak.js'
import { restSound } from './player.js'
import SampleButton from './SampleButton.jsx'
import { t, tx } from '../i18n/index.js'
import { More } from '../components/settings/Advanced.jsx'
import './voice.css'

// Settings › Meetings & Voice › Spoken Answers: the voice that reads the Chief of Staff's answers aloud
// (Talk) on this device, picked by ear: a short list, each with a button that plays a sentence in it,
// and the pace. First the natural ones: this device's own Premium and Enhanced voices, and the ones the
// computer makes, where it can run them (one download, said with its size before it starts, and heard before it: the
// best few, the rest under More voices). In English the best of those are Phonon's; someone with the ones from before
// it is offered them here and keeps what they have. Under More
// Voices, the rest of those and this device's basic ones. Kept on this device, since each has its own.
// With nothing picked it reads with a natural one, never a basic one unless there's nothing better to
// be had here (speak.js choice).
const PACES = [[0.9, tx('Slower')], [1, tx('Normal')], [1.15, tx('Faster')], [1.3, tx('Fastest')]]
const SAMPLE = () => t('Good morning. Two things are waiting on you, and everything else is moving.')
// How each of the computer's voices sounds (server/speech.js says which).
const ABOUT = { calm: tx('Calm'), bright: tx('Bright'), clear: tx('Clear'), crisp: tx('Crisp'), gentle: tx('Gentle'), lively: tx('Lively'), deep: tx('Deep'), polished: tx('Polished'), soft: tx('Soft'), warm: tx('Warm'), american: tx('American'), british: tx('British') }
const SHORT = 6 // of the computer's voices, before More Voices
// An engine's voices in two: the best of them (server/speech.js says which, or the first few), and the rest.
const short = (x) => (x.voices.some((v) => v.best) ? x.voices.filter((v) => v.best) : x.voices.slice(0, SHORT))
const others = (x) => x.voices.filter((v) => !short(x).includes(v))

export default function SpokenAnswers() {
  const [h, setH] = useState(null)
  const [p, setP] = useState(prefs)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [playing, setPlaying] = useState(null) // the voice being heard, by its key here
  const player = useRef(null)
  useEffect(() => {
    let on = true
    const check = () => how({ fresh: true }).then((x) => { if (on) setH(x) })
    check()
    const off = onVoices(check)
    return () => { on = false; off(); player.current?.stop() }
  }, [])
  // While one downloads, asked again every second and a half for how far it's got.
  const engines = h?.naturals || []
  const going = engines.some((x) => x.downloading && !x.downloading.error)
  useEffect(() => {
    if (!going) return undefined
    const id = setInterval(() => how({ fresh: true }).then(setH), 1500)
    return () => clearInterval(id)
  }, [going])
  if (!h) return null
  const pick = (patch) => { setPrefs(patch); setP(prefs()) }
  const act = async (fn) => { setBusy(true); setErr(null); try { await fn() } catch (e) { setErr(e.message) } finally { setBusy(false); setH(await how({ fresh: true })) } }
  // Downloaded: the one that reads, unless you'd picked another of this device's yourself.
  const get = (x) => act(async () => { await download(x.id) })
  // (A voice picked from another download stays picked.)
  const remove = (x) => act(async () => { await api('/voice/natural', { method: 'DELETE', body: { id: x.id } }); const was = prefs(); if (was.voice === 'natural' && (was.natural == null || x.voices.some((v) => String(v.key) === String(was.natural)))) pick({ voice: null, natural: null }) })
  const c = choice(h, p)

  const mine = h.system.map((v) => ({ id: `s:${keyOf(v)}`, name: v.name.replace(/ \((Premium|Enhanced)\)$/, ''), about: [tier(v) && t(tier(v)), t('This device'), v.lang].filter(Boolean).join(' · '), plain: basic(v), on: c?.kind === 'system' && keyOf(c.voice) === keyOf(v), voice: { kind: 'system', voice: v }, use: { voice: keyOf(v) } }))
  const made = (v) => ({ id: `n:${v.key}`, name: v.name, about: ABOUT[v.about] ? t(ABOUT[v.about]) : '', on: c?.kind === 'natural' && naturalKey(h, p) === String(v.key), voice: { kind: 'natural', voice: String(v.key) }, use: { voice: 'natural', natural: v.key } })
  const espeak = !mine.length && h.espeak ? [{ id: 'espeak', name: 'eSpeak NG', about: t('Your computer'), plain: true, on: c?.kind === 'espeak', voice: { kind: 'espeak' }, use: { voice: 'espeak' } }] : []
  const plain = [...mine.filter((v) => v.plain), ...espeak]
  const good = mine.filter((v) => !v.plain)
  // The computer's own first where they sound like a person, then this device's. The one that reads is always in the short
  // list, wherever it's from.
  const here = engines.filter((x) => x.have)
  const [first, ...later] = here
  const top = first?.human ? [...short(first).map(made), ...good] : [...good, ...(first ? short(first).map(made) : [])]
  const rest = [...(first ? others(first).map(made) : []), ...later.flatMap((x) => x.voices.map(made)), ...plain]
  const list = top.length ? [...top, ...rest.filter((v) => v.on)] : rest
  const more = top.length ? rest.filter((v) => !v.on) : []
  // Asked for: the best for this language, and any that's on its way. One that comes after it is under More voices.
  const asks = engines.filter((x, i) => !x.have && (i === 0 || x.downloading))
  const older = engines.filter((x, i) => i > 0 && !x.have && !x.downloading)

  // A sentence in that voice, or why it couldn't be (it was silent); pressed again, stopped.
  const play = (v) => {
    player.current?.stop()
    if (playing === v.id) { setPlaying(null); return }
    setErr(null)
    unlock()
    const mineNow = speaker({ voice: v.voice, onState: (on) => { if (!on && player.current === mineNow) { setPlaying(null); restSound() } }, onError: (why) => setErr(why ? t('{name} couldn\'t be played: {why}', { name: v.name, why }) : t('{name} couldn\'t be played.', { name: v.name })) })
    player.current = mineNow
    setPlaying(v.id)
    mineNow.add(SAMPLE())
  }
  const row = (v) => (
    <li key={v.id} className={`voice-row${v.on ? ' on' : ''}`}>
      <button type="button" className="voice-play" onClick={() => play(v)} aria-label={playing === v.id ? t('Stop {name}', { name: v.name }) : t('Play {name}', { name: v.name })} title={playing === v.id ? t('Stop') : t('Play')}><Icon name={playing === v.id ? 'stop' : 'play'} size={12} /></button>
      <label className="voice-pick"><input type="radio" name="spoken-voice" checked={v.on} onChange={() => pick(v.use)} />
        <span className="voice-name">{v.name}</span><span className="muted small voice-about">{v.about}</span></label>
    </li>
  )
  return (
    <section className="st-sec st-voice-out">
      <h4>{t('Voice')}</h4>
      <p className="muted small">{t('Reads the Chief of Staff\'s answers to you, on this device. Play each to hear it.')} <More>{t('Nothing you hear leaves your computer: the voices are this device\'s own, or made on your computer.')}</More></p>
      {err && <p className="st-note bad"><Icon name="alert" size={13} /> {err}</p>}
      {asks.map((x) => {
        const dl = x.downloading
        const size = t('{n} MB', { n: x.mb })
        const chips = (list) => <span className="voice-try" role="group" aria-label={t('Hear the voices')}>{list.filter((v) => sampleOf(v.name)).map((v) => <SampleButton key={v.key} name={v.name} className="voice-chip" onError={setErr}>{v.name}</SampleButton>)}</span>
        return dl && !dl.error
          ? <p key={x.id} className="small st-natural-dl"><span className="vs-bar" role="progressbar" aria-valuenow={dl.percent} aria-valuemin={0} aria-valuemax={100} aria-label={t('Downloading {model}', { model: t('Natural voices') })}><span style={{ width: `${dl.percent}%` }} /></span> <span className="muted">{t('Downloading the natural voices: {n}%', { n: dl.percent })}</span></p>
          : (
            <div key={x.id} className="st-note st-natural-ask" role="group" aria-label={t('Natural voices')}>
              {dl?.error && <span className="bad"><Icon name="alert" size={13} /> {t('The natural voices didn\'t download: {why}', { why: dl.error })}</span>}
              <span><b>{here.length ? t('Voices that sound more like a person') : t('Natural voices')}</b> {t('{n} to choose from, made on your computer. One download of {size}, from Hugging Face.', { n: x.voices.length, size })}</span>
              {chips(short(x))}
              {others(x).some((v) => sampleOf(v.name)) && <details className="st-fold voice-more"><summary><Icon name="chevron" size={12} />{t('More voices')}</summary>{chips(others(x))}</details>}
              <span className="st-natural-acts">
                <button type="button" className={`btn small${!c || (c.kind === 'system' && basic(c.voice)) ? ' primary' : ''}`} disabled={busy} onClick={() => get(x)}><Icon name="download" size={12} /> {dl?.error ? t('Try again') : t('Download')}</button>
                <span className="muted small">{t('{model} by {by}, {license}', { model: x.label, by: x.by, license: x.license })}</span>
              </span>
            </div>
          )
      })}
      {list.length > 0 && <ul className="voice-list" aria-label={t('Voice')}>{list.map(row)}</ul>}
      {(more.length > 0 || (older.length > 0 && here.length > 0)) && (
        <details className="st-fold voice-more"><summary><Icon name="chevron" size={12} />{t('More voices')}</summary>
          {more.length > 0 && <ul className="voice-list">{more.map(row)}</ul>}
          {older.map((x) => <p key={x.id} className="muted small">{t('{n} others, by {by}: a download of {size}.', { n: x.voices.length, by: x.by, size: t('{n} MB', { n: x.mb }) })} <button type="button" className="link-btn" disabled={busy} onClick={() => get(x)}>{t('Download')}</button></p>)}
          {plain.length > 0 && <p className="muted small">{t('This device\'s own voices are basic ones here. Premium and Enhanced ones show above once they\'re downloaded in its settings.')}</p>}
        </details>
      )}
      {(c || list.length > 0) && c?.kind !== 'espeak' && (
        <div className="st-row voice-pace"><span>{t('Pace')}</span>
          <select className="st-input" value={String(Number(p.rate) || 1)} onChange={(e) => pick({ rate: Number(e.target.value) })} aria-label={t('Pace')}>
            {PACES.map(([r, l]) => <option key={r} value={String(r)}>{t(l)}</option>)}
          </select>
        </div>
      )}
      {!c && !going && <p className="st-note"><Icon name="info" size={13} /> {engines.length ? t('Until you download the natural voices or pick one here, answers are shown, not read aloud.') : t('This device has no voice to read answers with, so they stay in the chat. On Linux, installing eSpeak NG (espeak-ng) adds one.')}</p>}
      {engines.filter((x) => x.have).map((x) => (
        <p key={x.id} className="muted small voice-engine">{t('{model} by {by}, {license}: made on your computer ({size}).', { model: x.label, by: x.by, license: x.license, size: t('{n} MB', { n: x.mb }) })} <button type="button" className="link-btn" disabled={busy} onClick={() => remove(x)}>{t('Remove the download')}</button></p>
      ))}
    </section>
  )
}
