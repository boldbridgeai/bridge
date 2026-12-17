import { useCallback, useEffect, useRef, useState } from 'react'
import { api, refetch, usePoll } from '../../api.js'
import { ANY } from '../dictations/shared.jsx'
import Icon from '../Icon.jsx'
import { useSettings, SaveNote } from './General.jsx'
import { UpdateApp, OpenSettings, useRecheck } from '../PermissionFix.jsx'
import { askPermissions } from '../../permissions.js'
import { keyLabel, keyFromEvent } from '../../../shared/dictation/keys.js'
import { pause, keysPlatform, dictationKey } from '../../dictation/controller.js'
import { TidyNeeds } from '../../dictation/Tidy.jsx'
import { WordsAndSnippets, AppStyles } from './DictationWords.jsx'
import { Advanced, More, Needs } from './Advanced.jsx'
import { where } from './search.js'
import RetiredNote, { retiredOption } from '../RetiredNote.jsx'
import { t, tx, locale } from '../../i18n/index.js'
import '../../dictation/dictation.css'

// Settings › Meetings & Voice › Dictation (dictation/controller.js): on or off, the key, whether it works from
// other apps too (the desktop app, where this computer lets it: desktop/dictation.js says how), where
// the text goes from there; under Advanced (the end of the tab), Edit by voice, Tidy what I say, the
// light cleanup, files by name, live words and the history. Saved as `dictation` in config.json;
// the desktop app is told at once.
//
// "Where I'm typing" pastes it into the app you were in, and is offered only where this computer can
// (shared/dictation/platform.js pasteInto). On a Mac it needs Accessibility, asked for the moment you
// pick it (the Permissions panel at dictation's rows, PermissionsPanel.jsx: macOS's own question at
// once, then System Settings with the tile beside it; it notices when it's on and offers Reset and ask
// again when it doesn't take), and until it's on, the dictation window shows what you said to copy, as before. A desktop app too old to say
// any of this (before 3.7) is told to update, rather than leaving the options out unsaid.
//
// Live words: the words shown as you talk, where the speech model and this computer allow it
// (server/livewords.js), on unless you turn them off.
//
// Edit by voice (a Mac, where pasting works: shared/dictation/platform.js editByVoice): off until you
// turn it on, then the model that rewrites the selection is picked here, said to keep the text on this
// computer or to send it out; Accessibility, if it isn't on yet, asked then.
//
// Tidy what I say (dictation.tidy, where the key works from other apps; greyed, with Turn On, while
// dictation from other apps is off): on to start with where the local model fits this computer, off
// where it doesn't (server/index.js FEATURES), then what you say from another app is tidied by a
// model before it's pasted, and pasted as you said it when the model is slow; the model picked here
// (the local model built in by default), said to keep the words here or send them out. With no model
// to tidy with, what's needed, on or off: the local model in one click where it runs, else a model of
// your own (Tidy.jsx).
//
// History: each dictation kept on this computer (Meetings › Dictations), on until you turn it
// off, for always or less; the recordings only if you ask; Delete all, after asking.
//
// Words and Snippets (the words Bridge AI gets wrong, and snippets) and A Style for Each App (on a
// Mac): after the key's own settings, not under Advanced, on a phone too (DictationWords.jsx).
const TO = [['last', tx('The agent I looked at last')], ['chief', tx('The chief of staff')], ['ask', tx('Ask each time')]]
// How long dictations are kept (server/dictations.js): always unless you pick less.
const KEEP = [['30d', tx('30 days')], ['1y', tx('1 year')], ['always', tx('Always')]]
const PASTE = ['paste', tx('Where I\'m typing (paste it)')]
// What macOS does when 🌐 is pressed, unless it's set to Do Nothing (desktop/dictation.js readFnUsage).
const FN_DOES = { input: tx('changes the input source'), emoji: tx('shows emoji'), dictation: tx('starts its own dictation') }

export default function Dictation() {
  const { s, save, note } = useSettings()
  const app = window.bridgeApp
  const [status, setStatus] = useState(null) // the desktop app's: { mode, key, label, background, taken, fallback, error, asks, why, paste }
  const [picking, setPicking] = useState(false)
  // Accessibility turned on: the desktop app's status again, so pasting is on.
  const refresh = useCallback(async () => {
    const st = await app?.dictateStatus?.().catch(() => null)
    if (st) setStatus(st)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { app?.dictateStatus?.().then(setStatus, () => {}) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  // What a choice here needs from macOS: the Permissions panel at dictation's rows (askPermissions),
  // the one just picked asked at once (macOS's own question), and the rest of dictation's with it.
  const latest = useRef(null) // (the settings as they are by then: a key just picked is in)
  latest.current = s?.effective?.dictation || {}
  const reconfigure = async () => { const st = await app?.dictateConfigure?.(latest.current).catch(() => null); if (st) setStatus(st) }
  const setUp = (pane, now = false) => askPermissions('dictation', { needs: ['microphone', pane], ask: now ? pane : null, then: pane === 'input-monitoring' ? reconfigure : refresh })
  // Live words: whether they can work on this computer (server/livewords.js), asked again after a
  // change here (a new speech model, say).
  const [live, setLive] = useState(null) // { can, why, off }
  useEffect(() => { api('/dictation/live').then(setLive, () => setLive(null)) }, [s?.effective?.dictation?.liveWords, s?.effective?.speech?.model]) // eslint-disable-line react-hooks/exhaustive-deps
  const plat = keysPlatform()
  const d = s?.effective?.dictation || {}
  const key = dictationKey(d)
  const label = keyLabel(key, plat)
  const touch = matchMedia('(pointer: coarse)').matches
  const set = async (patch) => {
    const next = { ...d, ...patch }
    await save({ dictation: patch })
    if (app?.dictateConfigure) setStatus(await app.dictateConfigure(next).catch(() => status))
  }
  // A new key: the next combination pressed (Esc keeps the one there is).
  useEffect(() => {
    if (!picking) return
    pause(true)
    const down = (e) => {
      e.preventDefault(); e.stopPropagation()
      if (e.key === 'Escape') { setPicking(false); return }
      const k = keyFromEvent(e, plat)
      if (k) { setPicking(false); set({ key: k }) }
    }
    window.addEventListener('keydown', down, true)
    return () => { window.removeEventListener('keydown', down, true); pause(false) }
  }, [picking]) // eslint-disable-line react-hooks/exhaustive-deps
  const on = d.on !== false
  const mode = status?.mode || null
  const background = d.background === true
  const paste = status?.paste?.can ? status.paste : null
  const pasting = on && !!mode && background && d.to === 'paste'
  // Picked, on a Mac without Accessibility yet: the card asks, and notices by itself when it's on.
  const needsAccess = pasting && paste?.asks === 'accessibility' && !paste.allowed
  const [cleared, setCleared] = useState(null)
  // (Waiting for Accessibility or Input Monitoring: looked at again now and then, so the note goes by itself.)
  useRecheck(refresh, 4000, needsAccess || status?.needs === 'input-monitoring' || (d.edit === true && !!status?.edit?.can && !status?.paste?.allowed))
  if (!s) return <div className="skeleton-rows"><div /><div /></div>

  const pickTo = async (v) => {
    await set({ to: v })
    if (v === 'paste' && paste?.asks === 'accessibility' && !paste.allowed) setUp('accessibility', true)
  }
  return (
    <div className="st-sections">
    <section className="st-sec st-dictation" data-setting="dictation">
      <SaveNote note={note} />
      <label className="st-check"><input type="checkbox" checked={on} onChange={(e) => set({ on: e.target.checked })} />
        <span><b>{t('Talk to your agents')}</b> <span className="muted small">{touch ? t('Hold the mic button in a message box and talk; tap it to keep listening.') : <>{t('Hold {key} and talk; let go and the words are where you were typing.', { key: label })} <More>{t('Hold {key} and talk; let go and the words are where you were typing (a message box, a terminal, a search). Tap it instead to keep listening. Esc cancels.', { key: label })}</More></>}</span></span></label>
      <Needs on={on}>
        <div className="st-dict-opts">
          {!touch && (
            <div className="st-row"><span>{t('Key')}</span>
              <kbd className="dict-key">{picking ? t('Press the keys…') : label}</kbd>
              <button type="button" className="btn small" onClick={() => setPicking((v) => !v)}>{picking ? t('Cancel') : t('Change')}</button>
              {d.key && !picking && <button type="button" className="link-btn" onClick={() => set({ key: null })}>{t('Back to {key}', { key: keyLabel(dictationKey({}), plat) })}</button>}
            </div>
          )}
          {status?.taken && <p className="st-note warn"><Icon name="alert" size={13} /> {status.taken === 'macOS' ? t('{key} is one of macOS\'s own shortcuts. Pick another key, or turn that one off in System Settings › Keyboard › Keyboard Shortcuts.', { key: label }) : t('{key} is taken by another app. Pick another key.', { key: label })}</p>}
          {status?.fallback && !status.needs && <p className="st-note"><Icon name="info" size={13} /> {t('This Mac didn\'t take {key} from other apps, so {other} works there instead.', { key: label, other: keyLabel(status.fallback, plat) })}</p>}
          {mode && (
            <label className="st-check"><input type="checkbox" checked={background} onChange={(e) => set({ background: e.target.checked })} />
              <span><b>{t('Works while Bridge AI is in the background')}</b> <span className="muted small">{mode === 'hold'
                ? t('Hold {key} in any app: a small window shows what you said, to send to an agent or copy.', { key: label })
                : t('Tap {key} in any app to start listening, and again when you\'re done: a small window shows what you said, to send to an agent or copy.', { key: label })}
              {status?.asks ? ` ${t('Your desktop asks once to allow the key.')}` : ''}</span></span></label>
          )}
          {/* One key on its own, from other apps (shared/dictation/platform.js loneKeys): Fn or the
              right ⌥ on a Mac (Input Monitoring, asked when picked), Right Alt on Windows and X11. */}
          {mode && background && !touch && status?.lone?.keys?.length > 0 && (
            <div className="st-row dict-lone"><span>{t('Or hold one key')}</span>
              {status.lone.keys.map((k) => (
                <button key={k} type="button" className={`btn small${d.key === k ? ' primary' : ''}`} aria-pressed={d.key === k} onClick={async () => { await set({ key: k }); if (status.lone.asks) setUp('input-monitoring', true) }}>{keyLabel(k, plat)}</button>
              ))}
            </div>
          )}
          {status?.needs === 'input-monitoring' && (
            <div className="perm-needs dict-listen-access" data-pane="input-monitoring">
              <p className="small">{t('Holding {key} in other apps needs Input Monitoring for Bridge AI Screen, so Bridge AI can hear it. Until it\'s on, {other} works there.', { key: keyLabel(d.key, plat), other: keyLabel(status.fallback || dictationKey({}), plat) })}</p>
              <button type="button" className="btn small" onClick={() => setUp('input-monitoring')}>{t('Set Up')}</button>
            </div>
          )}
          {d.key === 'Fn' && FN_DOES[status?.fnUsage] && (
            <p className="st-note"><Icon name="info" size={13} /> {t('macOS also {does} when 🌐 is pressed. In System Settings › Keyboard, set "Press 🌐 key to" to Do Nothing.', { does: t(FN_DOES[status.fnUsage]) })} <OpenSettings pane="keyboard" className="link-btn">{t('Open Keyboard settings')}</OpenSettings></p>
          )}
          {d.key === 'RightAlt' && plat !== 'darwin' && status?.lone && <p className="muted small">{t('Right Alt is AltGr on many keyboards: a character typed with it cancels dictation.')}</p>}
          {status?.loneFallback && <p className="st-note"><Icon name="info" size={13} /> {t('{key} can\'t be heard from other apps on this computer, so {other} works there instead.', { key: keyLabel(status.loneFallback, plat), other: keyLabel(dictationKey({}), plat) })}</p>}
          {/* A setting from another computer that can't work on this one: said once here. */}
          {status && !mode && d.background === true && <p className="st-note"><Icon name="info" size={13} /> {t('From other apps, the key can\'t be heard on this computer, so it works inside Bridge AI only.')}</p>}
          {mode && background && (
            <div className="st-row st-radios" role="radiogroup" aria-label={t('Send what I say to')}><span>{t('Send what I say to')}</span>
              <span className="st-choices">{(paste ? [...TO, PASTE] : TO).map(([v, l]) => (
                <label key={v}><input type="radio" name="dict-to" checked={(d.to === 'paste' && !paste ? 'last' : d.to || 'last') === v} onChange={() => pickTo(v)} /> {t(l)}</label>
              ))}</span>
            </div>
          )}
          {needsAccess && (
            <div className="dict-paste-access">
              <div className="perm-needs" data-pane="accessibility">
                <p className="small">{t('Pasting needs Accessibility for Bridge AI Screen, so Bridge AI can press ⌘V in the app you\'re typing in. Until it\'s on, the small window shows what you said, to copy.')}</p>
                <button type="button" className="btn small" onClick={() => setUp('accessibility')}>{t('Set Up')}</button>
              </div>
            </div>
          )}
          {/* wtype (Wayland) types it in, with no clipboard to put back. */}
          {pasting && paste && !needsAccess && paste.via !== 'wtype' && <p className="muted small">{paste.limit === 'admin'
            ? t('What you had copied is put back after. It can\'t paste into an app running as administrator.')
            : t('What you had copied is put back after.')}</p>}
          {/* Picked on another computer, and pasting can't work on this one: said once here. */}
          {pasting && status && !paste && <p className="st-note"><Icon name="info" size={13} /> {t('Pasting where you\'re typing can\'t work on this computer, so what you say goes to the agent you looked at last.')}</p>}
          {!app?.desktop && !touch && <p className="muted small">{t('In the desktop app, the key works from other apps too.')}</p>}
          {app?.desktop && !app.dictateStatus && !touch && <UpdateApp why={t('The key from other apps needs a newer Bridge AI desktop app.')} />}
        </div>
      </Needs>
    </section>
    <Needs what={t('Dictation')} on={on} onTurnOn={() => set({ on: true })}>
      <WordsAndSnippets d={d} set={set} />
      <AppStyles d={d} set={set} fromApps={background || !on} turnOn={() => set({ background: true })} />
    </Needs>
    {/* What most people leave as it is: under Advanced, at the end of the tab, greyed while
        dictation is off (with Turn On), not gone. */}
    <Advanced order={20}>
      <section className="st-sec st-dictation-more" data-setting="dictation-more">
        <h4>{t('Cleanup and Mentions')}</h4>
        <Needs what={t('Dictation')} on={on} onTurnOn={() => set({ on: true })}>
        <div className="st-dict-opts">
        {/* Edit by voice and Tidy what I say both work from other apps: greyed together under one
            line saying so while that's off. */}
        {mode && (
          <Needs what={t('dictation from other apps')} on={background || !on} onTurnOn={() => set({ background: true })}>
          <div className="st-dict-opts">
            {status?.edit?.can && <>
            <label className="st-check dict-edit" data-setting="edit-by-voice"><input type="checkbox" checked={d.edit === true} onChange={async (e) => { const on = e.target.checked; await set({ edit: on }); if (on && !status.paste?.allowed) setUp('accessibility', true) }} />
              <span><b>{t('Edit by voice')}</b> <span className="muted small">{t('Select text in another app, hold {key} and say what to change.', { key: label })} <More>{t('With text selected in another app, hold {key} and say what to change ("make this shorter", "in Spanish"): the model you pick rewrites it, and it\'s put back in its place.', { key: label })}</More></span></span></label>
            {d.edit === true && <EditModel value={d.editModel || null} onPick={(m) => set({ editModel: m })} />}
            {d.edit === true && !needsAccess && status.edit.asks === 'accessibility' && !status.paste?.allowed && (
              <div className="perm-needs" data-pane="accessibility"><p className="small">{t('Reading what you selected, and putting the new text in its place, need Accessibility for Bridge AI Screen.')}</p><button type="button" className="btn small" onClick={() => setUp('accessibility')}>{t('Set Up')}</button></div>
            )}
            </>}
            <Tidy d={d} set={set} />
          </div>
          </Needs>
        )}
        <label className="st-check" data-setting="light-cleanup"><input type="checkbox" checked={d.cleanup !== false} onChange={(e) => set({ cleanup: e.target.checked })} />
          <span><b>{t('Light cleanup')}</b> <span className="muted small">{t('Drops "um" and words said twice, and spells your names right. No AI model, nothing sent anywhere.')} <More>{t('Drops "um" and "uh" and words said twice, starts with a capital and ends with a full stop, and spells the names of your agents, projects and branches, and the names in Memory, the way they\'re written. No AI model, nothing sent anywhere.')}</More></span></span></label>
        <label className="st-check" data-setting="mention-files"><input type="checkbox" checked={d.atFiles !== false} onChange={(e) => set({ atFiles: e.target.checked })} />
          <span><b>{t('Mention files by saying them')}</b> <span className="muted small">{t('"at payments dot ts" becomes @payments.ts in the message box.')}</span></span></label>
        {/* Shown where a speech model sherpa-onnx runs is picked (Parakeet): hidden with Whisper or
            the Mac's own speech, which hear a recording whole. Too slow here: said once. */}
        {live && ['off', 'model', null].includes(live.why) && (
          <label className="st-check" data-setting="live-words"><input type="checkbox" checked={d.liveWords !== false} onChange={(e) => set({ liveWords: e.target.checked })} />
            <span><b>{t('Show the words as you talk')}</b> <span className="muted small">{t('Also under a meeting\'s transcript. Heard on this computer.')} <More>{t('While it listens, and under a meeting\'s transcript while someone is talking. Heard on this computer as you go; the finished text is the same as before.')}</More></span></span></label>
        )}
        {live?.why === 'slow' && d.liveWords !== false && <p className="st-note"><Icon name="info" size={13} /> {t('This computer turns speech into text too slowly to show the words as you talk, so they come when you let go.')}</p>}
        </div>
        </Needs>
      </section>
    </Advanced>
    <Advanced order={30}><History d={d} set={set} cleared={cleared} onClear={async () => {
      if (!window.confirm(`${t('Delete every dictation kept on this computer?')}\n\n${t('Their words, their recordings and the apps\' icons go. This can\'t be undone.')}`)) return
      try { await api('/dictations', { method: 'DELETE' }); setCleared(t('Deleted.')); refetch(ANY) } catch (e) { setCleared(e.message) }
    }} /></Advanced>
    </div>
  )
}

// Keep a history: on or off, for how long, the recordings too, and Delete all.
function History({ d, set, cleared, onClear }) {
  const on = d.history !== false
  const keep = KEEP.some(([v]) => v === d.keepFor) ? d.keepFor : 'always'
  return (
    <section className="st-sec st-dict-history" data-setting="dictation-history">
      <h4>{t('Dictation History')}</h4>
      <label className="st-check"><input type="checkbox" checked={on} onChange={(e) => set({ history: e.target.checked })} />
        <span><b>{t('Keep a history of what you dictate')}</b> <span className="muted small">{t('In Meetings › Dictations, on this computer only.')} <More>{t('In Meetings › Dictations: what you said, when, and where it went (the app or the agent), to find, copy or send again. Only on this computer.')}</More></span></span></label>
      {on && (
        <>
          <div className="st-row st-radios" role="radiogroup" aria-label={t('Keep them for')}><span>{t('Keep them for')}</span>
            <span className="st-choices st-choices-row">{KEEP.map(([v, l]) => (
              <label key={v}><input type="radio" name="dict-keep" checked={keep === v} onChange={() => set({ keepFor: v })} /> {t(l)}</label>
            ))}</span>
          </div>
          <label className="st-check"><input type="checkbox" checked={d.keepAudio === true} onChange={(e) => set({ keepAudio: e.target.checked })} />
            <span><b>{t('Keep the recordings too')}</b> <span className="muted small">{t('To play back what you said. About 2 MB for each minute you talk.')}</span></span></label>
          <DictationNotes on={d.saveNotes === true} set={set} />
        </>
      )}
      <div className="st-row">
        <button type="button" className="btn small danger-soft" onClick={onClear}><Icon name="trash" size={12} /> {t('Delete all dictations…')}</button>
        {cleared && <span className="muted small" role="status">{cleared}</span>}
      </div>
    </section>
  )
}

// Save dictations as Markdown (server/dictnotes.js): a note a day beside your meetings' notes, off
// until you turn it on; where, when the last was written or why it couldn't be, and the notes left
// as you changed them, with Write them again (yours kept beside each).
function DictationNotes({ on, set }) {
  const st = usePoll('/dictations/notes', 30_000, { enabled: on })
  const [again, setAgain] = useState(null)
  const d = st.data
  const write = async () => { setAgain('…'); try { const r = await api('/dictations/notes/save', { method: 'POST' }); setAgain(r.error || t('Written again.')); st.refresh() } catch (e) { setAgain(e.message) } }
  return (
    <div data-setting="dictation-notes">
      <label className="st-check"><input type="checkbox" checked={on} onChange={(e) => set({ saveNotes: e.target.checked })} />
        <span><b>{t('Save them as Markdown too')}</b> <span className="muted small">{d?.folder ? t('A note a day in {folder}, for Obsidian or any notes app.', { folder: d.folder.replace(/^\/Users\/[^/]+|^\/home\/[^/]+/, '~') }) : t('A note a day in the Dictations folder beside your meetings\' notes, for Obsidian or any notes app.')} <More>{t("Each with the time and the app or agent it went to, written a few seconds after you dictate. What you write outside Bridge AI's part of a note stays. A day whose dictations are all deleted keeps its note, marked deleted.")}</More></span></span></label>
      {on && d?.error && <p className="st-note warn"><Icon name="alert" size={13} /> {t("The last note couldn't be written: {error}", { error: d.error.why })}</p>}
      {on && d?.last && !d.error && <p className="muted small">{t('Last written {when}.', { when: new Date(d.last.at).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) })}</p>}
      {on && d?.held?.length > 0 && (
        <p className="st-note"><Icon name="info" size={13} /> {d.held.length === 1 ? t("One day's note wasn't updated, because you changed it.") : t("{n} days' notes weren't updated, because you changed them.", { n: d.held.length })}
          <button type="button" className="btn small" disabled={again === '…'} onClick={write}>{t('Write them again')}</button></p>
      )}
      {again && again !== '…' && <p className="muted small" role="status">{again}</p>}
    </div>
  )
}

// The model edit by voice rewrites with (dictation.editModel), from the ones you can use: one on this
// computer (the local model built in, Ollama, LM Studio) keeps what you select here; any other is said
// to send it out. None picked: the local model built in, once it's downloaded (server/index.js). One
// its provider has retired stays picked, and its successor rewrites, said here (RetiredNote).
function EditModel({ value, onPick }) {
  const [models, setModels] = useState(null)
  const [retired, setRetired] = useState({})
  useEffect(() => { api(`/chat/models${value ? `?pick=${encodeURIComponent(value)}` : ''}`).then((r) => { setModels(r.models || []); setRetired(r.retired || {}) }, () => setModels([])) }, [value])
  if (!models) return null
  if (!models.length) return <p className="muted small">{t('No model to rewrite with yet: download the local model, or add one, in {place}. The local model, Ollama and LM Studio keep the text on this computer.', { place: where('providers') })}</p>
  const builtin = models.find((m) => m.builtin)
  const gone = value ? retired[value] || null : null
  const cur = models.find((m) => m.id === value) || models.find((m) => m.id === gone?.instead) || (!value ? builtin : null)
  return (
    <>
      <div className="st-row dict-edit-model"><span>{t('Rewritten by')}</span>
        <select value={value || ''} onChange={(e) => onPick(e.target.value || null)} aria-label={t('Rewritten by')}>
          <option value="">{builtin ? t('{model}, on this computer (the default)', { model: builtin.label }) : t('Pick a model')}</option>
          {models.filter((m) => !(m.builtin && !value)).map((m) => <option key={m.id} value={m.id}>{`${m.label} · ${m.via === 'local' ? t('on this computer') : t('text leaves this computer')}`}</option>)}
          {gone && !models.some((m) => m.id === value) && <option value={value}>{retiredOption(gone)}</option>}
        </select>
      </div>
      <RetiredNote r={gone} />
      {cur && cur.via !== 'local' && <p className="st-note warn"><Icon name="alert" size={13} /> {t('What you select and what you say go to {provider}.', { provider: cur.provider })}</p>}
      {cur?.via === 'local' && <p className="muted small"><Icon name="laptop" size={12} /> {t('Rewritten on this computer. Nothing is sent anywhere.')}</p>}
    </>
  )
}

// Tidy what I say (a trial): on or off, the model, and with none to tidy with, what's needed. st:
// /dictation/tidy ({ model, auto, local }), asked again after a change here or the download.
function Tidy({ d, set }) {
  const [st, setSt] = useState(null)
  const load = useCallback(() => api('/dictation/tidy').then(setSt, () => setSt(null)), [])
  useEffect(() => { load() }, [load, d.tidyModel])
  // As you set it, else as it is to start with on this computer (/config: on where the local model fits).
  const conf = usePoll('/config', 10 * 60 * 1000).data
  const on = typeof d.tidy === 'boolean' ? d.tidy : conf?.dictation?.tidy === true
  return (
    <div className="dict-tidy" data-setting="tidy">
      <label className="st-check"><input type="checkbox" checked={on} onChange={(e) => set({ tidy: e.target.checked })} />
        <span><b>{t('Tidy what I say')}</b> <span className="muted small">{t('A model takes "um" and false starts out of your words before they\'re pasted.')} <More>{t('Before what you say in another app is pasted or sent, a model takes out "um", false starts and words said twice, and fixes the punctuation. It keeps your words, and never answers them or adds to them. If it takes more than a few seconds, or anything goes wrong, your words go as you said them.')}</More></span></span></label>
      {st && !st.model && <TidyNeeds local={st.local} onReady={load} on={on} onProviders={() => window.dispatchEvent(new CustomEvent('bridge-open-settings', { detail: { section: 'providers' } }))} />}
      {on && st?.model && <TidyModel value={d.tidyModel || null} st={st} onPick={(m) => set({ tidyModel: m })} />}
    </div>
  )
}
// The model it tidies with (dictation.tidyModel), from the ones you can use but a sign-in's (an
// agent's one-shot mode takes longer to start than tidying waits). None picked: the local model
// built in, or one of yours on this computer (server/index.js tidyModel).
function TidyModel({ value, st, onPick }) {
  const [models, setModels] = useState(null)
  useEffect(() => { api('/chat/models').then((r) => setModels((r.models || []).filter((m) => m.via !== 'sign-in')), () => setModels([])) }, [])
  if (!models) return null
  const gone = st.model.retired || null
  const cur = models.find((m) => m.id === st.model.id) || models.find((m) => m.id === gone?.instead) || null
  return (
    <>
      <div className="st-row dict-tidy-model"><span>{t('Tidied by')}</span>
        <select className="st-input" value={value || ''} onChange={(e) => onPick(e.target.value || null)} aria-label={t('Tidied by')}>
          <option value="">{st.auto ? t('{model}, on this computer (the default)', { model: st.auto.label }) : t('Pick a model')}</option>
          {models.filter((m) => !(m.id === st.auto?.id && !value)).map((m) => <option key={m.id} value={m.id}>{`${m.label} · ${m.via === 'local' ? t('on this computer') : t('text leaves this computer')}`}</option>)}
          {value && !models.some((m) => m.id === value) && <option value={value}>{gone ? retiredOption(gone) : st.model.label}</option>}
        </select>
      </div>
      <RetiredNote r={gone} />
      {st.model.missing && <p className="st-note warn"><Icon name="alert" size={13} /> {t('{model} isn\'t there now, so what you say goes as you said it until it\'s back.', { model: st.model.label })}</p>}
      {cur && cur.via !== 'local' && <p className="st-note warn"><Icon name="alert" size={13} /> {t('What you say goes to {provider}.', { provider: cur.provider })}</p>}
      {cur?.via === 'local' && <p className="muted small"><Icon name="laptop" size={12} /> {t('Tidied on this computer. Nothing is sent anywhere.')}</p>}
    </>
  )
}
