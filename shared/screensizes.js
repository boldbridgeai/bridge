// How big a meeting's video of the screen is made (Settings › Meetings & Voice › Screen recording,
// meetings.screenVideo), one table for the page that records it (src/components/meetings/videorec.js)
// and for Reduce Size, which makes one again smaller (server/meetshrink.js): at most this wide and
// high (the screen as it's shared, made smaller to fit, never larger), this many frames a second, and
// the encoder's bits a second for the picture and the sound. An hour comes to at most
// (video + audio) / 8 × 3600 bytes: slides that stay up for a while take less. Before 3.26.0 every
// video was 1920 × 1200 at 15 frames a second, 1 Mbit/s and 96 kbit/s (BEFORE), up to about 490 MB
// an hour.
export const SIZES = {
  small: { w: 1280, h: 800, fps: 5, video: 300_000, audio: 64_000 },
  medium: { w: 1920, h: 1200, fps: 10, video: 700_000, audio: 96_000 },
  full: { w: 3840, h: 2400, fps: 15, video: 2_500_000, audio: 96_000 },
}
export const BEFORE = { w: 1920, h: 1200, fps: 15, video: 1_000_000, audio: 96_000 }
// Settings' choices, Off first: no video unless one is asked for (Record screen on a meeting's card).
export const SCREEN_SIZES = ['off', 'small', 'medium', 'full']
// The size picked. Off for a setting never picked (since 3.27.0; Small before), or one from an
// older or newer app.
export const sizeOf = (v) => (SCREEN_SIZES.includes(v) ? v : 'off')
// The size a video is made at when one is asked for: Settings' own, Small with Off.
export const filmSizeOf = (v) => (SIZES[v] ? v : 'small')
