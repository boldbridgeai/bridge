// The companion (?remote=companion, desktop/remote.js): over each display of this computer while an
// agent has its screen (@screen, Screen Pilot), see-through, every click going through it, and left
// out of every picture taken of the screen, so the agent never sees it. Where the agent's own pointer
// is, a small tile with what it's doing (Connecting…, Working, Listening, Waiting for you, Done) and
// what it says; the drawings it made for you (rect, circle, line, arrow, label); and a countdown
// before a step you can cancel, at the control it's about. Cancel and Stop are on the badge at the
// top of the screen (it can be clicked), and Esc twice stops it from anywhere.
// What it shows comes from the server (remote.js companion list), through the app: { list, display }.
import { useEffect, useState } from 'react'
import Icon from '../Icon.jsx'
import { t } from '../../i18n/index.js'
import * as agentSay from '../screenWords.js'
import './remote.css'

const COLORS = { red: '#e5484d', orange: '#f76b15', yellow: '#e2a336', green: '#30a46c', blue: '#3e63dd', purple: '#8e4ec6', pink: '#d6409f', white: '#ffffff', black: '#1c2024', gray: '#8b8d98' }
const colorOf = (c) => COLORS[c] || (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : COLORS.red)

function useTick(on) {
  const [, set] = useState(0)
  useEffect(() => { if (!on) return undefined; const tm = setInterval(() => set((n) => n + 1), 200); return () => clearInterval(tm) }, [on])
}

// One drawing, in this display's own points.
function Ink({ ink, at }) {
  const c = colorOf(ink.color)
  const p = ink.pts.map(at)
  if (ink.shape === 'label') return <div className="cp-label" style={{ left: p[0].x, top: p[0].y, borderColor: c }}><i style={{ background: c }} />{ink.text}</div>
  const svg = (child) => <svg className="cp-ink" aria-hidden="true">{child}</svg>
  if (ink.shape === 'rect' && p[1]) return svg(<rect x={Math.min(p[0].x, p[1].x)} y={Math.min(p[0].y, p[1].y)} width={Math.abs(p[1].x - p[0].x)} height={Math.abs(p[1].y - p[0].y)} rx="6" stroke={c} />)
  if (ink.shape === 'circle') return svg(<circle cx={p[0].x} cy={p[0].y} r={ink.r || 40} stroke={c} />)
  if ((ink.shape === 'line' || ink.shape === 'arrow') && p[1]) {
    const a = Math.atan2(p[1].y - p[0].y, p[1].x - p[0].x)
    const head = (d) => `${p[1].x - 14 * Math.cos(a + d)},${p[1].y - 14 * Math.sin(a + d)}`
    return svg(<g stroke={c}><line x1={p[0].x} y1={p[0].y} x2={p[1].x} y2={p[1].y} />{ink.shape === 'arrow' && <polyline points={`${head(0.45)} ${p[1].x},${p[1].y} ${head(-0.45)}`} />}</g>)
  }
  return null
}

export default function Companion() {
  const [m, setM] = useState({ list: [], display: null })
  useEffect(() => {
    document.documentElement.classList.add('is-companion')
    document.title = 'Bridge AI companion'
    return window.bridgeApp?.remote?.onCompanion?.((x) => setM({ list: Array.isArray(x?.list) ? x.list : [], display: x?.display || null })) || undefined
  }, [])
  const d = m.display
  useTick(m.list.some((x) => x.countdown))
  if (!d) return null
  // A desktop point in this window (its display's), or null when it's on another display.
  const here = (p) => (p && p.x >= d.x && p.y >= d.y && p.x < d.x + d.width && p.y < d.y + d.height ? { x: p.x - d.x, y: p.y - d.y } : null)
  const at = (p) => ({ x: p.x - d.x, y: p.y - d.y })
  return (
    <main className="cp-root" aria-hidden="true">
      {m.list.map((a) => {
        const p = here(a.at)
        // (No pointer yet, or on another display: the tile at the top of the one it works on.)
        const onIt = a.display && here({ x: a.display.x + a.display.width / 2, y: a.display.y + 10 })
        const tile = p ? { x: p.x > d.width - 400 ? p.x - 380 : p.x + 14, y: p.y > d.height - 140 ? p.y - 120 : p.y + 18 } : !a.at && onIt ? { x: d.width / 2 - 90, y: 96 } : null
        const cd = a.countdown
        const cdAt = cd ? here(cd.at) : null
        const left = cd ? Math.max(0, cd.until - Date.now()) : 0
        return (
          <div key={a.id} className={`cp-agent${a.leaving ? ' leaving' : ''}`}>
            {(a.ink || []).filter((x) => x.pts?.length && x.pts.every((q) => here(q))).map((x, i) => <Ink key={`${x.id || 'ink'}-${i}`} ink={x} at={at} />)}
            {cd && cdAt && (
              <div className={`cp-count${cdAt.x > d.width - 400 ? ' flip' : ''}`} style={{ left: cdAt.x, top: cdAt.y }}>
                <svg viewBox="0 0 44 44" className="cp-ring"><circle cx="22" cy="22" r="19" /><circle cx="22" cy="22" r="19" className="left" style={{ strokeDashoffset: 119.4 * (1 - left / Math.max(1, cd.until - (cd.from || cd.until - 3000))) }} /></svg>
                <div className="cp-count-text">
                  <b>{agentSay.aboutTo(cd.text, Math.ceil(left / 1000))}</b>
                  <span>{t('Cancel on the bar at the top of the screen, or press Esc twice.')}</span>
                </div>
              </div>
            )}
            {tile && (
              <div className={`cp-tile s-${a.state || 'working'}`} style={{ left: tile.x, top: tile.y }}>
                <span className="cp-glyph"><Icon name={a.state === 'done' ? 'check' : 'wand'} size={14} /></span>
                <span className="cp-pill"><i className="cp-dot" />{agentSay.stateWord(a.state)}<span className="cp-who">{a.name}</span></span>
                {a.caption && <p className="cp-caption">{a.caption}</p>}
              </div>
            )}
          </div>
        )
      })}
    </main>
  )
}
