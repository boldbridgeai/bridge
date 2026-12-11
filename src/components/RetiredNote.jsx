import Icon from './Icon.jsx'
import { t, locale } from '../i18n/index.js'

// A model picked here that its provider has retired (server/chatmodels.js retiredOf, in /api/chat/
// models' and /api/router's retired): said once, where it's picked, with what answers in its place.
// r: { label, since, how, instead, insteadLabel, provider }. "gpt-5-mini was retired on 11 Dec; using
// GPT-6.1 Terra." With nothing to use instead, it says to pick another (the list beside it is the
// current one).
const dayOf = (d) => {
  const at = new Date(`${d}T12:00:00`)
  return at.toLocaleDateString(locale() || 'en-GB', { day: 'numeric', month: 'short', ...(at.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })
}
export function retiredText(r) {
  if (!r) return ''
  const was = r.how === 'refused' ? t('{provider} no longer serves {model}', { provider: r.provider, model: r.label })
    : r.since ? t('{model} was retired on {day}', { model: r.label, day: dayOf(r.since) }) : t('{model} was retired', { model: r.label })
  return r.instead ? t('{was}; using {model}.', { was, model: r.insteadLabel }) : t('{was}, and {provider} has no current model here to use instead: pick another.', { was, provider: r.provider })
}
// The option a retired pick keeps in its list, so the list shows what's saved: "gpt-5-mini (retired)".
export const retiredOption = (r) => t('{model} (retired)', { model: r.label })

export default function RetiredNote({ r, className = '' }) {
  if (!r) return null
  return <p className={`st-note ${className}`.trim()} data-retired-note={r.id}><Icon name="info" size={13} /> <span>{retiredText(r)}</span></p>
}
