import { t, locale } from '../../i18n/index.js'
import { fmtTokens } from '../Usage.jsx'
import { time } from './charts.jsx'
import { num, shortDay } from './week.js'

// The findings (server/findings.js) in words: what each says, why, and its buttons: act, the one it's
// for, and also, one more beside it. What a button does is Findings.jsx's (does). Only what happened: no
// cause the numbers can't show, nothing about how you're doing.
const pct = (x) => Math.round(x * 100)
const tokens = (n) => fmtTokens(n).replace(/\.0+(?=[KMB])/, '').replace(/\.\d(?=K)/, '')
const strip = (s) => s.replace(/[.!]+$/, '')
const daysAgo = (n) => (n === 0 ? t('today') : n === 1 ? t('yesterday') : t('{n} days ago', { n }))
const midnight = (t0) => { const d = new Date(t0); d.setHours(0, 0, 0, 0); return d.getTime() }
const since = (at) => Math.round((midnight(Date.now()) - midnight(Date.parse(at))) / 864e5)
const first = (who) => who.split(/\s+/)[0]
export const listed = (xs) => { try { return new Intl.ListFormat(locale(), { type: 'conjunction' }).format(xs) } catch { return xs.join(', ') } }

// Where a rule goes, and who has it from then on. (A project's memory is given to agents started in
// Bridge AI, and About You only while it's shared with them: findings.js goes.)
const reaches = (f) => (f.where ? t('As a rule in {project}\'s memory, every agent you start there in Bridge AI has it from the beginning.', { project: f.where.name })
  : f.places ? t('As a rule in the memory of {projects}, every agent you start there in Bridge AI has it from the beginning.', { projects: listed(f.places.map((p) => p.name)) })
    : t('In About You, every agent you start in Bridge AI has it from the beginning.'))
const hand = () => ({ does: 'hand', label: t('Hand It to an Agent…'), icon: 'agent-plus' })
const write = (who) => ({ does: 'write', label: t('Write to {who}…', { who: first(who) }), icon: 'mail' })

const SAY = {
  told: (f) => ({
    title: t('You\'ve told {n} agents the same thing: “{text}”', { n: f.n, text: strip(f.text) }),
    why: `${t('A new agent never hears what you told the last one.')} ${reaches(f)}`,
    act: { does: 'rule', label: t('Save as a Rule…'), icon: 'book' },
  }),
  asked: (f) => ({
    title: f.same === f.n ? t('{n} agents stopped to ask you “{q}” and you said {a} every time.', { n: f.n, q: f.q, a: f.a }) : t('{n} agents stopped to ask you “{q}” and you said {a} {same} times.', { n: f.n, q: f.q, a: f.a, same: f.same }),
    why: t('They stood still for {time} waiting to hear it. A rule tells the next ones before they ask.', { time: time(f.ms) }),
    act: { does: 'rule', label: t('Answer It for Good…'), icon: 'check' },
  }),
  clash: (f) => ({
    title: t('Your agents keep running into each other in one file: {file}', { file: f.file }),
    why: [
      f.ms < 5 * 60000 ? t('{n} of the {all} merge conflicts in {project} were in it, from {agents} different agents.', { n: f.n, all: f.n + f.rest, project: f.where.name, agents: f.agents })
        : t('{n} of the {all} merge conflicts in {project} were in it, and {agents} agents spent {time} getting past them.', { n: f.n, all: f.n + f.rest, project: f.where.name, agents: f.agents, time: time(f.ms) }),
      f.how === 'made' ? t('A tool makes that file, so it can be made again instead of merged by hand.')
        : f.how === 'other' ? t('Kept another way, a small file for each change for instance, two agents would rarely need the same one.')
          : t('Split into smaller files, two agents would rarely need the same one.'),
    ].join(' '),
    act: f.how === 'made' ? { does: 'agent', label: t('Ask an Agent to Settle It…'), icon: 'wand', cwd: f.where.dir,
      ask: t('Agents in this project keep getting merge conflicts in {file}: {n} in the last 30 days. A tool makes that file, so a conflict in it can be settled by making it again. Find out which command makes it, and propose how every agent here does that by itself, for instance a line in the project\'s instructions or a merge driver. Show me before you change anything.', { file: f.file, n: f.n }) }
    : f.how === 'other' ? { does: 'agent', label: t('Ask an Agent for a Better Way…'), icon: 'split', cwd: f.where.dir,
      ask: t('Agents in this project keep getting merge conflicts in {file}: {n} in the last 30 days. Read it and how it\'s used, and propose how to keep what\'s in it so several agents can add to it at once without conflicts, for instance a small file for each change, put together when it\'s needed. Show me before you change anything.', { file: f.file, n: f.n }) }
    : { does: 'agent', label: t('Ask an Agent to Split It…'), icon: 'split', cwd: f.where.dir,
      ask: t('Split {file} into smaller files, so several agents can work in this project at once without conflicts. {n} merge conflicts in the last 30 days were in it. Read it first and propose where to cut before you change anything; keep what it does the same, and move one part at a time.', { file: f.file, n: f.n }) },
  }),
  wall: (f) => ({
    title: t('{n} agents hit the same error, the last one {when}.', { n: f.n, when: daysAgo(since(f.from[0].at)) }),
    why: t('It came up on {days} different days, so it isn\'t about what one of them was doing. Put right once, the next agent won\'t lose time to it.', { days: f.days }),
    act: { does: 'agent', label: t('Put It Right…'), icon: 'wand', cwd: f.where?.dir,
      ask: t('Agents on this computer keep running into this error: "{line}" ({n} conversations in the last 30 days). Find out why it happens here and tell me how to put it right for good. Say what you would change before you change anything outside this project.', { line: f.line, n: f.n }) },
  }),
  long: (f) => ({
    title: f.n === 1 ? t('One long conversation used {pct}% of your tokens: every reply reads all of it again.', { pct: pct(f.share) }) : t('{n} long conversations used {pct}% of your tokens: every reply reads the whole thing again.', { n: f.n, pct: pct(f.share) }),
    why: `${t('In these that came to {each} tokens a reply, against {other} in your other {rest}.', { each: tokens(f.each), other: tokens(f.other), rest: f.rest })}${f.open ? ` ${f.open === 1 ? t('One of them is still going.') : t('{n} of them are still going.', { n: f.open })}` : ''}`,
    act: { does: 'agent', label: t('Carry On in a New One…'), icon: 'agent-plus', cwd: f.one.dir,
      ask: t('Carry on from an earlier conversation that has grown too long. It began with: "{name}". Read the project\'s notes and recent commits to see where it got to, tell me in a few lines what is done and what is left, and wait for me to say what is next.', { name: f.one.name }) },
  }),
  room: (f) => ({
    title: t('{out} was stopped by its limit for {time}. {free} never hit one.', { out: f.out.name, free: f.free.name, time: time(f.ms) }),
    why: [
      f.usual ? t('That was {n} times in 30 days. Your agents worked {during} in those hours; at the same hours of other weekdays and weekends, it\'s about {usual}.', { n: f.times, during: time(f.during), usual: time(f.usual) }) : t('That was {n} times in 30 days.', { n: f.times }),
      t('Bridge AI can move the work over by itself when a limit stops it.'),
    ].join(' '),
    act: { does: 'handoff', label: t('Set Up the Handoff'), icon: 'repeat' },
  }),
  start: (f) => ({
    title: f.which ? t('In {project}, {agent} has read {n} tokens before you type a word.', { project: f.where.name, agent: f.which, n: tokens(f.at) }) : t('In {project}, an agent has read {n} tokens before you type a word.', { project: f.where.name, n: tokens(f.at) }),
    why: t('Your other projects start at {other}. It\'s the instructions, memory and tools loaded there, and it\'s read again for every reply: {pct}% of what an average one reads.', { other: tokens(f.other), pct: pct(f.share) }),
    act: { does: 'agent', label: t('Ask an Agent to Trim It…'), icon: 'scissors', cwd: f.where.dir,
      ask: t('Every conversation in this project starts with about {n} tokens loaded before I type anything. Find what it is: the instruction files, what they include, memory, and the tools and servers set up here. List each with its size, say which I could shorten or leave out and what would be lost, and wait for me before you change anything.', { n: tokens(f.at) }) },
  }),
  overnight: (f) => ({
    title: f.good === f.n ? t('The {n} times you left an agent running overnight, there was a pull request by morning.', { n: f.n }) : t('You left an agent running overnight {n} times. {good} of them ended in a pull request by morning.', { n: f.n, good: f.good }),
    why: t('On your other {rest} evenings, everything had stopped {usual} after your last message.', { rest: f.rest, usual: time(f.usual) }),
    act: { does: 'tonight', label: t('Set One Up for Tonight…'), icon: 'moon' },
  }),
  again: (f) => ({
    title: t('“{text}” has come up in {n} {series} meetings in a row.', { text: strip(f.text), n: f.n, series: f.series }),
    why: f.yours ? t('It\'s been yours since {date}, and no agent has it.', { date: shortDay(f.run[0].at) }) : f.who ? t('It\'s been with {who} since {date}, and no agent has it.', { who: f.who, date: shortDay(f.run[0].at) }) : t('First on {date}, with nobody\'s name on it.', { date: shortDay(f.run[0].at) }),
    ...(f.who && !f.yours ? { act: write(f.who), also: hand() } : { act: hand() }),
  }),
  handed: (f) => ({
    title: f.b.done < f.b.n / 2 ? t('The action items you hand to an agent get done. Most of the ones you keep are still open.') : t('More of the action items you hand to an agent get done than of the ones you keep.'),
    why: t('{a} of the {an} action items you handed on were done, most within {days}. Of the {bn} you kept, {b}.', { a: f.a.done, an: f.a.n, days: f.a.typical < 1.5 ? t('a day') : t('{n} days', { n: Math.round(f.a.typical) }), bn: f.b.n, b: f.b.done }),
    act: { does: 'todos', label: t('Choose What to Hand On'), icon: 'check' },
  }),
  promised: (f) => ({
    title: f.n === 1 ? t('{who} took on “{text}” {when}. It hasn\'t come up since.', { who: f.who, text: strip(f.items[0].text), when: daysAgo(f.items[0].days) }) : t('{who} took on {n} things that haven\'t come up since.', { who: f.who, n: f.n }),
    why: t('You\'ve been in {n} meetings together since. It may be done, and only not said.', { n: f.items[0].since.length }),
    act: write(f.who),
  }),
  yours: (f) => ({
    title: t('“{text}” has been yours for {n} days, and no agent has it.', { text: strip(f.items[0].text), n: f.items[0].days }),
    why: [f.items[0].met ? t('It\'s from {meeting}, on {date}. You\'ve been in {since} together after it, and the notes don\'t mention it.', { meeting: f.items[0].meeting.title, date: shortDay(f.items[0].meeting.at), since: f.items[0].met.title }) : t('It\'s from {meeting}, on {date}.', { meeting: f.items[0].meeting.title, date: shortDay(f.items[0].meeting.at) }), f.n > 1 && (f.n === 2 ? t('One more has waited 10 days or longer.') : t('{n} more have waited 10 days or longer.', { n: f.n - 1 }))].filter(Boolean).join(' '),
    act: hand(),
  }),
  helped: (f) => {
    const q = f.what === 'asked'
    if (f.better) {
      return {
        title: q ? (f.after === 0 ? t('Since you answered “{text}” for good, no agent has stopped to ask it.', { text: f.text }) : t('Since you answered “{text}” for good, {n} more stopped to ask it.', { text: f.text, n: f.after }))
          : f.after === 0 ? t('Since you saved “{text}” as a rule, you haven\'t had to say it.', { text: strip(f.rule) }) : f.after === 1 ? t('Since you saved “{text}” as a rule, you\'ve had to say it once.', { text: strip(f.rule) }) : t('Since you saved “{text}” as a rule, you\'ve had to say it {n} times.', { text: strip(f.rule), n: f.after }),
        why: q ? t('That was {days} days ago. In the 30 days before, {before} of them did.', { days: f.days, before: f.before }) : t('That was {days} days ago. In the 30 days before, you said it {before} times.', { days: f.days, before: f.before }),
      }
    }
    return {
      title: q ? t('You answered “{text}” for good, and agents are still stopping to ask it.', { text: f.text }) : t('You saved “{text}” as a rule, and you\'re still saying it.', { text: strip(f.rule) }),
      why: t('{after} times in the {days} days since, {before} in the 30 before. Said another way, it may be easier to follow.', { after: f.after, before: f.before, days: f.days }),
      act: { does: 'rule', label: t('Change the Rule…'), icon: 'edit' },
    }
  },
}
export const says = (f) => SAY[f.id]?.(f) || null

// One line of it, for another tab: what it says without the numbers behind it.
export const briefly = (f) => says(f)?.title || null
// What goes in a rule made of one, in your own words: yours to change before it's saved. A rule that's
// there already, as it stands.
export const ruleOf = (f) => (f.id === 'helped' ? f.rule : f.id === 'asked' ? t('When you would ask "{q}", the answer is {a}: don\'t stop to ask.', { q: f.q, a: f.a }) : f.text)
// Where it goes, over the box: whose memory, and any folder that becomes a project by it.
export function goesIn(f) {
  if (f.id === 'helped') return f.where ? t('The rule as it is in {project}\'s memory now', { project: f.where.name }) : t('The rule as it is now')
  const at = f.places || (f.where ? [f.where] : [])
  if (!at.length) return t('Goes in About You, for every agent you start in Bridge AI.')
  const fresh = at.filter((p) => !p.known).map((p) => p.name)
  return [
    at.length === 1 ? t('Goes in {project}\'s memory, for every agent you start there in Bridge AI.', { project: at[0].name }) : t('Goes in the memory of {projects}, for every agent you start there in Bridge AI.', { projects: listed(at.map((p) => p.name)) }),
    fresh.length === 1 ? t('This also adds the folder {name} to your projects.', { name: fresh[0] }) : fresh.length > 1 && t('This also adds the folders {names} to your projects.', { names: listed(fresh) }),
  ].filter(Boolean).join(' ')
}
// An email about it, to begin from: where it's from and what was said.
export function letter(f) {
  const items = f.id === 'again' ? [{ text: f.text, meeting: f.run[0] }] : f.items
  const body = [t('Hi {who},', { who: first(f.who) }), '', ...items.map((x) => t('On {date} we said you\'d take this on: {what}. Where did it get to?', { date: shortDay(x.meeting.at), what: strip(x.text) }))].join('\n')
  return { to: f.to ? [{ address: f.to }] : [], subject: strip(items[0].text), body }
}

// ---------- Nothing to tell ----------
// Said in a line: what there was to go by, and what will show and when. b: findings' basis.
export function quiet(tab, b) {
  if (!b) return null
  if (tab === 'meetings') {
    return b.meetings >= 5 ? t('Nothing from your meetings needs you: no item keeps coming back, and nothing promised has gone quiet.')
      : t('After about 5 meetings with notes, this is where you\'ll see what keeps coming back, and what was promised and hasn\'t been mentioned since.')
  }
  const few = b.sessions < 10
  if (few && b.earlier) return tab === 'usage' ? t('A quiet month: too little to say anything about your tokens.') : t('A quiet month, with nothing you need to look at. Once your agents are busy again, this is where you\'ll see what they keep getting stuck on.')
  if (tab === 'usage') return b.sessions < 20 ? t('After about 20 conversations, this is where you\'ll see which of them use more than they need to, and limits that stopped you while another account had room.') : t('Nothing stands out in your tokens: no few conversations use most of them, and no limit held you up while another account had room.')
  if (few && b.since >= 14) return t('{n} conversations with agents in the last 30 days: too few to find a pattern in. With more, this is where you\'ll see what they keep getting stuck on.', { n: num(b.sessions) })
  if (few || b.days < 7) return t('Your first findings come after a week or two of work with agents: what you keep having to tell them, the questions they keep stopping at, and errors that keep coming back.')
  return b.words ? t('Nothing stands out in the last 30 days: nothing you had to keep telling agents, and no question, error or conflict that kept coming back.') : t('Nothing stands out in the last 30 days. What you say to agents isn\'t looked at while the record of your time is off.')
}
export { num }
