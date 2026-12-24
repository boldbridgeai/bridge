// More open models: Open Models (src/components/models/), the page with the models this computer can
// run and Hugging Face's; until it's in this build, the models here in Settings › Model Providers.
import { openSettings } from '../SignIn.jsx'

const found = import.meta.glob('../models/open.js', { eager: true })
const open = Object.values(found)[0]?.openModels
export const openModels = (...a) => (open ? open(...a) : openSettings('providers-local'))
