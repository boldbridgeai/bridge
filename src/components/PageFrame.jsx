// A page we didn't write, shown in Bridge AI's (an agent's app, an HTML file, a PDF): it gets the
// keyboard when you click in it or Tab into it, and can't take it from what you're typing (frameKeys.js).
import { useEffect, useRef } from 'react'
import { keepKeys, NO_TAKING } from '../frameKeys.js'

export default function PageFrame({ allow = '', ...rest }) {
  const ref = useRef(null)
  useEffect(() => keepKeys(ref.current), [])
  return <iframe ref={ref} allow={[allow, NO_TAKING].filter(Boolean).join('; ')} {...rest} />
}
