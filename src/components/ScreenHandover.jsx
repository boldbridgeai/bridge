// What's left of the hand-over to a helper app (versions before 3.28.0): nothing to say. Screen
// Recording, Accessibility and Input Monitoring are Bridge AI's own now, one row each in the
// Permissions panel (PermissionsPanel.jsx, PermissionFix.jsx), and Bridge AI never turns them off
// (desktop/owngrants.js). These names stay for the callers that still import them (ScreenPilot.jsx
// HandoverStates), and say nothing.
import { t } from '../i18n/index.js'

export const HANDED = { screen: 'Screen Recording', accessibility: 'Accessibility', listen: 'Input Monitoring' }
export const kindsIn = (v) => (Array.isArray(v) ? v.filter((k) => HANDED[k]) : [])
export const named = (ks) => ks.map((k) => t(HANDED[k])).join(', ')

export function useScreenHandover() { return null }

const NONE = { pending: [], instead: [], lost: [], taken: [], tied: [], trouble: null, insteadOnly: [], lostOnly: [], managed: [], ask: [], down: false, behind: false, place: null, bad: false, guide: null, asking: false }
export function handoverOf() { return { ...NONE } }
export const statesToSay = () => false
export function HandoverStates() { return null }
export function HelperPlace() { return null }
