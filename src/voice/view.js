// What the Talk card shows, as plain words and yes or no: worked out here from the conversation (talk.js), drawn by
// TalkFace.jsx in the window it's in, and in the card over other apps, which is only told it (desktop/talkcard.js, which
// lets through the parts it knows, named here).
//   kind      conv (a conversation), one (one question), app (it's starting: MiniTalk.jsx)
//   state     the shape's (shape.js), label the word for it, line what it's doing or what you can do, never both
//   you, it   what you said (now: you still are) and its answer or a report, so far
//   notes, offer, sends, refused, anyway     what else is to be read, each with its own buttons
//   better    the voice closer to a person's, offered (better.js), while there's nothing that matters more
//   mute      there's a microphone to mute; muted, held (not now)
//   main      its one button that matters now: mic (try it again), unmute, anyway, keep, talk, app (open
//             Bridge AI, where what to do is said whole), chat
//   stop, again, chat, end   which others there are: quiet, please; read it again (one question's); its chat; End
import { t } from '../i18n/index.js'
import { forCard } from '../../shared/talk/ear.js'
import { convLine, stateOf, labelOf, doingLine } from './Talk.jsx'
import { keyLost, talkKeyLabel } from './key.js'

// Its microphone couldn't start, or what it heard couldn't be used (dictation/controller.js): why, in a line. What to do
// is said whole in the window, at its foot (Dictation.jsx), so from another app the card opens that.
function micTrouble(m) {
  if (m.phase !== 'idle') return null
  if (m.setup?.mic) return t('Bridge AI can\'t use the microphone yet, so it isn\'t listening.')
  if (m.setup) return t('Turning what you say into text needs setting up first, so it isn\'t listening.')
  return m.noteCause || !navigator.mediaDevices?.getUserMedia ? m.note : null
}

const NEVER = ['quiet', 'still', 'taken', 'unsent', 'unsure']
// s: talk.js's state. mic: dictation's, for Talk. o: { keys, status (the Talk key's), chat (its chat can be opened), away
// (asked from another app), small, pinned }.
export function viewOf(s, mic, { keys = null, status = null, chat = false, away = false, small = false, pinned = true, better = null } = {}) {
  const c = s.conv
  const conv = !!c || NEVER.includes(s.ended)
  const notes = [
    !s.voice && !s.offer && (s.report || s.answer) && { text: t('This device has no voice to read answers with, so they\'re shown here.') },
    s.note && { text: s.note },
    keyLost(keys, status) && { text: t('{key} stopped being heard from other apps.', { key: talkKeyLabel(keys, status) }), key: true },
  ].filter(Boolean)
  const it = s.report || forCard(s.answer)
  const quietly = (wrong) => (better && !s.offer && !s.sends.length && !s.missed.length && !wrong ? better : null)
  const base = { notes, offer: s.offer, sends: [...s.sends, ...s.missed], refused: s.refused || null, anyway: !!s.anyway, chat: chat || !!s.cant, small, pinned, end: true }
  if (conv) {
    const x = c || { state: 'ended' }
    return {
      ...base, better: quietly(!!x.lost), kind: 'conv', state: stateOf(s), label: labelOf(s), line: convLine(s, x), you: x.live || s.heard, now: !!x.talking, it: x.talking ? '' : it,
      mute: !!c && !x.lost, muted: !!x.muted, held: !!x.paused,
      main: !c ? 'talk' : x.lost ? 'mic' : x.paused === 'call' ? 'anyway' : x.asking || x.leaving != null ? 'keep' : x.muted && !x.paused ? 'unmute' : '',
      stop: !!x.half && x.state === 'speaking' && !s.sends.length,
    }
  }
  // One question.
  const wrong = !s.follow && s.phase !== 'answering' && s.phase !== 'asking' && micTrouble(mic)
  const listening = mic.phase === 'opening' || mic.phase === 'listening'
  const writing = mic.phase === 'working'
  const held = s.sends.some((x) => !x.waits) && !writing && (!listening || s.follow)
  const waits = !held && s.sends.length > 0 && !writing && !listening && !s.speaking
  const line = held ? (listening ? t('About to send. Say "stop" to cancel it.') : t('About to send. Press Stop to cancel it.'))
    : waits ? t('Waiting for you.')
    : listening ? (mic.phase === 'opening' ? t('Turning on the microphone…') : mic.mode === 'free' ? t('Listening… press Talk again when you\'re done') : t('Listening… let go when you\'re done'))
    : writing ? (mic.early ? t('Still writing out the last one…') : t('Turning it into text…'))
      : wrong || (mic.phase === 'idle' && s.phase === 'ready' && mic.note) || (s.phase === 'asking' ? t('Asking…')
        : s.phase === 'error' ? s.error
          : s.queued ? t('It\'s finishing something first; yours is next.')
            : s.speaking ? (s.report ? t('Reading an update aloud…') : t('Reading the answer aloud…'))
              : s.phase === 'answering' ? (s.ended ? t('Still working on it. The microphone is off, and the answer is read out when it comes.') : doingLine(s.doing) || t('The Chief of Staff is working on it…'))
                : s.phase === 'answered' ? (s.lone ? t('An update from your Chief of Staff.') : keys?.follow === false ? t('Tap Talk to ask one more thing.') : t('Tap Talk for a conversation, or hold it to ask one more thing.'))
                  : t('Tap Talk and just talk, or hold it to ask one thing.'))
  const busy = writing || (!waits && (s.phase === 'asking' || (s.phase === 'answering' && !s.speaking)))
  const failed = !listening && !busy && (!!wrong || s.phase === 'error')
  const state = listening ? (mic.phase === 'opening' ? 'opening' : 'listening') : failed ? (wrong ? 'lost' : 'error') : s.speaking ? 'speaking' : busy ? 'thinking' : 'ready'
  const label = { opening: t('Starting'), listening: t('Listening'), lost: t('Not listening'), error: t('Not now'), speaking: t('Speaking'), thinking: t('Thinking') }[state]
    || (held ? t('About to send') : waits ? t('Waiting') : s.lone ? t('An update') : s.phase === 'answered' ? t('Answered') : t('Ready'))
  return {
    ...base, better: quietly(failed), kind: 'one', state, label, line, you: listening || writing ? mic.live || '' : s.heard, now: listening, it, error: failed,
    main: s.cant && s.cant === s.error ? 'chat' : wrong && away ? 'app' : 'talk', talking: listening,
    // (With a send held, its own Stop is the only one: it stops the send and the voice.)
    stop: s.speaking && !s.sends.length,
    again: !s.speaking && s.voice && !!it && (s.phase === 'answered' || !!s.lone),
  }
}

// Whether what's going on belongs on the card over other apps (the main window behind): a conversation, whatever it's
// doing, and why it ended; one question asked from there, or being listened to by itself. Not one that's paused as it
// couldn't be shown there. (A question asked in Bridge AI, then left: its answer is heard, and in its window.)
export const goesOver = (s, mic, away) => s.open && (s.conv ? s.conv.paused !== 'unseen' : !!s.ended || s.follow || away || (mic.mode === 'free' && (mic.phase === 'opening' || mic.phase === 'listening')))
