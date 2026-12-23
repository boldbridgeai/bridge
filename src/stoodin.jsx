// Another model wrote it than the one asked for, which couldn't: your own list's next, or one on this
// computer while offline (server/index.js replyFor, stoodIn on its answer). Said wherever what it wrote
// is shown, in one quiet line, so work that belongs to one account's model never goes to another unseen.
import { t } from './i18n/index.js'

export const stoodLine = (r) => (r?.stoodIn ? t('{by} wrote this, because {model} couldn\'t: {why}', r.stoodIn) : null)
export default function StoodIn({ r }) {
  const line = stoodLine(r)
  return line ? <p className="muted small stood-in" role="status">{line}</p> : null
}
