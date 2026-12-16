// The words for an agent given a screen with @screen (server/screenuse.js) wherever a screen's
// sessions are shown (remote/Here.jsx: the badge, the line in Bridge AI, the cards on your other
// devices, Screen Activity), kept with the rest of @screen's (ScreenUse.jsx). In English until the
// language packs catch up, before the next feature release.
import { t } from '../i18n/index.js'
import { plainName, SCREEN_USE_MINUTES } from '../../shared/remote.js'

export const agentName = (s) => plainName(s?.agent?.name || (typeof s?.agent === 'string' ? s.agent : ''), 80) || t('An agent')
const taskOf = (s) => plainName(s?.agent?.task, 160)
// Another computer's screen viewed from this one, while an agent has this one's: nothing pressed
// there from here (remote/ScreenView.jsx, server/machines.js).
export const heldHere = (name) => t('An agent is using this computer\'s screen, so nothing is pressed on {name} from here until someone here uses this computer\'s mouse or keyboard.', { name })
// This computer's own windows: which agent uses this screen, and for what.
export const usingHere = (s) => (taskOf(s) ? t('{agent} is using this screen, for: {task}', { agent: agentName(s), task: taskOf(s) }) : t('{agent} is using this screen', { agent: agentName(s) }))
// Another of your devices' cards: which agent uses which computer's screen, for what.
export const usingThere = (x, computer) => (taskOf(x) ? t('{agent} is using {computer}\'s screen, for: {task}', { agent: agentName(x), computer, task: taskOf(x) }) : t('{agent} is using {computer}\'s screen', { agent: agentName(x), computer }))
// Who gave it: this computer itself, or a device (who: its name as the sessions show it).
export const givenBy = (s, who) => (s.here ? t('given here') : t('given from {who}', { who }))
export const givenThere = (x, computer, who) => (x.here ? t('given at {computer}', { computer }) : t('given from {who}', { who }))
// Several at once, one of them an agent's.
export const usingMany = (n) => t('{n} are viewing or using this screen', { n })
// Ask Here First, for an agent: here, and on the cards.
export const askHere = (who, a) => t('{who} asks to give {agent} this screen for a task', { who, agent: agentName(a) })
export const askThere = (who, x, computer) => t('{who} asks to give {agent} {computer}\'s screen', { who, agent: agentName(x), computer })
// Screen Activity: an ask for an agent turned away.
export const refusedAsk = (e, who, when) => (e.end === 'denied' ? t('{who} asked at {when} to give {agent} this screen, and was told no here.', { who, when, agent: agentName(e) })
  : t('{who} asked at {when} to give {agent} this screen. Nobody answered, so it wasn\'t allowed.', { who, when, agent: agentName(e) }))
// Screen Activity: an agent's use, as it ended (null: as any session's does).
export const endedHow = (e) => (e.end === 'turn' ? t('its task ended') : e.end === 'needs' ? t('ended as it waited on you') : e.end === 'cap' ? t('ended after {n} minutes, the most one task gets', { n: SCREEN_USE_MINUTES })
  : e.end === 'again' ? t('given again') : e.end === 'gone' ? t('the agent closed') : e.end === 'control' ? t('ended: control was turned off') : e.end === 'changed' ? t('ended: Remote Access changed') : e.end === 'off' ? t('ended: Remote Screen and Preview was turned off')
    : e.end === 'app' || e.end === 'lost' ? t('ended: the Bridge AI app here closed') : null)
export const agentWord = () => t('agent')
export const usedIt = (e) => (e.controlled ? t('used it') : t('only looked'))
export const toldAgent = () => t('An agent using it')
// The input helper can't see someone at the computer: an agent is pressed nothing (remote.js).
export const noWatch = () => t('Nothing is pressed for it: Bridge AI can\'t see when someone here uses the mouse or keyboard.')
// What an agent at the screen is doing now (the companion's words too: remote/Companion.jsx).
export const stateWord = (st) => (st === 'connecting' ? t('Connecting…') : st === 'listening' ? t('Listening') : st === 'paused' ? t('Paused while you use the computer') : st === 'confirm' ? t('Waiting for you') : st === 'done' ? t('Done') : st === 'stopped' ? t('Stopped') : t('Working'))
// A countdown before a step the person may cancel (remote.js agentCountdown).
export const aboutTo = (text, n) => t('About to: {step} · {n} s to cancel', { step: plainName(text, 120), n })
// A high-risk step with nobody at the computer: it waits for an Approve (remote.js agentCountdown).
export const waitsFor = (text) => t('Waiting for your Approve: {step}', { step: plainName(text, 120) })
// Secure Input on at the computer (a password field): the agent waits, as Esc twice can't be heard.
export const secureWord = () => t('Paused: secure typing is on')
export const secureWhy = () => t('Paused: a password field (secure typing) is on at the computer, so its keys can\'t be heard. It goes on once that\'s done.')
// A press of its called off, never finished (a step failed, Stop, Esc twice, someone here taking the
// mouse): which control, as the control itself says (remote.js callOff).
export const calledOffWord = (s) => (!s?.agent?.calledOff ? null : s.agent.calledOff.title ? t('Called off its press on “{control}”', { control: plainName(s.agent.calledOff.title, 60) }) : t('Called off its press'))
// What the agent's doing, then its own words quoted: never its words in place of ours.
export const doingAndSaid = (s) => [s?.agent?.paused === 'secure' ? secureWord() : stateWord(s?.agent?.state), calledOffWord(s), s?.agent?.caption ? `“${plainName(s.agent.caption, 120)}”` : null].filter(Boolean).join(' · ')
