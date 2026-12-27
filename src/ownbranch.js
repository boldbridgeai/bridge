// Why an agent can't have a branch of its own in a folder, as the computer found it (GET /api/repo:
// noBranch), to say where the choice would be; null when it can, or the folder isn't known yet.
import { useEffect, useRef } from 'react'
import { t } from './i18n/index.js'

export function noBranchWhy(r) {
  if (!r?.noBranch) return null
  if (r.noBranch === 'commit') return t('{repo} has no commits yet, and a branch starts from one. After its first commit, an agent there can have its own.', { repo: r.name })
  if (r.noBranch === 'git') return t("This folder isn't a git repository, so it has no branches.")
  return r.why || t("Git can't make a branch here.")
}

// While it can't (blocked): looked at again each time you're back in this window, as it's put right
// somewhere else (a first commit, in a terminal).
export function useLookAgain(blocked, again) {
  const now = useRef(again)
  now.current = again
  useEffect(() => {
    if (!blocked) return undefined
    const on = () => { if (document.visibilityState === 'visible') now.current() }
    window.addEventListener('focus', on)
    document.addEventListener('visibilitychange', on)
    return () => { window.removeEventListener('focus', on); document.removeEventListener('visibilitychange', on) }
  }, [blocked])
}
