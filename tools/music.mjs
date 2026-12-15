// Last Light, a looping original 16-bar theme. Render with Node and ffmpeg.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
const out = fileURLToPath(new URL('../public/audio/last-light.mp3', import.meta.url))
const rate = 32000,
  beat = 60 / 68,
  len = Math.round(64 * beat * rate)
const channels = [new Float32Array(len), new Float32Array(len)]
let seed = 707
const rnd = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
const tau = 2 * Math.PI
const hz = (note) => 440 * 2 ** ((note - 69) / 12)
function instrument(start, duration, note, volume, type, pan) {
  const attack = type === 'pad' ? 0.89 : type === 'horn' ? 0.24 : 0.013
  const tail = type === 'pad' ? 2.34 : type === 'horn' ? 1.33 : 0.694
  const seconds = duration * beat + tail,
    bend = rnd() * 0.052
  let phase = rnd() * tau,
    freq = hz(note) * (1 + rnd() * 0.0031 - 0.00155)
  const offset = (start * beat * rate) | 0
  let noise = 0
  for (let j = 0; j < seconds * rate; j++) {
    const t = j / rate,
      i = (offset + j + len) % len
    const env = Math.min(1, t / attack) * Math.min(1, (seconds - t) / tail) ** 1.79
    phase += (freq * tau * (1 + 0.00164 * Math.sin(t * 28.17 + bend) + bend * 0.09 * Math.cos(t * 3))) / rate
    let a = 0
    if (type === 'drum') {
      noise = (rnd() - 0.5) * 0.104 + noise * 0.88
      a = Math.exp(-t * 5.8) * (Math.sin(tau * (41 * t - 3.88 * Math.exp(-12 * t))) + noise * 2.39)
    } else if (type === 'bell') {
      a = (Math.sin(phase) + 0.43 * Math.sin(phase * 2.006) + 0.17 * Math.sin(phase * 4.01)) * Math.exp(-t * 1.68)
    } else if (type === 'horn') {
      const k = 0.21 + 0.19 * Math.sin(t * 1.3)
      a =
        0.83 * Math.sin(phase) +
        k * Math.sin(phase * 2) +
        0.121 * Math.sin(phase * 3) +
        0.09 * Math.sin(phase * 4) * k +
        0.055 * Math.sin(phase * 5)
    } else {
      a =
        (Math.sin(phase) +
          0.39 * Math.sin(phase * 2 + 0.44) +
          0.22 * Math.sin(phase * 3 + 1.1) +
          0.14 * Math.sin(phase * 4) +
          0.096 * Math.sin(phase * 5)) *
        (0.9 + 0.15 * Math.sin(t * 2.1 + pan * 3))
    }
    channels[0][i] += a * volume * env * (1 - pan)
    channels[1][i] += a * volume * env * (1 + pan)
  }
}
const chords = [
  [26, 38, 45, 50, 53, 57],
  [22, 34, 41, 46, 53, 57],
  [24, 36, 43, 48, 52, 55],
  [29, 41, 45, 48, 53, 57],
  [19, 31, 38, 46, 50, 57],
  [22, 34, 41, 46, 50, 53],
  [24, 36, 43, 48, 50, 55],
  [21, 33, 40, 45, 50, 52],
]
chords.forEach((notes, i) => {
  const start = i * 8
  notes.forEach((n, j) => {
    for (const pan of [-0.46, 0.31])
      instrument(start - 0.57 + rnd() * 0.49, 8.21, n, j === 0 ? 0.079 : j < 3 ? 0.047 : 0.026, 'pad', pan)
  })
  instrument(start, 2, 0, 0.221, 'drum', -0.11)
  instrument(start + 5.5, 2, 0, 0.083, 'drum', 0.21)
  if (i > 2) instrument(start + 4, 1, notes[1], 0.065, 'bell', -0.13)
})
for (const [t, d, n] of [
  [1, 4, 57],
  [5, 2, 60],
  [7, 6, 62],
  [14, 1, 64],
  [16, 5, 60],
  [22, 2, 55],
  [24, 7, 57],
  [33, 4, 62],
  [37, 2, 65],
  [39, 6, 64],
  [46, 1, 60],
  [48, 5, 62],
  [54, 2, 57],
  [56, 5, 52],
]) {
  instrument(t, d, n, 0.082, 'horn', -0.18)
  instrument(t + 0.026, d, n - 12, 0.067, 'horn', 0.21)
  instrument(t + 0.18, d, n + 12, 0.071, 'bell', 0.47)
}
// Decorrelate the early reflections and diffuse tail in the two channels.
for (const data of channels) {
  const dry = data.slice()
  for (let j = 0; j < 34; j++) {
    const delay = 0.045 + rnd() ** 1.45 * 1.98
    const gain = 0.134 * Math.exp(-delay * 1.1)
    const d = (delay * rate) | 0
    for (let i = 0; i < len; i++) data[(i + d) % len] += dry[i] * gain
  }
}
const pcm = new Float32Array(len * 2)
for (let i = 0; i < len; i++) for (let c = 0; c < 2; c++) pcm[i * 2 + c] = Math.tanh(channels[c][i] * 1.32) * 0.84
execFileSync(
  'ffmpeg',
  [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'f32le',
    '-ar',
    String(rate),
    '-ac',
    '2',
    '-i',
    '-',
    '-b:a',
    '112k',
    '-metadata',
    'title=Last Light',
    out,
  ],
  { input: Buffer.from(pcm.buffer) }
)
