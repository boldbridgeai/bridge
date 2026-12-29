// A page we didn't write, shown in Bridge AI's (an agent's app, an HTML file, a PDF): it gets the
// keyboard when you click in it or Tab into it, and can't take it from what you're typing. In Safari,
// which can't refuse it that, one that keeps trying is closed instead (frameKeys.js).
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { keepKeys, NO_TAKING } from '../frameKeys.js'
import { t } from '../i18n/index.js'

export default function PageFrame({ allow = '', ...rest }) {
  const ref = useRef(null)
  const [st, setSt] = useState('shown') // stopped; again: opened again with its button, so the keyboard is its
  const [src, setSrc] = useState(rest.src)
  if (src !== rest.src) { setSrc(rest.src); if (st === 'stopped') setSt('shown') } // (another page)
  const stopped = st === 'stopped'
  useEffect(() => { if (!stopped) return keepKeys(ref.current, { stop: () => flushSync(() => setSt('stopped')), own: st === 'again' }) }, [stopped]) // eslint-disable-line react-hooks/exhaustive-deps
  if (stopped) {
    return (
      <div className="viewer-empty page-stopped" role="status">
        <p>{t('This page kept taking the keyboard from what you were typing, so it was closed.')}</p>
        <button type="button" className="btn small" onClick={() => setSt('again')}>{t('Open it again')}</button>
      </div>
    )
  }
  return <iframe ref={ref} allow={[allow, NO_TAKING].filter(Boolean).join('; ')} {...rest} />
}
