// Where a video or a sound was left, so one shown again carries on from there: an agent's Files
// switched to Chat and back, another file's tab and back, Quick Look closed and opened again, a
// meeting's Video view after its Summary. Its time, whether it was playing, and its sound (muted,
// volume), by its address (the computer, the folder and the file), for as long as the page is open;
// nothing is kept past a reload. A file changed since (stamp: its size and time) starts from the
// beginning. One that was playing plays on where the browser lets it; where it wants a tap first
// (an iPhone, say), it waits there, paused, with its own play button.
import { useCallback } from 'react'

const places = new Map() // address -> { stamp, at, playing, muted, volume }

// Played from somewhere else since (a meeting's line, by its time): not put back where it was left.
export const forgetPlace = (key) => places.delete(key)

// A ref for the <video> or <audio> at key; own, the component's own ref, is set too.
export function usePlace(key, stamp, own = null) {
  return useCallback((el) => {
    if (own) own.current = el
    if (!el || !key) return undefined
    const off = follow(el, key, String(stamp ?? ''))
    return () => { if (own) own.current = null; off() }
  }, [key, stamp]) // eslint-disable-line react-hooks/exhaustive-deps
}

function follow(el, key, stamp) {
  const was = places.get(key)
  const back = was?.stamp === stamp ? was : null
  if (!back) places.delete(key)
  let playing = !el.paused
  // Until it's back where it was left, where it is isn't kept (it would be the start).
  let ready = !back
  const keep = () => { if (ready) places.set(key, { stamp, at: el.currentTime, playing, muted: el.muted, volume: el.volume }) }
  const restore = () => {
    ready = true
    if (places.get(key) !== back) return
    el.currentTime = back.at
    // Refused (a browser that wants a tap first): paused there, its play button showing.
    if (back.playing) el.play().catch(() => {})
  }
  if (back) {
    el.muted = back.muted
    el.volume = back.volume
    if (el.readyState >= 1) restore()
    else el.addEventListener('loadedmetadata', restore, { once: true })
  }
  const on = {
    play: () => { playing = true; keep() },
    // Taken off the page, the browser pauses it: that isn't you pausing it.
    pause: () => { if (el.isConnected) { playing = false; keep() } },
    timeupdate: keep,
    seeked: keep,
    volumechange: keep,
  }
  for (const [type, fn] of Object.entries(on)) el.addEventListener(type, fn)
  return () => {
    el.removeEventListener('loadedmetadata', restore)
    for (const [type, fn] of Object.entries(on)) el.removeEventListener(type, fn)
    keep()
  }
}
