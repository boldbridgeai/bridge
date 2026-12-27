// What an agent is called in every list (shared/agentname.js), in the app's language.
import { agentName as named, ownTitle } from '../shared/agentname.js'
import { t } from './i18n/index.js'

export { ownTitle }
export const agentName = (a) => named(a, t('Agent'))
