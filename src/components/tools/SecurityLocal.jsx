import { useCallback, useEffect, useRef, useState } from 'react'
import Icon from '../Icon.jsx'
import CopyButton from '../CopyButton.jsx'
import { api } from '../../api.js'
import { t, tx } from '../../i18n/index.js'
import { when } from './MachineTool.jsx'

// Post-Quantum Check's This Computer (server/tools/pqlocal.js), beside A Website (SecurityCheck.jsx):
// where the computer it shows still starts with classical key exchange, an area a row (SSH, Terminal's
// curl, Git over HTTPS, its own SSH server, Apple's apps and Safari, the browsers; only SSH on a
// computer that isn't a Mac, which says why), each with what it found and what that means. The two
// fixes first, each shown whole before it's made (the lines it adds, the setting it clears), made
// only in this computer's own window, with Undo; a phone sees all of it and is told fixes are made
// at the computer. Installing Homebrew's curl and moving Git to SSH are steps to copy. A check reads
// settings and changes nothing; a phone may start one, run on the computer.

const LABEL = { ssh: tx('SSH'), curl: tx('Terminal\'s curl'), git: tx('Git over HTTPS'), sshd: tx('SSH server'), apple: tx('Apple & Safari'), browsers: tx('Browsers') }
const and = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} ${t('and')} ${l.at(-1)}`)
const BY = { you: tx('set by you'), profile: tx('set by a profile'), mac: tx('set for the whole Mac'), both: tx('set by you and for the whole Mac') }
const OLD_SSH = { mac: tx('Update macOS: its SSH has post-quantum key exchange from macOS 15 on.'), linux: tx('Update the computer\'s openssh-client: OpenSSH 9.0 and later have it.'), windows: tx('Update Windows\' OpenSSH: 9.0 and later have it.') }

// One area, as its row says it: { text, tone (good | bad | warn | na), why }.
export function verdict(r, d) {
  if (r.code === 'slow') return { text: t('Took too long'), tone: 'na', why: t('It didn\'t answer in time, so it isn\'t counted. Check again.') }
  if (r.state === 'error' && r.id !== 'ssh') return { text: t('Couldn\'t check'), tone: 'na', why: t('Something stopped it, so it isn\'t counted. Check again.') }
  const v = (text, tone, why) => ({ text, tone, why })
  switch (r.id) {
    case 'ssh': {
      if (r.code === 'none') return v(t('Not installed'), 'na', t('There\'s no SSH on this computer, so there\'s nothing to check.'))
      if (r.code === 'error') return v(t('Couldn\'t read'), 'na', t('ssh couldn\'t read your configuration: {said}', { said: r.said || '' }))
      if (r.code === 'exec') return v(t('Check to see'), 'na', t('Checked by itself after an update, but not SSH: your SSH config runs commands (Match exec), which Bridge AI runs only in a check you start. Check Again to see it.'))
      if (r.code === 'pq') {
        const most = t('SSH offers {kex} first, so what goes over it is safe from being saved now and read later.', { kex: r.first })
        return r.classical?.length ? v(`${r.first} · ${r.classical.length === 1 ? t('1 host classical') : t('{n} hosts classical', { n: r.classical.length })}`, 'warn', `${most} ${t('{hosts} still offer classical first: a KexAlgorithms line of their own comes before it.', { hosts: and(r.classical) })}`) : v(r.first, 'good', most)
      }
      if (r.code === 'old') return v(t('No post-quantum · {version}', { version: r.version || 'OpenSSH' }), 'bad', `${t('This SSH has no post-quantum key exchange.')} ${t(OLD_SSH[d.platform] || OLD_SSH.linux)}`)
      const first = t('Classical first · {kex}', { kex: r.first || '—' })
      const lead = t('SSH offers {kex} first, so a server that takes both uses it, and what goes over it could be saved now and read later.', { kex: r.first || t('classical key exchange') })
      if (r.code === 'classical') return v(first, 'bad', `${lead} ${t('The fix above puts post-quantum first.')}`)
      if (r.code === 'own') return v(first, 'bad', `${lead} ${r.line ? t('Your own KexAlgorithms line comes first ({line}): put mlkem768x25519-sha256 at its start.', { line: r.line }) : t('A KexAlgorithms line of your own comes first: put mlkem768x25519-sha256 at its start.')}`)
      if (r.code === 'ours') return v(first, 'bad', `${lead} ${t('The block Bridge AI added is there, but something before it wins.')}`)
      if (r.code === 'owner') return v(first, 'bad', `${lead} ${t('~/.ssh/config belongs to another user (as a file made with sudo does), so Bridge AI doesn\'t change it: make it yours again, or put mlkem768x25519-sha256 first in it yourself.')}`)
      return v(first, 'bad', `${lead} ${t('SSH here wouldn\'t read the fix ({said}), so there\'s none to offer.', { said: r.said || '' })}`)
    }
    case 'curl':
      if (r.code === 'none') return v(t('No curl'), 'na', t('There\'s no curl on Terminal\'s PATH.'))
      if (r.code === 'other') return v(t('Not checked'), 'na', t('Terminal runs a curl from {where}, which isn\'t one Bridge AI knows: the step below checks it.', { where: r.where }))
      if (r.state === 'good') return v(`X25519MLKEM768 · ${r.ssl}`, 'good', t('Terminal runs a curl built with {ssl}, which offers post-quantum key exchange first.', { ssl: r.ssl }))
      if (r.code === 'brew') return v(t('Classical · {ssl}', { ssl: r.ssl || 'OpenSSL' }), 'bad', t('Homebrew\'s curl is built with {ssl}: OpenSSL 3.5 and later offer post-quantum key exchange. The step below updates them.', { ssl: r.ssl || 'OpenSSL' }))
      return v(t('Classical · {ssl}', { ssl: r.ssl || 'macOS' }), 'bad', t('Terminal runs macOS\'s own curl ({ssl}), which has no post-quantum key exchange.', { ssl: r.ssl || 'macOS' }))
    case 'git':
      if (r.code === 'none') return v(t('No Git'), 'na', t('There\'s no Git on this computer, so there\'s nothing to check.'))
      if (r.code === 'ssh') return r.sshPq ? v(t('Over SSH'), 'good', t('Your Git config sends {hosts} over SSH, which offers post-quantum key exchange first.', { hosts: and(r.hosts) })) : v(t('Over SSH · classical'), 'warn', t('Your Git config sends {hosts} over SSH, which still starts with classical key exchange until SSH is fixed.', { hosts: and(r.hosts) }))
      return v(t('Classical · steps to copy'), 'warn', t('Git over HTTPS uses Apple\'s TLS, which has no post-quantum key exchange. Over SSH it has, once SSH offers it first.'))
    case 'sshd':
      if (r.code === 'off') return v(t('Off'), 'good', t('Remote Login is off: nothing here listens for SSH.'))
      if (r.code === 'pq') return v(r.group, 'good', t('Remote Login is on, and this computer\'s SSH server takes {kex}.', { kex: r.group }))
      if (r.code === 'classical') return v(t('Classical · {kex}', { kex: r.group || '—' }), 'bad', t('Remote Login is on, and this computer\'s SSH server offers only classical key exchange. Update macOS, or turn Remote Login off in System Settings › General › Sharing if you don\'t use it.'))
      return v(t('Couldn\'t read'), 'na', t('Something answers on port 22, but not as an SSH server Bridge AI could read.'))
    case 'apple':
      if (r.code === 'old') return v(t('Classical · macOS {version}', { version: r.macos || '' }), 'bad', t('Safari and Apple\'s apps offer post-quantum key exchange from macOS 26 on. This Mac has macOS {version}: update it in System Settings › General › Software Update.', { version: r.macos || '' }))
      if (r.code === 'off') return v('X25519MLKEM768', 'good', t('Safari and Apple\'s apps offer post-quantum key exchange, with no fallback to classical.'))
      return v(t('Fallback on · {by}', { by: t(BY[r.by] || BY.you) }), 'bad', `${t('AllowPQTLSFallback lets Safari and Apple\'s apps fall back to classical key exchange when a server won\'t take post-quantum.')} ${r.by === 'you' ? t('It\'s in your own settings: the fix above clears it.')
        : r.by === 'profile' ? t('A profile from whoever manages this Mac turns it on, so it isn\'t changed here: ask them.')
          : t('It\'s set for every account on this Mac, which only an administrator can change: the step below clears it.')}`)
    case 'browsers': {
      if (r.code === 'none') return v(t('None to check'), 'na', `${t('Chrome, Edge, Brave and Firefox aren\'t installed. Safari is Apple\'s, above.')}${r.others?.length ? ` ${t('Not checked: {names}.', { names: and(r.others) })}` : ''}`)
      const named = (b) => `${b.name}${b.version ? ` ${b.version.split('.')[0]}` : ''}`
      const ok = r.list.filter((b) => b.state === 'good').map(named)
      const said = r.list.filter((b) => b.state !== 'good').map((b) => (b.state === 'old' ? t('{browser} doesn\'t yet: update it.', { browser: named(b) })
        : b.state === 'policy' ? t('{browser}: a policy turns it off.', { browser: named(b) })
          : b.state === 'pref' ? t('Firefox: security.tls.enable_kyber is off in about:config; turn it back on.')
            : t('{browser}: its version couldn\'t be read.', { browser: b.name })))
      const text = [ok.length ? t('{browsers} offer X25519MLKEM768.', { browsers: and(ok) }) : null, ...said, r.others?.length ? t('Not checked: {names}.', { names: and(r.others) }) : null].filter(Boolean).join(' ')
      return v(r.state === 'good' ? t('Report only · OK') : t('Report only · {n} to look at', { n: said.length }), r.state === 'good' ? 'good' : 'bad', text)
    }
    default: return v('—', 'na', null)
  }
}

// The steps to copy: what changes your own setup, so it's yours to run. [{ id, title, sub, lines: [cmd | { text }] }].
function stepsOf(d) {
  const row = (id) => d.rows.find((r) => r.id === id)
  const out = []
  const curl = row('curl')
  if (curl && curl.state === 'bad' && curl.code === 'apple') {
    const bin = `${curl.brew.prefix}/opt/curl/bin`
    const pathLine = curl.shell === 'zsh' ? `echo 'export PATH="${bin}:$PATH"' >> ~/.zshrc` : curl.shell === 'bash' ? `echo 'export PATH="${bin}:$PATH"' >> ~/.bash_profile` : curl.shell === 'fish' ? `fish_add_path ${bin}` : null
    out.push({ id: 'curl', title: t('Use Homebrew\'s curl in Terminal'), sub: t('Homebrew\'s curl is built with OpenSSL 3, which offers post-quantum key exchange first. It changes your setup, so these are steps you run.'),
      lines: [!curl.brew.have && { text: t('Install Homebrew first, from brew.sh.') }, !curl.brew.curl && 'brew install curl', pathLine || { text: t('Put {folder} first on your PATH.', { folder: bin }) }, { text: t('Then open a new Terminal window, and check again.') }].filter(Boolean) })
  }
  if (curl && curl.state === 'bad' && curl.code === 'brew') out.push({ id: 'curl', title: t('Update Homebrew\'s curl'), sub: t('OpenSSL 3.5 and later offer post-quantum key exchange first.'), lines: ['brew upgrade curl openssl@3'] })
  if (curl && curl.code === 'other') out.push({ id: 'curl', title: t('Check your curl yourself'), sub: t('kex=X25519MLKEM768 in what it says means it offers post-quantum key exchange.'), lines: ['curl -s https://pq.cloudflareresearch.com/cdn-cgi/trace | grep kex'] })
  const git = row('git')
  if (git && git.code === 'https') {
    out.push({ id: 'git', title: t('Send Git to GitHub over SSH'), sub: t('Git over HTTPS uses Apple\'s TLS. Over SSH it offers post-quantum key exchange, once SSH offers it first. It changes how Git reaches GitHub, so these are steps you run.'),
      lines: [!git.sshPq && { text: t('Fix SSH first, above.') }, { text: t('Check GitHub has your SSH key: this says Hi and your name.') }, 'ssh -T git@github.com', { text: t('Then send GitHub\'s HTTPS addresses over SSH:') }, 'git config --global url."git@github.com:".insteadOf "https://github.com/"', { text: t('To go back: git config --global --unset url."git@github.com:".insteadOf') }].filter(Boolean) })
  }
  const apple = row('apple')
  if (apple?.code === 'on' && (apple.by === 'mac' || apple.by === 'both')) {
    out.push({ id: 'apple', title: t('Clear the fallback for the whole Mac'), sub: t('It needs an administrator\'s password.'),
      lines: ['sudo defaults delete /Library/Preferences/com.apple.network.tls AllowPQTLSFallback', apple.by === 'both' && 'defaults delete com.apple.network.tls AllowPQTLSFallback'].filter(Boolean) })
  }
  return out
}

// What the last fix or Undo did, in a sentence: { text, tone }.
function saidOf(s, computer) {
  const ssh = s.fix === 'ssh'
  const why = { offline: t('GitHub couldn\'t be reached from here'), timeout: t('GitHub didn\'t answer in time'), refused: t('GitHub turned the connection away'), kex: t('GitHub took none of its key exchanges'), closed: t('GitHub closed the connection'), unread: t('ssh couldn\'t read the file') }[s.why] || t('GitHub stopped connecting')
  if (s.outcome === 'fixed') {
    if (ssh) return { tone: 'good', text: `${t('SSH offers post-quantum key exchange first now.')} ${s.tested === false ? t('{why}, so it wasn\'t tested against GitHub: ssh -G checked it.', { why }) : typeof s.tested === 'string' ? t('GitHub took {kex}, with no keys sent.', { kex: s.tested }) : t('GitHub still connects, with no keys sent.')}` }
    return { tone: 'good', text: `${t('Safari and Apple\'s apps no longer fall back to classical key exchange.')} ${s.tested ? t('GitHub still connects.') : t('GitHub couldn\'t be reached from here, so it wasn\'t tested against it.')}` }
  }
  if (s.outcome === 'put-back') return { tone: 'warn', text: ssh ? t('Put back as it was: {why} with the block, so ~/.ssh/config is as it was before.', { why }) : t('Put back as it was: GitHub stopped connecting through Apple\'s networking without the fallback, so it\'s on again.') }
  if (s.outcome === 'undone') return { tone: 'good', text: ssh ? (s.how === 'block' ? t('Undone: the block Bridge AI added is out of ~/.ssh/config, and your own changes since are kept.') : t('Undone: ~/.ssh/config is as it was before.')) : t('Undone: the fallback is on again, as it was.') }
  if (s.outcome === 'gone') return { tone: 'good', text: ssh ? t('The block was already out of ~/.ssh/config, so there was nothing to undo.') : t('It had been set again since, so it was left as it is.') }
  return { tone: 'warn', text: t('It couldn\'t be put back on {computer}.', { computer }) }
}

export default function SecurityLocal({ computer = null }) {
  const [s, setS] = useState(null)
  const [loadErr, setLoadErr] = useState(null)
  const [busy, setBusy] = useState(null) // 'check', 'fix', 'undo:<id>'
  const [err, setErr] = useState(null)
  const [asking, setAsking] = useState(null) // the fix shown whole before it's made
  const opened = useRef(Date.now())
  const load = useCallback(async () => { try { setS(await api('/tools/pq-local')); setLoadErr(null) } catch (e) { setLoadErr(e.message) } }, [])
  useEffect(() => { load() }, [load])
  const name = s?.computer || computer || t('this computer')
  const person = s?.person || null
  const atWindow = person === 'window'
  const d = s?.last || null
  const act = async (what, path, body) => {
    if (busy) return
    setBusy(what); setErr(null)
    try { setS(await api(path, { method: 'POST', body })); setAsking(null) } catch (x) { setErr({ why: x.message, fix: x.data?.fix || null }); load() } finally { setBusy(null) }
  }
  const check = () => act('check', '/tools/pq-local/check', {})

  if (!s) return loadErr ? <div className="tl-error" role="alert"><b>{loadErr}</b></div> : <div className="skeleton-rows"><div /><div /></div>
  const fixes = d ? ['ssh', 'apple'].map((id) => d.fixes?.[id]).filter(Boolean) : []
  const fixed = Object.entries(s.fixed || {})
  const said = s.said && Date.parse(s.said.at) >= opened.current - 2000 ? saidOf(s.said, name) : null
  const fixing = asking && fixes.find((f) => f.id === asking)

  if (fixing) return <FixFirst f={fixing} atWindow={atWindow} computer={name} busy={busy === 'fix'} err={err} onCancel={() => { setAsking(null); setErr(null) }} onFix={() => act('fix', '/tools/pq-local/fix', { fix: fixing.id, seen: fixing.seen })} />
  const rows = d ? d.rows.map((r) => ({ r, v: verdict(r, d) })) : []
  const steps = d ? stepsOf(d) : []
  const ready = fixes.map((f) => (f.id === 'ssh' ? t('SSH') : t('Apple & Safari')))
  const stepped = steps.map((x) => t(LABEL[x.id] || ''))
  return (
    <>
      <div className="pq-result pq-local" data-state={busy === 'check' ? 'running' : d ? 'done' : 'new'} data-at={d?.at}>
        {said && <p className={`tl-tip ${said.tone}`} role="status" data-said={s.said.outcome}><Icon name={said.tone === 'good' ? 'check' : 'alert'} size={14} /> <span>{said.text}</span></p>}
        {err && <div className="tl-error" role="alert"><b>{err.why}</b>{err.fix && <span className="muted small">{err.fix}</span>}</div>}
        {!d && !busy && (
          <p className="tl-tip pq-empty"><Icon name="shield" size={14} /> <span><b>{t('Where does {computer} still start with classical key exchange?', { computer: name })}</b>
            <span className="muted small">{s.platform === 'mac' ? t('Check reads SSH\'s settings, Terminal\'s curl, Git, Remote Login, Apple\'s fallback switch and the browsers, and changes nothing.') : t('Check reads SSH\'s settings, and changes nothing.')}</span></span></p>
        )}
        {busy === 'check' && <div className="pq-going" role="status"><span className="tl-bar busy"><i /></span><span className="muted small">{t('Checking {computer}…', { computer: name })}</span></div>}
        {d && busy !== 'check' && (
          <div className="pq-sum" data-safe={d.safe} data-counted={d.counted}>
            <span className="pq-big">{d.counted ? `${d.safe}/${d.counted}` : '—'}</span>
            <span>
              <b>{d.counted === 1 ? t('area quantum-secure') : t('areas quantum-secure')}</b>
              <span className="muted small">{[ready.length === 1 ? t('1 fix ready ({what})', { what: ready[0] }) : ready.length ? t('{n} fixes ready', { n: ready.length }) : null, stepped.length ? (stepped.length === 1 ? t('{what} has steps to copy', { what: stepped[0] }) : t('{what} have steps to copy', { what: and(stepped) })) : null].filter(Boolean).join(' · ') || (d.safe === d.counted ? t('Nothing here starts with classical key exchange.') : t('Each row says what to do.'))}</span>
            </span>
          </div>
        )}
        {d && fixes.length > 0 && busy !== 'check' && (
          <section className="pq-fixes" aria-label={t('Fixes')}>
            {fixes.map((f) => (
              <p key={f.id} className="tl-tip warn" data-fix={f.id}>
                <Icon name="tool" size={14} />
                <span><b>{f.id === 'ssh' ? t('SSH offers post-quantum key exchange first') : t('Apple\'s apps stop falling back to classical')}</b>
                  <span className="muted small">{f.id === 'ssh' ? (f.adds === 'new' ? t('Makes ~/.ssh/config with 4 lines, shown before they\'re saved.') : t('Adds 4 lines at the end of ~/.ssh/config, shown before they\'re saved.')) : t('Clears AllowPQTLSFallback in your own settings, shown before it\'s cleared.')}
                    {!atWindow && <> {t('Fixes are made in Bridge AI\'s own window on {computer}.', { computer: name })}</>}</span></span>
                <button type="button" className="btn small" onClick={() => { setErr(null); setAsking(f.id) }}>{atWindow ? t('Fix It…') : t('Show')}</button>
              </p>
            ))}
          </section>
        )}
        {fixed.length > 0 && busy !== 'check' && (
          <section className="pq-fixed" aria-label={t('Fixes made')}>
            {fixed.map(([id, f]) => (
              <p key={id} className="small tl-line muted" data-fixed={id}>
                <Icon name="check" size={12} /> <span>{id === 'ssh' ? t('SSH: fixed {when}, with a backup only you can read.', { when: when(f.at) }) : t('Apple\'s fallback: cleared {when}, its value kept.', { when: when(f.at) })}
                  {' '}{atWindow ? <button type="button" className="link-btn" disabled={!!busy} onClick={() => act(`undo:${id}`, '/tools/pq-local/undo', { fix: id })}>{busy === `undo:${id}` ? t('Undoing…') : t('Undo')}</button> : t('Undo is in Bridge AI\'s own window on {computer}.', { computer: name })}</span>
              </p>
            ))}
          </section>
        )}
        {rows.length > 0 && busy !== 'check' && (
          <ul className="pq-rows" aria-label={t('Areas')}>
            {rows.map(({ r, v }) => (
              <li key={r.id} data-area={r.id} data-tone={v.tone}>
                <span className="pq-c"><span className="pq-k">{t(LABEL[r.id])}</span>{(r.where || r.version) && <span className="pq-h" title={r.where || ''}>{r.id === 'ssh' && r.code === 'none' ? '' : r.where || ''}</span>}</span>
                <span className={`pq-v ${v.tone}`}>{v.text}</span>
                {v.why && <span className="pq-why muted small">{v.why}</span>}
              </li>
            ))}
          </ul>
        )}
        {d && d.hidden?.length > 0 && busy !== 'check' && <p className="small tl-line muted" data-why="mac"><Icon name="info" size={12} /> <span>{t('Terminal\'s curl, Git, Remote Login, Apple\'s apps and the browsers are checked on a Mac: on this computer, SSH is what there is to check.')}</span></p>}
        {steps.length > 0 && busy !== 'check' && (
          <section className="pq-steps" aria-label={t('Steps to copy')}>
            <span className="tl-label">{t('Steps to copy')}</span>
            {steps.map((x) => (
              <div key={`${x.id}${x.title}`} className="pq-step" data-steps={x.id}>
                <b>{x.title}</b>
                <span className="muted small">{x.sub}</span>
                {x.lines.map((l) => (typeof l === 'string'
                  ? <div key={l} className="pq-cmd"><code>{l}</code><CopyButton text={l} label={null} title={t('Copy')} /></div>
                  : <span key={l.text} className="small">{l.text}</span>))}
              </div>
            ))}
          </section>
        )}
        {!atWindow && !person && <p className="small tl-line muted" data-why="person"><Icon name="info" size={12} /> <span>{t('Post-Quantum Check runs in this computer\'s own Bridge AI window, or on your phone.')}</span></p>}
        {d && busy !== 'check' && <p className="muted small tl-runs pq-runs">{t('Checked {when} on {computer}', { when: when(d.at), computer: name })}{d.macos ? ` · macOS ${d.macos}` : ''}</p>}
      </div>
      <footer className="modal-foot">
        <span className="muted small tl-where"><Icon name="info" size={12} /> {t('A check only reads settings and asks programs their versions: nothing changes until you press Fix It.')}</span>
        <button type="button" className={`btn small${d ? '' : ' primary'}`} disabled={!!busy || !person} onClick={check}>{busy === 'check' ? t('Checking…') : d ? t('Check Again') : t('Check')}</button>
      </footer>
    </>
  )
}

// A fix, shown whole before it's made: the lines it adds (or the setting it clears), and how it's kept
// safe; Fix It only in this computer's own window (the server checks that too).
function FixFirst({ f, atWindow, computer, busy, err, onCancel, onFix }) {
  const ssh = f.id === 'ssh'
  return (
    <>
      <div className="tl-confirm pq-confirm" data-fix={f.id}>
        <h4>{ssh ? t('Fix SSH') : t('Fix Apple\'s apps and Safari')}</h4>
        <p className="small muted">{ssh ? (f.adds === 'new' ? t('A new ~/.ssh/config, only you can read, with these lines:') : t('Added at the end of ~/.ssh/config:')) : t('Cleared in your own settings:')}</p>
        {ssh
          ? <pre className="pq-diff" aria-label={t('The lines it adds')}>{f.lines.map((l) => <span key={l} className="add">+ {l}{'\n'}</span>)}</pre>
          : <pre className="pq-diff" aria-label={t('What it runs')}><span className="del">- AllowPQTLSFallback = {f.was}{'\n'}</span><span className="muted">defaults delete com.apple.network.tls AllowPQTLSFallback</span></pre>}
        {ssh && f.link && <p className="small tl-line muted"><Icon name="info" size={12} /> <span>{t('~/.ssh/config links to {file}, so they\'re added there.', { file: f.link })}</span></p>}
        <p className="small muted pq-safe">{ssh
          ? t('Checked with ssh -G before it\'s saved, with a backup only you can read first. Tested against GitHub with no keys sent, and put back by itself if GitHub stops connecting. A host with a KexAlgorithms line of its own keeps it. Undo puts the file back.')
          : t('The value it has now is kept first. Tested against GitHub through Apple\'s own networking, and put back by itself if GitHub stops connecting. Undo sets it again.')}</p>
        {err && <div className="tl-error" role="alert"><b>{err.why}</b>{err.fix && <span className="muted small">{err.fix}</span>}</div>}
        {!atWindow && <p className="small tl-line muted" data-why="window"><Icon name="info" size={12} /> <span>{t('Fixes are made in Bridge AI\'s own window on {computer}.', { computer })}</span></p>}
      </div>
      <footer className="modal-foot">
        <span className="muted small tl-where"><Icon name="lock" size={12} /> {ssh ? t('Nothing else is written: never your keys or known_hosts.') : t('Nothing else is changed.')}</span>
        <button type="button" className="btn small" onClick={onCancel}>{atWindow ? t('Cancel') : t('Back')}</button>
        {atWindow && <button type="button" className="btn small primary" disabled={busy} onClick={onFix}>{busy ? t('Fixing…') : t('Fix It')}</button>}
      </footer>
    </>
  )
}
