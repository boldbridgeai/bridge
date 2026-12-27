import { chatModelName, chatRows } from '../../models.js'
import { t } from '../../i18n/index.js'

// What Computer Use can see your screen with (/api/screen-pilot/models), for its box and its setting:
// your agents signed in (each by its icon), then your models that see pictures, a provider at a time.
export const cuModelName = (m) => (m.via === 'agent' ? t('{agent}, your sign-in', { agent: m.label }) : chatModelName(m))
export function cuModelRows(models) {
  const agents = models.filter((m) => m.via === 'agent').map((m) => ({ id: m.id, ids: [m.id], name: m.label, mark: { kind: m.kind || String(m.id).split(':').pop() }, group: { id: 'agents', label: t('Your sign-ins') }, search: m.label.toLowerCase() }))
  return [...agents, ...chatRows(models.filter((m) => m.via !== 'agent')).map((r) => { const m = models.find((x) => x.id === r.id); return m?.endpoint ? { ...r, note: m.endpoint.host } : r })]
}
