import { useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import CopyButton from '../CopyButton.jsx'
import { api, settingsChanged } from '../../api.js'
import { ago } from '../Machines.jsx'
import { t } from '../../i18n/index.js'

// Settings › MCP Servers › Bridge AI as an MCP Server (mcpServer.on, off until you turn it on): other apps on
// this computer (Claude Code, Claude Desktop, Cursor, Codex, VS Code, Windsurf, LM Studio) using
// Bridge AI through `bridge-ai mcp` (server/mcptools.js). Says plainly what they get and what they
// never do, adds it to each app that's here in one click and takes it out again (Remove: only its own
// entry, at this computer; server/mcp.js bridgeMcp), shows how to add
// it by hand, a switch for each tool they may run (Tools They Can Run: one that touches files besides
// making new ones is off until you turn it on, and says why), the bridge-ai command for Terminal
// (In Terminal: put on PATH only when you press Add the Command), the switch for sending work to
// agents (each message then waits in Needs You), and the latest calls, which app and what.
// Only on the computer it runs on: another computer's window or a phone shows it read-only.
// What other apps can do, a sentence each, its verb marked **so** and shown in bold: each language
// puts the verb where its grammar needs it, which a bold word and the rest side by side couldn't.
const lead = (s) => s.split('**').map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part))

export default function BridgeServer({ here = true }) {
  const [d, setD] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(null) // what's being changed
  const [said, setSaid] = useState({}) // app id -> what adding it said
  const [mine, setMine] = useState({}) // the switches as you set them, at once; saved behind
  const load = () => api('/mcp-server').then((x) => { setD(x); setError(null) }, (e) => setError(e.message))
  useEffect(() => { load(); const id = setInterval(() => { if (!document.hidden) load() }, 10000); return () => clearInterval(id) }, [])
  const set = async (what, patch, v) => {
    setMine((m) => ({ ...m, [what]: v }))
    setBusy(what)
    try { await api('/settings', { method: 'PATCH', body: patch }); settingsChanged(); await load() } catch (e) { setError(e.message) } finally { setBusy(null); setMine((m) => { const n = { ...m }; delete n[what]; return n }) }
  }
  const add = async (app) => {
    setBusy(app.id)
    try { const r = await api('/mcp-server/add', { method: 'POST', body: { app: app.id } }); setSaid((s) => ({ ...s, [app.id]: { ok: true, text: r.note } })) } catch (e) { setSaid((s) => ({ ...s, [app.id]: { ok: false, text: e.message } })) }
    setBusy(null)
    load()
  }
  // Taken out again: only Bridge AI's own entry in that app's file (the rest kept), at this computer.
  const remove = async (app) => {
    setBusy(`rm:${app.id}`)
    try { const r = await api('/mcp-server/remove', { method: 'POST', body: { app: app.id } }); setSaid((s) => ({ ...s, [app.id]: { ok: true, text: r.note } })) } catch (e) { setSaid((s) => ({ ...s, [app.id]: { ok: false, text: e.message } })) }
    setBusy(null)
    load()
  }
  const on = mine.on ?? !!d?.on
  const sendOn = mine.send ?? !!d?.sendToAgents
  const apps = (d?.apps || []).filter((a) => a.there)
  const by = d?.command ? [d.command.command, ...(d.command.args || [])].map((x) => (/\s/.test(x) ? `"${x}"` : x)).join(' ') : ''
  return (
    <section className={`mcp-self ${on ? 'on' : ''}`} aria-labelledby="mcp-self-h" data-setting="mcp-server">
      <div className="mcp-self-head">
        <span className="mcp-self-mark" aria-hidden="true"><Icon name="link" size={15} /></span>
        <div className="mcp-self-title">
          <h4 id="mcp-self-h">{t('Bridge AI as an MCP Server')}</h4>
          <p className="muted small">{t('Let AI apps on this computer (Claude Code, Claude Desktop, Cursor, Codex, VS Code, Windsurf, LM Studio) use your whiteboards, files, meeting summaries and tools.')}</p>
        </div>
        <label className="mcp-switch">
          <input type="checkbox" role="switch" className="tg" checked={on} disabled={!d || !here || busy === 'on'} onChange={(e) => set('on', { mcpServer: { on: e.target.checked } }, e.target.checked)} aria-label={t('Bridge AI as an MCP Server')} />
          <span>{on ? t('On') : t('Off')}</span>
        </label>
      </div>
      {error && <p className="mcp-error" role="alert"><Icon name="alert" size={13} />{error}</p>}
      {on && (
        <div className="mcp-self-body">
          <div className="mcp-self-block">
            <h5>{t('What They Can Do')}</h5>
            <ul className="mcp-shared">
              <li><Icon name="eye" size={13} /><span>{lead(t('**Read** your whiteboards, the Studio files in your Places, and your meetings\' summaries.'))}</span></li>
              <li><Icon name="plus" size={13} /><span>{lead(t('**Make** new whiteboards and files, and tasks on your list.'))}</span></li>
              <li><Icon name="edit" size={13} /><span>{lead(t('**Suggest** changes to a board or a file that exists, which wait for you to keep or discard in Needs You.'))}</span></li>
              <li className="no"><Icon name="blocked" size={13} /><span>{lead(t('**Never** your meetings\' transcripts, your agents\' conversations, your mail or your calendar.'))}</span></li>
            </ul>
            <p className="muted small">{t('What Bridge AI gives an app goes to the model that app uses: for Claude Code and Claude Desktop, Anthropic\'s.')}</p>
          </div>
          <div className="mcp-self-block">
            <h5>{t('Add It to an App')}</h5>
            {apps.length > 0 && (
              <ul className="mcp-apps">
                {apps.map((a) => (
                  <li key={a.id} data-app={a.id}>
                    <span className="mcp-app-name">{a.label}</span>
                    <span className="mcp-app-file muted small" title={a.file}>{a.file}</span>
                    {a.added
                      ? (
                        <span className="mcp-app-acts">
                          <span className="mcp-tag good"><Icon name="check" size={11} /> {t('Added')}</span>
                          {here && <button type="button" className="btn small" disabled={busy === `rm:${a.id}`} onClick={() => remove(a)} aria-label={t('Remove Bridge AI from {app}', { app: a.label })}>{busy === `rm:${a.id}` ? t('Removing…') : t('Remove')}</button>}
                        </span>
                      )
                      : <button type="button" className="btn small" disabled={!here || busy === a.id} onClick={() => add(a)}><Icon name="plus" size={12} /> {busy === a.id ? t('Adding…') : t('Add')}</button>}
                    {said[a.id] && <p className={`mcp-app-said ${said[a.id].ok ? 'ok' : 'bad'}`} role="status"><Icon name={said[a.id].ok ? 'check' : 'alert'} size={12} />{said[a.id].text}</p>}
                  </li>
                ))}
              </ul>
            )}
            {d && !apps.length && <p className="muted small">{t('None of Claude Code, Claude Desktop, Cursor, Codex, VS Code, Windsurf or LM Studio is on this computer. Add Bridge AI to another app by hand, below.')}</p>}
            <details className="mcp-byhand">
              <summary>{t('Add it by hand')}</summary>
              <p className="muted small">{t('As a local (stdio) server named bridge-ai, run by:')}</p>
              <div className="mcp-cmd"><code>{by}</code><CopyButton text={by} className="ghost-btn" size={12} /></div>
              <p className="muted small">{t('Or, for an app that takes an address: {url}, sending Bridge AI\'s key (the api-token file in its data folder) as Authorization: Bearer.', { url: d?.http || '' })}</p>
            </details>
          </div>
          <ToolSwitches here={here} />
          <InTerminal here={here} />
          <div className="mcp-self-block">
            <h5>{t('Sending to Agents')}</h5>
            <label className="st-check">
              <input type="checkbox" checked={sendOn} disabled={!d || !here || busy === 'send'} onChange={(e) => set('send', { mcpServer: { sendToAgents: e.target.checked } }, e.target.checked)} />
              <span><b>{t('Let them send work to your agents')}</b> <span className="muted small">{t('Each message waits for you to approve it in Needs You before it\'s sent. Agents run commands on this computer.')}</span></span>
            </label>
          </div>
          <div className="mcp-self-block">
            <h5>{t('Recent Calls')}{d?.waiting > 0 && <span className="mcp-tag warn">{t('{n} waiting in Needs You', { n: d.waiting })}</span>}</h5>
            {!d?.calls?.length
              ? <p className="muted small">{t('None yet. Once an app has Bridge AI and you ask it about your boards, files or meetings, each call shows here.')}</p>
              : (
                <ul className="mcp-calls">
                  {d.calls.slice(0, 10).map((c, i) => (
                    <li key={`${c.at}-${i}`} className={c.ok ? '' : 'bad'}>
                      <Icon name={c.ok ? 'check' : 'alert'} size={12} />
                      <span className="mcp-call-who">{c.client?.name || t('An app')}</span>
                      <span className="mcp-call-what" title={c.error || c.what}>{c.what}{!c.ok && c.error ? `: ${c.error}` : ''}</span>
                      <time dateTime={c.at} className="muted small">{ago(c.at)}</time>
                    </li>
                  ))}
                </ul>
              )}
          </div>
        </div>
      )}
    </section>
  )
}

// Tools They Can Run: each of Bridge AI's tools AI apps (bridge_tool) and Terminal (`bridge-ai tool`)
// are offered, with its switch (server: /api/tools/apps, toolsForApps). One that touches files besides
// making new ones (src/tools.js touches) is off until you turn it on, and says why beside its switch.
// All On turns on the rest at once (one that touches files stays as it is: each of those by its own
// switch), All Off all of them; a box to find one by name when there are many. Turned on at this
// computer only. Tools turned off in Settings › You: said, with nothing to switch.
function ToolSwitches({ here }) {
  const [list, setList] = useState(null)
  const [error, setError] = useState(null)
  const [mine, setMine] = useState({})
  const [busy, setBusy] = useState(null)
  const [q, setQ] = useState('')
  const load = () => api('/tools/apps').then((x) => { setList(x.tools); setError(null) }, (e) => setError(e.message))
  useEffect(() => { load() }, [])
  const set = async (tools, on, what) => {
    setMine((m) => ({ ...m, ...Object.fromEntries(tools.map((x) => [x.id, on])) }))
    setBusy(what)
    try { await api('/tools/apps', { method: 'POST', body: tools.length === 1 && what === tools[0].id ? { id: tools[0].id, on } : { ids: tools.map((x) => x.id), on } }); await load() } catch (e) { setError(e.message) } finally { setBusy(null); setMine({}) }
  }
  const onOf = (x) => mine[x.id] ?? x.on
  const n = (list || []).filter(onOf).length
  const toOn = (list || []).filter((x) => !x.touches && !onOf(x))
  const toOff = (list || []).filter(onOf)
  const touching = (list || []).some((x) => x.touches)
  const words = q.trim().toLowerCase()
  const shown = (list || []).filter((x) => !words || `${t(x.name)} ${x.name} ${x.id}`.toLowerCase().includes(words))
  return (
    <div className="mcp-self-block" data-setting="mcp-tools">
      <h5>{t('Tools They Can Run')}</h5>
      {error && <p className="mcp-error" role="alert"><Icon name="alert" size={13} />{error}</p>}
      {list && (
        <details className="mcp-tools">
          <summary><Icon name="chevron" size={11} />{list.length ? t('{n} of {all} tools, for AI apps and in Terminal', { n, all: list.length }) : t('No tools here to offer')}</summary>
          {list.length > 1 && (here || list.length > 8) && (
            <div className="mcp-tools-bar">
              {list.length > 8 && (
                <label className="mcp-tools-find">
                  <Icon name="search" size={12} />
                  <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Find a tool')} aria-label={t('Find a tool')} spellCheck="false" autoCapitalize="off" autoCorrect="off" />
                </label>
              )}
              {here && (
                <span className="mcp-tools-all">
                  <button type="button" className="btn small" disabled={!!busy || !toOn.length} onClick={() => set(toOn, true, 'all')}>{t('All On')}</button>
                  <button type="button" className="btn small" disabled={!!busy || !toOff.length} onClick={() => set(toOff, false, 'all')}>{t('All Off')}</button>
                </span>
              )}
            </div>
          )}
          <ul className="mcp-tool-list">
            {shown.map((x) => (
              <li key={x.id} className={x.touches ? 'touches' : ''} data-tool={x.id}>
                <label className="mcp-tool">
                  <input type="checkbox" checked={onOf(x)} disabled={!here || busy === x.id || busy === 'all'} onChange={(e) => set([x], e.target.checked, x.id)} aria-label={t(x.name)} />
                  <span><b>{t(x.name)}</b>{x.touches && <span className="muted small mcp-tool-why">{t('Off unless you turn it on: it {what}.', { what: t(x.touches) })}</span>}</span>
                </label>
              </li>
            ))}
          </ul>
          {!shown.length && <p className="muted small">{t('No tool called that.')}</p>}
          <p className="muted small">{t('Each makes new files beside the ones it\'s given, never over them. An app or a script asking for one that\'s off is told it\'s turned off.')}{here && touching ? ` ${t('All On leaves the ones that touch your files as they are: turn each of those on by itself.')}` : ''}</p>
        </details>
      )}
    </div>
  )
}

// In Terminal: `bridge-ai tool list` and `bridge-ai tool run` for scripts and AI agents in a terminal,
// the same tools and switches. The command is put on your Terminal's PATH only when you press Add
// the Command (server/mcp.js terminalCommand), at this computer: where it went, and the line to add
// when that folder isn't on PATH yet, or why it couldn't.
function InTerminal({ here }) {
  const [c, setC] = useState(null)
  const [said, setSaid] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { api('/tools/command').then(setC, (e) => setSaid({ ok: false, text: e.message })) }, [])
  const add = async () => {
    setBusy(true)
    try { const r = await api('/tools/command', { method: 'POST' }); setC(r); setSaid(null) } catch (e) { setSaid({ ok: false, text: e.message }) } finally { setBusy(false) }
  }
  const cmd = 'bridge-ai tool list'
  return (
    <div className="mcp-self-block" data-setting="mcp-terminal">
      <h5>{t('In Terminal')}</h5>
      <div className="mcp-cmd"><code>{cmd}</code><CopyButton text={cmd} className="ghost-btn" size={12} /></div>
      <p className="muted small">{t('Runs the same tools from Terminal and scripts: bridge-ai tool run pdf-compress --in report.pdf --out ~/Desktop. Add --json for scripts.')}</p>
      {c?.added
        ? (
          <>
            <p className="mcp-app-said ok" role="status"><Icon name="check" size={12} />{t('Added: {where}', { where: c.at })}</p>
            {!c.onPath && c.line && <><p className="muted small">{t('That folder isn\'t on your Terminal\'s PATH yet. Add this line to your shell\'s profile (~/.zprofile), then open a new Terminal window:')}</p><div className="mcp-cmd"><code>{c.line}</code><CopyButton text={c.line} className="ghost-btn" size={12} /></div></>}
            {!c.onPath && c.folder && <p className="muted small">{t('Add {folder} to your PATH in Windows\' Environment Variables, then open a new terminal.', { folder: c.folder })}</p>}
          </>
        )
        : c && (
          <div className="mcp-term-add">
            <button type="button" className="btn small" disabled={!here || busy} onClick={add}><Icon name="terminal" size={12} /> {busy ? t('Adding…') : t('Add the Command')}</button>
            <span className="muted small">{c.other ? t('There\'s a bridge-ai command at {where} already that isn\'t this one, so it\'s left as it is.', { where: c.other }) : t('Puts bridge-ai on your Terminal\'s PATH, at {where}. Nothing else changes.', { where: c.at })}</span>
          </div>
        )}
      {said && <p className={`mcp-app-said ${said.ok ? 'ok' : 'bad'}`} role="status"><Icon name={said.ok ? 'check' : 'alert'} size={12} />{said.text}</p>}
    </div>
  )
}
