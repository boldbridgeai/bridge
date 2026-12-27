// How fast a model on this computer writes, in words: on Open Models and in the model picker.
import { t } from '../../i18n/index.js'

export const speedSaid = (w) => (!w ? null : w.high <= 1 ? t('about a word a second') : w.measured ? t('{n} words a second here', { n: w.low }) : w.low === w.high ? t('about {n} words a second', { n: w.low }) : t('about {low} to {high} words a second', { low: w.low, high: w.high }))
// In the picker, a few words: that it's tight or slow here, or else its speed (server/llm.js hereFor).
export const hereSaid = (h) => (!h ? null : h.tight ? t('Tight') : h.slow ? t('Slow') : speedSaid(h.words))
