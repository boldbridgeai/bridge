// Insights' report (Insights › Overview): what the last 30 days with agents came to, written to the person
// by the model they chose. It's kept in insights/story.json with everything it cites (cites: a conversation
// or a meeting by its id, with what the page needs to open it) and the findings it leans on (f, findings.js),
// so it reads the same a week on. With none written, the page fills the same sections from the findings
// alone (src/components/insights/report.js).
import fs from 'node:fs'
import { dataFile } from './paths.js'
import * as insights from './insights.js'

const V = 1
const KEPT = () => dataFile('insights', 'story.json')
export function kept() {
  try { const r = JSON.parse(fs.readFileSync(KEPT(), 'utf8')); return r?.v === V && r.at ? r : null } catch { return null }
}
// What writing one would take, said before the first: the conversations worth reading (over a minute, and
// more than one message from you), and who would.
export async function view() {
  const [{ sessions }, writers] = await Promise.all([insights.scan({ last: true }), insights.writers()])
  const reads = sessions.filter((s) => s.active >= 60000 && s.you >= 2)
  return { report: kept(), plan: writers.length && reads.length ? { by: writers[0].label, tokens: Math.round((reads.length * 600 + 12000) / 1000) * 1000 } : null }
}
