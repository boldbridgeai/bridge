import { usePersisted } from '../layout.jsx'

// Which account's side of your work Overview is on (server/sides.js), when some of your spaces stay on an
// account of their own: picked in the report's header, and kept on this device. Everything Overview asks
// for says it (on). Not picked yet, or not there any more: the one the server answers with.
export const useSide = () => usePersisted('cc-insights-side', '')
export const on = (path, side) => (side ? `${path}${path.includes('?') ? '&' : '?'}side=${encodeURIComponent(side)}` : path)
