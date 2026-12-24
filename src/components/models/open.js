// Open Models (OpenModels.jsx), at one of its sections: 'here' (On this computer), 'fit' (Good for
// this computer), 'hub' (From Hugging Face), 'big' (Too big for this computer), or null for its top.
// From the sidebar, More on a phone, ⌘K, Settings › Agents & Models, the model picker's More open
// models, the first run and a link (?models=hub). model: one of its models to go to, by its id
// ("gemma-4-e4b" or "bridge:gemma-4-e4b"). Taken at once if it's open, else as it opens.
export const MODELS_VIEW = 'view:models'
let pending = null
export function openModels(section = null, { model = null } = {}) {
  pending = section || model ? { section, model: model ? String(model).replace(/^bridge:/, '') : null } : null
  window.dispatchEvent(new CustomEvent('bridge-open-agent', { detail: { paneId: MODELS_VIEW } }))
  window.dispatchEvent(new CustomEvent('bridge-models-at', { detail: pending }))
}
export const askedModels = () => pending
export const takeModels = () => { const s = pending; pending = null; return s }
