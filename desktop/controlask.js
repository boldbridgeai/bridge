// "Allow your other devices to control this Mac?": asked once, when control from your devices was on
// before the app kept it itself (main.js askControl). Answered here (the app's own dialog, or its own
// window) or from a phone paired with this Mac before the app asked: the server passes on an answer
// that came through the relay from such a phone, proven there (server/index.js control-answer), and
// the app takes it only from one of the phones it kept, sealed, as it asked (ask.phones: each one's id
// and key), never from one paired since, nor anything the server says on its own.
// accepts(ask, ev): whether ev ({ on, device: { id, key } }) answers ask ({ since, phones }).
function accepts(ask, ev) {
  if (!ask || !Array.isArray(ask.phones) || !ev || typeof ev.on !== 'boolean') return false
  const d = ev.device
  if (!d || typeof d.id !== 'string' || typeof d.key !== 'string') return false
  return ask.phones.some((p) => p && p.id === d.id && typeof p.key === 'string' && p.key === d.key)
}
// What the app keeps of the phones the server says are paired, as it asks: id and key only.
const keepPhones = (list) => (Array.isArray(list) ? list.filter((p) => p && typeof p.id === 'string' && typeof p.key === 'string' && p.id.length < 100 && p.key.length < 200).map((p) => ({ id: p.id, key: p.key })).slice(0, 50) : [])
// The question's own words (neutral: nothing about how it was set before), its default Turn It Off.
const QUESTION = {
  message: 'Allow your other devices to control this Mac?',
  detail: 'Bridge AI keeps this setting itself now, and asks you once: here, or on a phone paired with this Mac. Until you answer, your devices can see this screen but can\'t click or type.',
  buttons: ['Turn It Off', 'Allow Control'],
}
module.exports = { accepts, keepPhones, QUESTION }
