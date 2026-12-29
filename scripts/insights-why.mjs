#!/usr/bin/env node
// Why Insights says what it says: each of its rules, whether it found something and, when it didn't, how
// far off it was, from the last look Bridge AI kept (insights/findings.json). Numbers only: nothing you or
// an agent said, no names of projects, files, people or meetings. Then the last report, if one was written:
// how much was read for it, how many points each part has, and how many were left out, and for what.
//
//   node scripts/insights-why.mjs [data folder]    (~/.bridge-ai, or BRIDGE_HOME)
//
// Open Insights once first, so there's a look from now. Read only.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = path.resolve(process.argv[2] || process.env.BRIDGE_HOME || path.join(os.homedir(), '.bridge-ai'))
let j
try { j = JSON.parse(fs.readFileSync(path.join(dir, 'insights', 'findings.json'), 'utf8')) } catch (e) {
  console.error(e.code === 'ENOENT' ? `Nothing has been looked for yet in ${dir}: open Insights in Bridge AI once, then run this again.` : `What Insights found in ${dir} can't be read (${e.code || 'not its format'}).`)
  process.exit(1)
}
const b = j.basis || {}
const n = (x) => (Number.isFinite(x) ? String(x) : '-')
console.log(`Looked ${new Date(j.at).toLocaleString()}, at ${b.from} to ${b.to}`)
console.log(`  ${n(b.sessions)} conversations on ${n(b.days)} days, ${n(b.hours)} hours of agents at work`)
console.log(`  ${b.meetings == null ? 'Meeting Insights is off' : `${n(b.meetings)} meetings, ${n(b.met)} hours`}; the record of your time is ${b.words ? 'on' : 'off'}; opens on ${b.opens === 'meetings' ? 'Meetings' : 'Overview'}`)
const TABS = [['work', 'Overview'], ['meetings', 'Meetings'], ['usage', 'Usage']]
// (Only what's a rule's id and its reason, whatever else the file has.)
const ID = /^[a-z]{3,12}$/
for (const [tab, name] of TABS) {
  const of = (j.why || []).filter((w) => w.tab === tab && ID.test(w.id))
  console.log(`\n${name}`)
  for (const w of of) console.log(`  ${w.fired ? 'said    ' : 'nothing '} ${w.id.padEnd(10)} ${w.fired ? '' : w.why || ''}`.trimEnd())
}
let r = null
try { r = JSON.parse(fs.readFileSync(path.join(dir, 'insights', 'story.json'), 'utf8')) } catch {}
if (r?.at) {
  const sum = (x) => Object.entries(x && typeof x === 'object' ? x : {}).filter(([k, v]) => /^[a-z ]{3,16}$/.test(k) && Number.isFinite(v)).sort((a, z) => z[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ')
  const u = (x) => `${n(x?.in)} tokens in, ${n(x?.out)} out, ${n(x?.n)} requests`
  console.log(`\nReport written ${new Date(r.at).toLocaleString()}, from ${n(r.n?.read)} conversations`)
  console.log(`  notes      ${u(r.used?.reader)}`)
  console.log(`  report     ${u(r.used?.writer)}`)
  console.log(`  parts      ${['areas', 'well', 'wrong', 'rules', 'tries', 'prompts'].map((k) => `${k} ${n(r[k]?.length)}`).join(', ')}`)
  console.log(`  left out   ${sum(r.dropped) || 'nothing'}`)
}
