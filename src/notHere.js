import { AGENT_LABEL } from './components/settings/providerCatalog.js'
import { t } from './i18n/index.js'

// (An agent's name before the ones here are known, or when it isn't one of them.)
const named = (kind) => AGENT_LABEL[kind] || kind
// Start pressed before the agents here were known, for one that isn't: said, and it waits for you
// (Home's box and New Agent).
export const notHere = (kind) => t('{name} isn\'t installed on this computer, so nothing was started. Check the agent picked now, then start.', { name: named(kind) })
