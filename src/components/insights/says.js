import { t } from '../../i18n/index.js'
import { fmtTokens } from '../Usage.jsx'
import { time } from './charts.jsx'
import { num, shortDay } from './week.js'

// The findings (server/findings.js) in words: what each says, why, what its button is called, and what
// it goes by. Only what happened: no cause the numbers can't show, nothing about how you're doing.
const pct = (x) => Math.round(x * 100)
const tokens = (n) => fmtTokens(n).replace(/\.0+(?=[KMB])/, '').replace(/\.\d(?=K)/, '')
const strip = (s) => s.replace(/[.!]+$/, '')
const daysAgo = (n) => (n === 0 ? t('today') : n === 1 ? t('yesterday') : t('{n} days ago', { n }))
const midnight = (t0) => { const d = new Date(t0); d.setHours(0, 0, 0, 0); return d.getTime() }
const since = (at) => Math.round((midnight(Date.now()) - midnight(Date.parse(at))) / 864e5)

const SAY = {
  told: (f) => ({
    title: t('You\'ve told {n} agents the same thing: “{text}”', { n: f.n, text: strip(f.text) }),
    why: f.where ? t('A new agent never hears what you told the last one. As a rule in {project}\'s memory, every agent there reads it before it starts.', { project: f.where.name }) : t('A new agent never hears what you told the last one. In About You, every agent reads it before it starts.'),
    act: t('Save as a Rule…'), icon: 'book',
  }),
  asked: (f) => ({
    title: f.same === f.n ? t('{n} agents stopped to ask you “{q}” and you said {a} every time.', { n: f.n, q: f.q, a: f.a }) : t('{n} agents stopped to ask you “{q}” and you said {a} {same} times.', { n: f.n, q: f.q, a: f.a, same: f.same }),
    why: t('They stood still for {time} waiting to hear it. A rule tells the next ones before they ask.', { time: time(f.ms) }),
    act: t('Answer It for Good…'), icon: 'check',
  }),
  clash: (f) => ({
    title: t('Your agents keep running into each other in one file: {file}', { file: f.file }),
    why: `${t('{n} of their {all} merge conflicts were in it, and {agents} agents spent {time} getting past them.', { n: f.n, all: f.n + f.rest, agents: f.agents, time: time(f.ms) })} ${t('In smaller files, two of them are less likely to need the same one.')}`,
    act: t('Ask an Agent to Split It…'), icon: 'split',
    ask: t('Split {file} into smaller files, so several agents can work in this project at once without conflicts. {n} merge conflicts in the last 30 days were in it. Read it first and propose where to cut before you change anything; keep what it does the same, and move one part at a time.', { file: f.file, n: f.n }),
  }),
  wall: (f) => ({
    title: t('{n} agents hit the same error, the last one {when}.', { n: f.n, when: daysAgo(since(f.from[0].at)) }),
    why: t('It came up on {days} different days, so it isn\'t about what one of them was doing. Put right once, the next agent won\'t lose time to it.', { days: f.days }),
    act: t('Put It Right…'), icon: 'wand', quote: f.line,
    ask: t('Agents on this computer keep running into this error: "{line}" ({n} conversations in the last 30 days). Find out why it happens here and tell me how to put it right for good. Say what you would change before you change anything outside this project.', { line: f.line, n: f.n }),
  }),
  long: (f) => ({
    title: f.n === 1 ? t('One long conversation used {pct}% of your tokens: every reply reads all of it again.', { pct: pct(f.share) }) : t('{n} long conversations used {pct}% of your tokens: every reply reads the whole thing again.', { n: f.n, pct: pct(f.share) }),
    why: `${t('In these that came to {each} tokens a reply, against {other} in your other {rest}.', { each: tokens(f.each), other: tokens(f.other), rest: f.rest })}${f.open ? ` ${f.open === 1 ? t('One of them is still going.') : t('{n} of them are still going.', { n: f.open })}` : ''}`,
    act: t('Carry On in a New One…'), icon: 'agent-plus', cwd: f.one.dir,
    ask: t('Carry on from an earlier conversation that has grown too long. It began with: "{name}". Read the project\'s notes and recent commits to see where it got to, tell me in a few lines what is done and what is left, and wait for me to say what is next.', { name: f.one.name }),
  }),
  room: (f) => ({
    title: t('{out} sat stopped by its limit for {time} while {free} had room.', { out: f.out.name, free: f.free.name, time: time(f.ms) }),
    why: `${t('That was {n} times in 30 days. Your agents got {during} of work done in those hours, where they usually do about {usual}.', { n: f.times, during: time(f.during), usual: time(f.usual) })} ${t('Bridge AI can move the work over by itself when a limit stops it.')}`,
    act: t('Set Up the Handoff'), icon: 'repeat',
  }),
  start: (f) => ({
    title: t('In {project}, an agent has read {n} tokens before you type a word.', { project: f.where.name, n: tokens(f.at) }),
    why: t('Your other projects start at {other}. It\'s the instructions, memory and tools loaded there, and it\'s read again for every reply: {pct}% of what an average one reads.', { other: tokens(f.other), pct: pct(f.share) }),
    act: t('Ask an Agent to Trim It…'), icon: 'scissors', cwd: f.where.dir,
    ask: t('Every conversation in this project starts with about {n} tokens loaded before I type anything. Find what it is: the instruction files, what they include, memory, and the tools and servers set up here. List each with its size, say which I could shorten or leave out and what would be lost, and change nothing until I say so.', { n: tokens(f.at) }),
  }),
  overnight: (f) => ({
    title: f.good === f.n ? t('The {n} times you left an agent running overnight, there was a pull request by morning.', { n: f.n }) : t('You left an agent running overnight {n} times. {good} of them ended in a pull request by morning.', { n: f.n, good: f.good }),
    why: t('On your other {rest} evenings, everything had stopped {usual} after your last message.', { rest: f.rest, usual: time(f.usual) }),
    act: t('Set One Up for Tonight…'), icon: 'moon',
  }),
  again: (f) => ({
    title: t('“{text}” has come up in {n} {series} meetings in a row.', { text: strip(f.text), n: f.n, series: f.series }),
    why: f.yours ? t('It\'s been yours since {date}, and no agent has it.', { date: shortDay(f.run[0].at) }) : f.who ? t('It\'s been with {who} since {date}, and no agent has it.', { who: f.who, date: shortDay(f.run[0].at) }) : t('First on {date}, with nobody\'s name on it.', { date: shortDay(f.run[0].at) }),
    act: t('Hand It to an Agent…'), icon: 'agent-plus',
  }),
  handed: (f) => ({
    title: f.b.done < f.b.n / 2 ? t('The action items you hand to an agent get done. Most of the ones you keep are still open.') : t('The action items you hand to an agent get done sooner than the ones you keep.'),
    why: t('{a} of the {an} action items you handed on were done, most within {days}. Of the {bn} you kept, {b}.', { a: f.a.done, an: f.a.n, days: f.a.typical < 1.5 ? t('a day') : t('{n} days', { n: Math.round(f.a.typical) }), bn: f.b.n, b: f.b.done }),
    act: t('Choose What to Hand On'), icon: 'check',
  }),
  promised: (f) => ({
    title: f.n === 1 ? t('{who} took on “{text}” {when}. It hasn\'t come up since.', { who: f.who, text: strip(f.items[0].text), when: daysAgo(f.items[0].days) }) : t('{who} took on {n} things that haven\'t come up since.', { who: f.who, n: f.n }),
    why: f.items[0].since.length === 1 ? null : t('You\'ve been in {n} meetings together since. It may be done, and only not said.', { n: f.items[0].since.length }),
    act: t('Write to {who}…', { who: f.who.split(/\s+/)[0] }), icon: 'mail',
  }),
  yours: (f) => ({
    title: t('“{text}” has been yours for {n} days, and no agent has it.', { text: strip(f.items[0].text), n: f.items[0].days }),
    why: [f.items[0].met ? t('It\'s from {meeting}, on {date}. You\'ve been in {since} together after it, and the notes don\'t mention it.', { meeting: f.items[0].meeting.title, date: shortDay(f.items[0].meeting.at), since: f.items[0].met.title }) : t('It\'s from {meeting}, on {date}.', { meeting: f.items[0].meeting.title, date: shortDay(f.items[0].meeting.at) }), f.n > 2 ? t('{n} more of yours are as old.', { n: f.n - 1 }) : f.n > 1 ? t('One more of yours is as old.') : null].filter(Boolean).join(' '),
    act: t('Hand It to an Agent…'), icon: 'agent-plus',
  }),
  helped: (f) => (f.better ? {
    title: f.after === 0 ? t('Since you saved “{text}” as a rule, you haven\'t had to say it.', { text: strip(f.text) }) : f.after === 1 ? t('Since you saved “{text}” as a rule, you\'ve had to say it once.', { text: strip(f.text) }) : t('Since you saved “{text}” as a rule, you\'ve had to say it {n} times.', { text: strip(f.text), n: f.after }),
    why: t('That was {days} days ago. In the 30 days before, you said it {before} times.', { days: f.days, before: f.before }),
  } : {
    title: t('You saved “{text}” as a rule, and you\'re still saying it.', { text: strip(f.text) }),
    why: t('{after} times in the {days} days since, {before} in the 30 before. Said another way, it may be easier to follow.', { after: f.after, before: f.before, days: f.days }),
    act: t('Change the Rule'), icon: 'edit',
  }),
}
export const says = (f) => SAY[f.id]?.(f) || null

// One line of it, for another tab: what it says without the numbers behind it.
export const briefly = (f) => says(f)?.title || null
// What goes in a rule made of one, in your own words: yours to change before it's saved.
export const ruleOf = (f) => (f.id === 'asked' ? t('When you would ask "{q}", the answer is {a}: don\'t stop to ask.', { q: f.q, a: f.a }) : f.text)
export { num }
