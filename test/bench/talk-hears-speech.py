"""Phonon's part of talk-hears-speech.mjs: [{ file, voice, text }] on stdin, a WAV each."""
import json, os, sys, wave
import numpy as np
import ptts

src = sys.argv[1]
jobs = json.load(sys.stdin)
m = ptts.TTS(os.path.join(src, 'phonon'), lang='en', quant='q8')
for v in {j['voice'] for j in jobs}:
    m.add_voice(v, os.path.join(src, 'phonon-voices', v + '.safetensors'))
for j in jobs:
    x = np.concatenate([np.asarray(c).ravel() for c in m.stream(j['text'], voice=j['voice'])])
    with wave.open(j['file'], 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(m.sample_rate)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes())
