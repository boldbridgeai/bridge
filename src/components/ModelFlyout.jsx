import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Icon from './Icon.jsx'
import ProviderIcon, { AgentIcon } from './settings/ProviderIcon.jsx'
import { useMedia } from './layout.jsx'
import { t } from '../i18n/index.js'

// Provider -> Hover/Flyout model picker (desktop) with touch-friendly drill-in (mobile / .app.narrow).
// Used by ModelChip (Any model + multi-family CLIs like Antigravity CLI + Handoff agent hover) and
// Home (Any model + CLI model picker). Desktop submenus render in a fixed portal so parent popovers
// with overflow-y: auto never clip them, and auto-flip to the left near the right viewport edge.

const HOVER_OPEN_MS = 65
const HOVER_SWITCH_MS = 100
const HOVER_CLOSE_MS = 140

// Auto, at the top of a chat's model list (server/chatagent.js): what it does with the models you
// have now. auto: { first, local } (the server's chatAuto), each { id, label } or null.
export function autoSays(auto) {
  const first = auto?.first?.label
  const local = auto?.local?.label
  if (!first) return t('Your smartest model first')
  if (auto.first.id === auto.local?.id) return t('{model}, on this computer', { model: first })
  return local ? t('{model} first, then {local} on this computer at a limit or offline', { model: first, local }) : t('{model} first, then your next model at a limit')
}
// Auto as a row in the flyout's style (Home's Any model list), with what it does under its name.
export function AutoItem({ auto, on, onPick }) {
  return (
    <button type="button" role="menuitemradio" aria-checked={on} data-mf-item="" data-mf-model="auto" className={`mf-item mf-auto ${on ? 'on' : ''}`} onClick={onPick}>
      <span className="mf-check">{on && <Icon name="check" size={13} />}</span>
      <span className="mf-item-main">
        <span className="mf-item-name">{t('Auto')}</span>
        <span className="mf-item-sub">{autoSays(auto)}</span>
      </span>
    </button>
  )
}

// Group Any-model (`chat`) items by provider/route for the left column.
export function groupChatModels(items = [], selectedId = '') {
  const by = new Map()
  for (const x of items) {
    if (!x?.id) continue
    const route = x.route || String(x.id).split(':')[0] || 'other'
    const isSignIn = x.via === 'sign-in' || route === 'cli'
    const gid = isSignIn ? 'cli' : route
    let g = by.get(gid)
    if (!g) {
      const cleanProv = String(x.provider || route).replace(/, on this computer$/, '')
      g = {
        id: gid,
        label: isSignIn ? t('Your sign-ins') : cleanProv,
        iconKind: isSignIn || route === 'bridge' ? 'agent' : 'provider',
        iconId: isSignIn || route === 'bridge' ? 'chat' : route,
        items: [],
        hasChecked: false,
      }
      by.set(gid, g)
    }
    const slug = String(x.id).includes(':') ? String(x.id).slice(String(x.id).indexOf(':') + 1) : x.id
    const checked = x.id === selectedId
    if (checked) g.hasChecked = true
    g.items.push({
      id: x.id,
      label: x.label || slug,
      desc: isSignIn ? String(x.provider || '') : (x.label && x.label !== slug ? slug : ''),
      provider: g.label,
      search: `${x.label || ''} ${x.id} ${slug} ${x.provider || ''} ${g.label}`.toLowerCase(),
      checked,
    })
  }
  return [...by.values()]
}

// Classify a model id inside a multi-family CLI (Antigravity CLI, OpenCode, etc.).
function cliFamily(kind, id) {
  if (kind === 'agy') {
    if (/^gemini-pro-orchestrator/i.test(id)) return { id: 'orchestrator', label: t('Orchestrator'), iconKind: 'provider', iconId: 'gemini', order: 2 }
    if (/^gemini-4/i.test(id)) return { id: 'gemini4', label: 'Gemini 4', iconKind: 'provider', iconId: 'gemini', order: 0 }
    if (/^gemini-/i.test(id)) return { id: 'gemini', label: 'Gemini', iconKind: 'provider', iconId: 'gemini', order: 1 }
    if (/^claude-/i.test(id)) return { id: 'claude', label: 'Claude', iconKind: 'agent', iconId: 'claude', order: 3 }
    if (/^(gpt-|o[1-9]\b|o[1-9]-|chatgpt)/i.test(id)) return { id: 'openai', label: 'OpenAI', iconKind: 'provider', iconId: 'openai', order: 4 }
    if (/^grok-/i.test(id)) return { id: 'xai', label: 'xAI', iconKind: 'provider', iconId: 'xai', order: 5 }
    return { id: 'other', label: t('Other'), iconKind: 'agent', iconId: kind, order: 9 }
  }
  const slash = String(id).indexOf('/')
  if (slash > 0) {
    const raw = id.slice(0, slash).toLowerCase()
    const provMap = {
      anthropic: ['Anthropic', 'anthropic'],
      openai: ['OpenAI', 'openai'],
      google: ['Google Gemini', 'gemini'],
      gemini: ['Google Gemini', 'gemini'],
      xai: ['xAI', 'xai'],
      mistral: ['Mistral', 'mistral'],
      deepseek: ['DeepSeek', 'deepseek'],
      meta: ['Meta', 'meta'],
      'meta-llama': ['Meta', 'meta'],
      cohere: ['Cohere', 'cohere'],
      openrouter: ['OpenRouter', 'openrouter'],
      groq: ['Groq', 'groq'],
      together: ['Together AI', 'together'],
      fireworks: ['Fireworks AI', 'fireworks'],
      bedrock: ['AWS Bedrock', 'bedrock'],
      azure: ['Azure OpenAI', 'azure'],
      vertex: ['Google Vertex AI', 'vertex'],
      ollama: ['Ollama', 'ollama'],
      moonshot: ['Moonshot AI', 'moonshot'],
      zai: ['Z.ai', 'zai'],
    }
    const hit = provMap[raw]
    if (hit) return { id: raw, label: hit[0], iconKind: 'provider', iconId: hit[1], order: 1 }
    return { id: raw, label: raw[0].toUpperCase() + raw.slice(1), iconKind: 'agent', iconId: kind, order: 5 }
  }
  return null
}

// Group a CLI agent's models into families when it spans multiple providers/families (e.g. Antigravity
// CLI's Gemini 4 / Orchestrator / Claude models, or OpenCode's provider/model catalog). Returns null
// for small single-family CLIs so they keep a fast flat list.
export function groupCliModels(kind, models = [], labels = null, selectedId = '', labelFn = (m) => m) {
  const list = (models || []).filter((m) => m && m !== 'default')
  if (!list.length) return null
  if (kind !== 'agy' && list.length < 6) return null
  const by = new Map()
  for (const id of list) {
    const fam = cliFamily(kind, id)
    if (!fam) return null
    let g = by.get(fam.id)
    if (!g) {
      g = { id: fam.id, label: fam.label, iconKind: fam.iconKind, iconId: fam.iconId, order: fam.order, items: [], hasChecked: false }
      by.set(fam.id, g)
    }
    const name = labelFn(id, labels)
    const checked = id === selectedId
    if (checked) g.hasChecked = true
    g.items.push({
      id,
      label: name,
      desc: name !== id ? id : '',
      provider: g.label,
      search: `${name} ${id} ${g.label}`.toLowerCase(),
      checked,
    })
  }
  const groups = [...by.values()].sort((a, b) => a.order - b.order)
  return groups.length >= 2 ? groups : null
}

function GroupMark({ iconKind, iconId, label, size = 18 }) {
  if (iconKind === 'provider') return <ProviderIcon id={iconId} size={size} name={label} className="mf-mark" />
  return <AgentIcon kind={iconId} size={size} name={label} className="mf-mark" />
}

// Portaled desktop submenu positioned beside its anchor row, auto-flipping left near the viewport edge.
export function FlyoutSubmenu({ anchorEl, groupId, label, iconKind, iconId, count, className = '', onEnter, onLeave, onBack, children }) {
  const ref = useRef(null)
  const [pos, setPos] = useState(null)

  const place = () => {
    const el = ref.current
    if (!anchorEl || !el || !document.body.contains(anchorEl)) return
    const ar = anchorEl.getBoundingClientRect()
    const w = Math.max(240, el.offsetWidth || 272)
    const h = Math.min(420, el.offsetHeight || 280)
    const gap = 6
    const fitsRight = ar.right + gap + w <= window.innerWidth - 8
    const fitsLeft = ar.left - gap - w >= 8
    const left = fitsRight
      ? ar.right + gap
      : fitsLeft
        ? ar.left - gap - w
        : Math.max(8, window.innerWidth - w - 8)
    const top = Math.max(8, Math.min(ar.top - 5, window.innerHeight - h - 8))
    const side = fitsRight ? 'right' : 'left'
    setPos({ left, top, side })
  }

  useLayoutEffect(() => {
    place()
    const onScroll = (e) => { if (!ref.current?.contains(e.target)) place() }
    window.addEventListener('resize', place)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [anchorEl, groupId]) // eslint-disable-line react-hooks/exhaustive-deps

  const onKeyDown = (e) => {
    if (e.target.tagName === 'INPUT') {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onBack?.() }
      else if (e.key === 'ArrowDown') {
        e.preventDefault()
        ref.current?.querySelector('[data-mf-item]:not(:disabled)')?.focus()
      }
      return
    }
    const list = [...(ref.current?.querySelectorAll('[data-mf-item]:not(:disabled)') || [])]
    const i = list.indexOf(document.activeElement)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); e.stopPropagation()
      list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]?.focus()
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault(); e.stopPropagation()
      list[e.key === 'Home' ? 0 : list.length - 1]?.focus()
    } else if (e.key === 'ArrowLeft' || e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation()
      onBack?.()
    }
  }

  return createPortal(
    <div
      ref={ref}
      className={`mf-flyout ${pos?.side === 'left' ? 'flip-left' : ''} ${className}`}
      role="menu"
      aria-label={label}
      data-mf-flyout={groupId}
      style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: 'hidden' }}
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
      onKeyDown={onKeyDown}
    >
      <div className="mf-flyout-head">
        {iconId && <GroupMark iconKind={iconKind} iconId={iconId} label={label} size={16} />}
        <span className="mf-flyout-title">{label}</span>
        {count != null && <span className="mf-count">{count}</span>}
      </div>
      <div className="mf-flyout-list">{children}</div>
    </div>,
    document.querySelector('.app') || document.body,
  )
}

export default function ModelFlyout({
  groups = [],
  selectedId = '',
  onSelect,
  disabled = false,
  verb = null,
  searchPlaceholder,
  onSearch = null,
  ariaLabel,
  compact = false,
  header = null,
  footer = null,
}) {
  const narrowMedia = useMedia('(max-width: 760px)')
  const narrow = narrowMedia || (typeof document !== 'undefined' && !!document.querySelector('.app.narrow'))
  const [query, setQuery] = useState('')
  const [remote, setRemote] = useState(null) // remote search matches from /api/chat/models?q=
  const [searching, setSearching] = useState(false)
  const [activeId, setActiveId] = useState(null) // desktop open flyout group id
  const [drilledId, setDrilledId] = useState(null) // mobile drilled group id
  const prevDrilled = useRef(null)
  const rootRef = useRef(null)
  const rowRefs = useRef(new Map()) // groupId -> button element
  const openTimer = useRef(null)
  const closeTimer = useRef(null)
  const searchRef = useRef(null)

  const clearTimers = () => {
    if (openTimer.current) { clearTimeout(openTimer.current); openTimer.current = null }
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null }
  }
  useEffect(() => () => clearTimers(), [])
  useEffect(() => { if (narrow) { clearTimers(); setActiveId(null) } else setDrilledId(null) }, [narrow])
  // Keep focus inside the menu across mobile drill-in transitions so Escape still reaches it.
  useLayoutEffect(() => {
    const prev = prevDrilled.current
    prevDrilled.current = drilledId
    if (!narrow) return
    if (drilledId) rootRef.current?.querySelector('[data-mf-back]')?.focus()
    else if (prev) rowRefs.current.get(prev)?.focus()
  }, [drilledId, narrow])

  // Optional live server search across full cached aggregator lists (OpenRouter, Together, Fireworks, HF).
  const q = query.trim().toLowerCase()
  useEffect(() => {
    if (!onSearch || q.length < 2) { setRemote(null); setSearching(false); return }
    let gone = false
    setSearching(true)
    const id = setTimeout(() => {
      Promise.resolve(onSearch(query.trim()))
        .then((res) => { if (!gone) { setRemote(Array.isArray(res) ? res : []); setSearching(false) } })
        .catch(() => { if (!gone) { setRemote([]); setSearching(false) } })
    }, 150)
    return () => { gone = true; clearTimeout(id) }
  }, [q]) // eslint-disable-line react-hooks/exhaustive-deps

  // Close desktop flyout while typing in search.
  useEffect(() => { if (q) { clearTimers(); setActiveId(null) } }, [q])

  const allLocal = useMemo(() => groups.flatMap((g) => g.items.map((it) => ({ ...it, groupLabel: g.label, iconKind: g.iconKind, iconId: g.iconId }))), [groups])

  const filtered = useMemo(() => {
    if (!q) return []
    const tokens = q.split(/\s+/).filter(Boolean)
    const hit = (s) => tokens.every((tok) => s.includes(tok))
    const seen = new Set()
    const out = []
    for (const it of allLocal) {
      if (hit(it.search) && !seen.has(it.id)) { seen.add(it.id); out.push(it) }
    }
    if (remote?.length) {
      for (const r of remote) {
        if (!r?.id || seen.has(r.id)) continue
        seen.add(r.id)
        const route = r.route || String(r.id).split(':')[0] || 'other'
        const isSignIn = r.via === 'sign-in' || route === 'cli'
        const slug = String(r.id).includes(':') ? String(r.id).slice(String(r.id).indexOf(':') + 1) : r.id
        const prov = isSignIn ? t('Your sign-ins') : String(r.provider || route).replace(/, on this computer$/, '')
        out.push({
          id: r.id,
          label: r.label || slug,
          desc: isSignIn ? String(r.provider || '') : (r.label && r.label !== slug ? slug : ''),
          groupLabel: prov,
          iconKind: isSignIn || route === 'bridge' ? 'agent' : 'provider',
          iconId: isSignIn || route === 'bridge' ? 'chat' : route,
          checked: r.id === selectedId,
        })
      }
    }
    return out.slice(0, 60)
  }, [q, allLocal, remote, selectedId])

  const scheduleOpen = (gid) => {
    if (narrow) return
    clearTimers()
    if (activeId === gid) return
    const delay = activeId ? HOVER_SWITCH_MS : HOVER_OPEN_MS
    openTimer.current = setTimeout(() => { setActiveId(gid); openTimer.current = null }, delay)
  }
  const scheduleClose = () => {
    if (narrow) return
    if (openTimer.current) { clearTimeout(openTimer.current); openTimer.current = null }
    if (closeTimer.current) clearTimeout(closeTimer.current)
    closeTimer.current = setTimeout(() => { setActiveId(null); closeTimer.current = null }, HOVER_CLOSE_MS)
  }
  const keepOpen = () => {
    if (closeTimer.current) { clearTimeout(closeTimer.current); closeTimer.current = null }
  }
  const openAndFocus = (gid) => {
    clearTimers()
    setActiveId(gid)
    requestAnimationFrame(() => {
      const fly = document.querySelector(`.mf-flyout[data-mf-flyout="${CSS.escape(gid)}"]`)
      ;(fly?.querySelector('[data-mf-item][aria-checked="true"]:not(:disabled)') || fly?.querySelector('[data-mf-item]:not(:disabled)'))?.focus()
    })
  }
  const closeFlyout = (gid) => {
    clearTimers()
    setActiveId(null)
    if (gid) rowRefs.current.get(gid)?.focus()
  }

  const pick = (id) => {
    clearTimers()
    setActiveId(null)
    onSelect?.(id)
  }

  const activeGroup = !narrow && activeId ? groups.find((g) => g.id === activeId) : null
  const drilledGroup = narrow && drilledId ? groups.find((g) => g.id === drilledId) : null

  const renderModelRow = (it, showProvider = false) => {
    const checked = it.id === selectedId || it.checked
    return (
      <button
        type="button"
        key={it.id}
        data-mf-item=""
        data-mf-model={it.id}
        data-item={q || narrow ? '' : undefined}
        role="menuitemradio"
        aria-checked={checked}
        className={`mf-item ${checked ? 'on' : ''}`}
        disabled={disabled}
        onClick={() => pick(it.id)}
        title={it.desc ? `${it.label} (${it.desc})` : it.label}
      >
        <span className="mf-check">{checked && <Icon name="check" size={13} />}</span>
        <span className="mf-item-main">
          <span className="mf-item-name">{verb ? <><span className="muted mc-verb">{verb}</span> {it.label}</> : it.label}</span>
          {(showProvider ? it.groupLabel : it.desc) && (
            <span className={`mf-item-sub ${!showProvider && !/\s/.test(it.desc) ? 'id' : ''}`}>
              {showProvider ? [it.groupLabel, it.desc && it.desc !== it.groupLabel ? it.desc : ''].filter(Boolean).join(' · ') : it.desc}
            </span>
          )}
        </span>
      </button>
    )
  }

  return (
    <div
      ref={rootRef}
      className={`mf-root ${compact ? 'compact' : ''} ${narrow ? 'narrow' : ''}`}
      data-mf-root=""
      aria-label={ariaLabel}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && narrow && drilledId) {
          e.preventDefault(); e.stopPropagation()
          setDrilledId(null)
        }
      }}
    >
      <div className="mf-search">
        <Icon name="search" size={13} className="mf-search-ic" />
        <input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={searchPlaceholder || t('Search models…')}
          aria-label={t('Search models')}
          spellCheck={false}
          autoComplete="off"
          onKeyDown={(e) => {
            if (e.key === 'Escape' && query) { e.preventDefault(); e.stopPropagation(); setQuery('') }
            else if (e.key === 'ArrowDown') {
              const first = e.currentTarget.closest('[data-mf-root]')?.querySelector('[data-mf-item]:not(:disabled), [data-mf-group]:not(:disabled)')
              if (first) { e.preventDefault(); first.focus() }
            }
          }}
        />
        {query && (
          <button type="button" className="mf-clear" aria-label={t('Clear search')} onClick={() => { setQuery(''); searchRef.current?.focus() }}>
            <Icon name="x" size={11} />
          </button>
        )}
      </div>

      {q ? (
        <div className="mf-results" role="group" aria-label={t('Search results')}>
          {filtered.map((it) => renderModelRow(it, true))}
          {!filtered.length && (
            <p className="mf-empty muted small">{searching ? t('Searching models…') : t('No matching models')}</p>
          )}
        </div>
      ) : drilledGroup ? (
        <div className="mf-drill" role="group" aria-label={drilledGroup.label}>
          <button type="button" className="mf-back" data-mf-back="" onClick={() => setDrilledId(null)}>
            <Icon name="chevron" size={14} className="flip" />
            <GroupMark iconKind={drilledGroup.iconKind} iconId={drilledGroup.iconId} label={drilledGroup.label} size={18} />
            <span>{t('Back')} · {drilledGroup.label}</span>
          </button>
          <div className="mf-drill-list">
            {drilledGroup.items.map((it) => renderModelRow(it, false))}
          </div>
        </div>
      ) : (
        <>
          {header}
          <div className="mf-groups" role="group" aria-label={ariaLabel || t('Model providers')}>
            {groups.map((g) => {
              const isOpen = !narrow && activeId === g.id
              return (
                <button
                  type="button"
                  key={g.id}
                  ref={(el) => { if (el) rowRefs.current.set(g.id, el); else rowRefs.current.delete(g.id) }}
                  data-mf-group={g.id}
                  data-item=""
                  role="menuitem"
                  aria-haspopup="menu"
                  aria-expanded={narrow ? false : isOpen}
                  className={`mf-group ${isOpen ? 'open' : ''} ${g.hasChecked ? 'has-on' : ''}`}
                  onMouseEnter={() => scheduleOpen(g.id)}
                  onMouseLeave={scheduleClose}
                  onClick={() => (narrow ? setDrilledId(g.id) : openAndFocus(g.id))}
                  onKeyDown={(e) => {
                    if (!narrow && e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); openAndFocus(g.id) }
                    else if (!narrow && e.key === 'Escape' && activeId) { e.preventDefault(); e.stopPropagation(); closeFlyout(g.id) }
                  }}
                >
                  <GroupMark iconKind={g.iconKind} iconId={g.iconId} label={g.label} size={18} />
                  <span className="mf-group-name">
                    <span>{g.label}</span>
                    {g.hasChecked && <span className="mf-dot" aria-label={t('Current provider')} />}
                  </span>
                  <span className="mf-count">{g.items.length}</span>
                  <Icon name="chevron" size={12} className="mf-chev" />
                </button>
              )
            })}
          </div>
          {footer}
        </>
      )}

      {activeGroup && (
        <FlyoutSubmenu
          anchorEl={rowRefs.current.get(activeGroup.id)}
          groupId={activeGroup.id}
          label={activeGroup.label}
          iconKind={activeGroup.iconKind}
          iconId={activeGroup.iconId}
          count={activeGroup.items.length}
          onEnter={keepOpen}
          onLeave={scheduleClose}
          onBack={() => closeFlyout(activeGroup.id)}
        >
          {activeGroup.items.map((it) => renderModelRow(it, false))}
        </FlyoutSubmenu>
      )}
    </div>
  )
}

// Desktop hover/keyboard flyout for a handoff target agent: shows Default + its available models so
// clicking a model opens HandoffPanel prefilled with that agent and model.
export function HandoffFlyout({ target, anchorEl, labelFn, onPick, onEnter, onLeave, onBack }) {
  const [q, setQ] = useState('')
  const models = target?.models || []
  const labels = target?.modelLabels || null
  const showSearch = models.length > 8
  const query = q.trim().toLowerCase()
  const families = useMemo(
    () => (!query ? groupCliModels(target.kind, models, labels, '', labelFn) : null),
    [target.kind, models, labels, query, labelFn],
  )
  const filtered = useMemo(() => {
    if (!query) return models
    return models.filter((m) => `${labelFn(m, labels)} ${m}`.toLowerCase().includes(query))
  }, [models, labels, query, labelFn])

  const row = (m) => {
    const lbl = labelFn(m, labels)
    return (
      <button type="button" key={m} data-mf-item="" data-mf-ho-model={m} role="menuitem" className="mf-item" onClick={() => onPick(target, m)} title={lbl !== m ? `${lbl} (${m})` : lbl}>
        <span className="mf-check" />
        <span className="mf-item-main">
          <span className="mf-item-name">{lbl}</span>
          {lbl !== m && <span className="mf-item-sub id">{m}</span>}
        </span>
      </button>
    )
  }

  return (
    <FlyoutSubmenu
      anchorEl={anchorEl}
      groupId={`ho-${target.kind}`}
      label={t('{agent} models', { agent: target.label })}
      iconKind="agent"
      iconId={target.kind}
      count={models.length}
      className="mf-handoff"
      onEnter={onEnter}
      onLeave={onLeave}
      onBack={onBack}
    >
      {showSearch && (
        <div className="mf-search mf-sub-search">
          <Icon name="search" size={12} className="mf-search-ic" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('Filter models…')}
            aria-label={t('Filter {agent} models', { agent: target.label })}
            spellCheck={false}
            autoComplete="off"
          />
        </div>
      )}
      {!query && (
        <button type="button" data-mf-item="" data-mf-ho-model="" role="menuitem" className="mf-item" onClick={() => onPick(target, '')}>
          <span className="mf-check" />
          <span className="mf-item-main">
            <span className="mf-item-name">{t('Default')}</span>
            <span className="mf-item-sub">{t("{agent}'s own default", { agent: target.label })}</span>
          </span>
        </button>
      )}
      {families ? families.map((f) => (
        <div key={f.id} className="mf-sub-group">
          <div className="mf-sub-sec">{f.label}</div>
          {f.items.map((it) => row(it.id))}
        </div>
      )) : filtered.map(row)}
      {query && !filtered.length && <p className="mf-empty muted small">{t('No matching models')}</p>}
    </FlyoutSubmenu>
  )
}
