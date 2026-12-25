// The model picker in a page (src/components/picker): opening it, what's in it, and picking.
import { until } from './harness.mjs'

// A field a model is picked in (ModelSelect.jsx): the id it's on, its words, and picking another.
export const fieldValue = (field) => field.getAttribute('data-value').catch(() => null)
export async function openPicker(p, button) {
  const mp = p.locator('.mpk')
  // (Opened already, its panel still loading: a second press would close it.)
  if (!(await mp.count()) && (await button.getAttribute('aria-expanded')) !== 'true') await button.click()
  await mp.waitFor({ timeout: 8000 })
  return mp
}
// Every row listed: { id, name, sub, on, off }.
export const pickerRows = (p) => p.locator('.mpk .mpk-item').evaluateAll((els) => els.map((e) => ({
  id: e.dataset.model, source: e.dataset.source, name: e.querySelector('.mpk-name')?.innerText.trim(), sub: e.querySelector('.mpk-sub')?.innerText.trim() || '',
  note: e.querySelector('.mpk-note')?.innerText.trim() || '', on: e.getAttribute('aria-selected') === 'true', off: e.disabled,
})))
export async function pickModel(p, button, id, { search = null } = {}) {
  const mp = await openPicker(p, button)
  if (search != null) await mp.locator('.mpk-search input').fill(search)
  const item = mp.locator(`.mpk-item[data-model="${id}"]`).first()
  await item.waitFor({ timeout: 8000 })
  await item.click()
  await until(async () => !(await mp.count()), 4000, 50)
}
// The icons down its side: { key, name, dim, on }; and going to one by its name (or its key).
export const pickerSides = (p) => p.locator('.mpk .mpk-tab').evaluateAll((els) => els.map((e) => ({ key: e.dataset.key, name: e.getAttribute('aria-label'), dim: e.classList.contains('dim'), on: e.getAttribute('aria-selected') === 'true', letter: e.querySelector('.mpk-letter')?.innerText || '' })))
export async function pickerSide(p, name) {
  const tab = typeof name === 'string' ? p.locator(`.mpk .mpk-tab[data-key="${name}"], .mpk .mpk-tab[aria-label="${name}"]`) : p.locator('.mpk').getByRole('tab', { name })
  await tab.first().click()
  await until(async () => (await tab.first().getAttribute('aria-selected')) === 'true', 4000, 50)
}
// The levels of a row under the models ('Effort', 'Speed', 'Run with'): the ids, the one it's on marked +.
export const pickerLevels = (p, name = 'Effort') => p.locator(`.mpk .mc-levels[aria-label="${name}"] [data-level]`).evaluateAll((els) => els.map((e) => `${e.dataset.level}${e.getAttribute('aria-checked') === 'true' ? '+' : ''}`))
