// Bundled model catalog (shared/model-catalog.json) and strict schema validation for daily
// refreshes (server/livemodels.js) and the nightly sync script (scripts/sync-models.mjs).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const CATALOG_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'model-catalog.json')
const AS_OF_RE = /^\d{4}-\d{2}$/
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const ID_RE = /^[A-Za-z0-9][\w.:/@[\]-]{0,120}$/

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const isNonEmptyStr = (v) => typeof v === 'string' && v.trim().length > 0

export function validateCatalog(c) {
  const errors = []
  if (!isPlainObject(c)) return { ok: false, errors: ['catalog must be a JSON object'] }
  if (!isNonEmptyStr(c.asOf) || !AS_OF_RE.test(c.asOf)) errors.push('asOf must be YYYY-MM')

  if (!isPlainObject(c.names)) errors.push('names must be an object')
  else {
    for (const [k, v] of Object.entries(c.names)) {
      if (!ID_RE.test(k) || !isNonEmptyStr(v) || v.length > 100) errors.push(`names.${k} is invalid`)
    }
  }

  if (!isPlainObject(c.retired)) errors.push('retired must be an object')
  else {
    for (const [route, map] of Object.entries(c.retired)) {
      if (!isPlainObject(map)) { errors.push(`retired.${route} must be an object`); continue }
      for (const [model, date] of Object.entries(map)) {
        if (!ID_RE.test(model) || !isNonEmptyStr(date) || !DAY_RE.test(date)) errors.push(`retired.${route}.${model} must be YYYY-MM-DD`)
      }
    }
  }

  // successors (optional): what a retired model's picks move to, by tier (a mini's to the current
  // mini), route -> { retired model: current model }. Without one, a retired model's picks move to
  // its provider's default.
  if (c.successors !== undefined) {
    if (!isPlainObject(c.successors)) errors.push('successors must be an object')
    else {
      for (const [route, map] of Object.entries(c.successors)) {
        if (!isPlainObject(map)) { errors.push(`successors.${route} must be an object`); continue }
        for (const [model, next] of Object.entries(map)) {
          if (!ID_RE.test(model) || !isNonEmptyStr(next) || !ID_RE.test(next) || next === model) errors.push(`successors.${route}.${model} must name another model`)
        }
      }
    }
  }

  if (!isPlainObject(c.defaults)) errors.push('defaults must be an object')
  else {
    for (const [route, d] of Object.entries(c.defaults)) {
      if (!isPlainObject(d)) { errors.push(`defaults.${route} must be an object`); continue }
      if (d.model !== undefined && (!isNonEmptyStr(d.model) || !ID_RE.test(d.model))) errors.push(`defaults.${route}.model is invalid`)
      for (const field of ['also', 'fallback', 'fixed']) {
        if (d[field] !== undefined && (!Array.isArray(d[field]) || !d[field].every((x) => isNonEmptyStr(x) && ID_RE.test(x)))) {
          errors.push(`defaults.${route}.${field} must be an array of model ids`)
        }
      }
      if (d.models !== undefined && (!Array.isArray(d.models) || !d.models.every((pair) => Array.isArray(pair) && pair.length === 2 && isNonEmptyStr(pair[0]) && isNonEmptyStr(pair[1])))) {
        errors.push(`defaults.${route}.models must be an array of [id, label] pairs`)
      }
    }
  }

  if (!isPlainObject(c.prices)) errors.push('prices must be an object')
  else {
    for (const [route, map] of Object.entries(c.prices)) {
      if (!isPlainObject(map)) { errors.push(`prices.${route} must be an object`); continue }
      for (const [model, triple] of Object.entries(map)) {
        if (!ID_RE.test(model) || !Array.isArray(triple) || triple.length !== 3 || !triple.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)) {
          errors.push(`prices.${route}.${model} must be [in, out, cached] non-negative numbers`)
        }
      }
    }
  }

  if (!isPlainObject(c.speech)) errors.push('speech must be an object')
  else {
    for (const [svc, s] of Object.entries(c.speech)) {
      if (!isPlainObject(s) || !Array.isArray(s.models) || !s.models.every((x) => isNonEmptyStr(x) && ID_RE.test(x))) {
        errors.push(`speech.${svc}.models must be an array of model ids`)
      }
      if (s?.price !== undefined && (!isPlainObject(s.price) || !Object.values(s.price).every((v) => isNonEmptyStr(v)))) {
        errors.push(`speech.${svc}.price must map model ids to strings`)
      }
    }
  }

  if (!isPlainObject(c.cliFallbacks)) errors.push('cliFallbacks must be an object')
  else {
    for (const [kind, list] of Object.entries(c.cliFallbacks)) {
      if (!Array.isArray(list)) { errors.push(`cliFallbacks.${kind} must be an array`); continue }
      for (const item of list) {
        const ok = (isNonEmptyStr(item) && ID_RE.test(item))
          || (Array.isArray(item) && item.length === 2 && isNonEmptyStr(item[0]) && ID_RE.test(item[0]) && isNonEmptyStr(item[1]))
        if (!ok) errors.push(`cliFallbacks.${kind} contains invalid entry`)
      }
    }
  }

  return { ok: errors.length === 0, errors }
}

const raw = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'))
export const BUNDLED_CATALOG = raw

// Mutable active copy updated in place when a validated daily catalog overlay loads.
const active = structuredClone(raw)
const listeners = new Set()

export const catalog = () => active
export const onCatalogChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn) }

// Merge a validated remote catalog over the bundled one (additive on names/retired/successors/prices
// so an older client never drops a known entry, replacing asOf/defaults/speech/cliFallbacks cleanly).
export function applyCatalog(next) {
  const check = validateCatalog(next)
  if (!check.ok) return check
  active.asOf = next.asOf
  Object.assign(active.names, next.names)
  for (const [route, map] of Object.entries(next.retired)) {
    active.retired[route] = { ...(active.retired[route] || {}), ...map }
  }
  active.successors ||= {}
  for (const [route, map] of Object.entries(next.successors || {})) {
    active.successors[route] = { ...(active.successors[route] || {}), ...map }
  }
  for (const [route, d] of Object.entries(next.defaults)) active.defaults[route] = structuredClone(d)
  for (const [route, map] of Object.entries(next.prices)) {
    active.prices[route] = { ...(active.prices[route] || {}), ...map }
  }
  for (const [svc, s] of Object.entries(next.speech)) active.speech[svc] = structuredClone(s)
  for (const [kind, list] of Object.entries(next.cliFallbacks)) active.cliFallbacks[kind] = structuredClone(list)
  for (const fn of listeners) { try { fn(active) } catch { /* listener error */ } }
  return { ok: true, errors: [] }
}
