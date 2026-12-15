import { clamp, dist, bearing, random } from '../shared/math.js'
import { VEHICLES, type GameEvent, type Player } from '../shared/rules.js'
import { prefs } from './prefs.js'

const TAU = Math.PI * 2
export class Sound {
  private context?: AudioContext
  private master?: GainNode
  private engine?: AudioBufferSourceNode
  private engineGain?: GainNode
  private track?: AudioBufferSourceNode
  private trackGain?: GainNode
  private ambient?: GainNode
  private music?: HTMLAudioElement
  private noise?: AudioBuffer
  private playing = false
  private lastReload = 0
  private lastDistant = 0
  private neighbors: { source: AudioBufferSourceNode; pan: StereoPannerNode; volume: GainNode }[] = []
  private nextMix = 0

  unlock() {
    try {
      if (!this.context) {
        const c = (this.context = new AudioContext())
        const output = c.createDynamicsCompressor()
        output.threshold.value = -13
        output.ratio.value = 4
        output.connect(c.destination)
        this.master = c.createGain()
        this.master.connect(output)
        this.noise = this.buffer(3, (_, n) => n)
        this.initLoops()
        this.music = new Audio('/audio/last-light.mp3')
        this.music.loop = true
        this.music.preload = 'auto'
        this.refresh()
      }
      if (this.context.state === 'suspended') void this.context.resume().catch(() => {})
    } catch {
      /* Gameplay remains available without Web Audio. */
    }
  }
  private buffer(duration: number, f: (t: number, n: number) => number) {
    const c = this.context!,
      b = c.createBuffer(1, Math.round(c.sampleRate * duration), c.sampleRate)
    const channel = b.getChannelData(0),
      rnd = random(707)
    for (let i = 0; i < channel.length; i++) channel[i] = f(i / c.sampleRate, rnd() * 2 - 1)
    return b
  }
  private initLoops() {
    const c = this.context!
    const loop = (b: AudioBuffer, cutoff: number) => {
      const s = c.createBufferSource(),
        g = c.createGain(),
        filter = c.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = cutoff
      s.loop = true
      s.buffer = b
      g.gain.value = 0
      s.connect(filter).connect(g).connect(this.master!)
      s.start()
      return { s, g }
    }
    let red = 0
    const engine = this.buffer(3, (t, n) => {
      const cycle = t * 32 + 0.024 * Math.sin(t * TAU * 3) + 0.044 * Math.sin(t * TAU * 2)
      const phase = cycle * TAU
      const pulse = Math.exp(-6.8 * (cycle % 1)) * (0.89 + Math.sin(t * TAU * 8) * 0.24)
      red = 0.961 * red + 0.039 * n
      return Math.tanh(
        0.46 * Math.sin(phase) +
          0.28 * Math.sin(phase * 2 + 0.67) +
          (0.039 + n * 0.21 + red * 2.21) * pulse +
          0.116 * Math.sin(phase * 4) +
          0.067 * Math.sin(phase * 8) +
          red * 1.69
      )
    })
    const belts = this.buffer(2, (t, n) => {
      const pulse = t * 13 + 0.048 * Math.sin(t * TAU * 9)
      return (
        (n * 0.7 + 0.18 * Math.sin(1037 * t * TAU) + 0.237 * Math.sin(408 * t * TAU)) * Math.exp(-10 * (pulse % 1))
      )
    })
    const rumble = loop(engine, 545),
      clatter = loop(belts, 2390),
      wind = loop(this.noise!, 370)
    this.engine = rumble.s
    this.engineGain = rumble.g
    this.track = clatter.s
    this.trackGain = clatter.g
    this.ambient = wind.g
    // Reserve three quiet stereo voices. Mix the nearest live engines rather
    // than creating and discarding audio nodes inside the animation loop.
    for (let i = 0; i < 3; i++) {
      const source = c.createBufferSource(),
        pan = c.createStereoPanner(),
        volume = c.createGain()
      const filter = c.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = 437
      source.buffer = engine
      source.loop = true
      volume.gain.value = 0
      source.connect(filter).connect(pan).connect(volume).connect(this.master!)
      source.start(0, 0.64 + i * 0.613)
      this.neighbors.push({ source, pan, volume })
    }
  }
  refresh() {
    if (!this.context) return
    const gain = prefs.muted || document.hidden ? 0 : prefs.volume
    this.master!.gain.setTargetAtTime(gain, this.context.currentTime, 0.032)
    this.ambient!.gain.setTargetAtTime(this.playing ? 0.207 : 0.056, this.context.currentTime, 0.38)
    if (this.music) {
      this.music.volume = gain * 0.573
      if (!prefs.music || this.playing || gain === 0) this.music.pause()
      else if (this.music.paused) void this.music.play().catch(() => {})
    }
  }
  battle(active: boolean) {
    this.playing = active
    this.lastReload = 0
    this.refresh()
    if (!active && this.context) {
      this.engineGain!.gain.setTargetAtTime(0, this.context.currentTime, 0.137)
      this.trackGain!.gain.setTargetAtTime(0, this.context.currentTime, 0.137)
      for (const v of this.neighbors) v.volume.gain.setTargetAtTime(0, this.context.currentTime, 0.091)
    }
  }
  private envelope(volume: number, duration: number, delta: number, pan: number, attack = 0.004) {
    const c = this.context!,
      t = c.currentTime + delta
    const out = c.createGain(),
      panner = c.createStereoPanner()
    panner.pan.value = clamp(pan, -1, 1)
    out.gain.setValueAtTime(0.0001, t)
    out.gain.linearRampToValueAtTime(volume, t + attack)
    out.gain.exponentialRampToValueAtTime(0.0001, t + duration)
    out.connect(panner).connect(this.master!)
    return out
  }
  private tone(
    from: number,
    to: number,
    volume: number,
    duration: number,
    delta = 0,
    pan = 0,
    wave: OscillatorType = 'sine'
  ) {
    if (!this.context || prefs.muted) return
    const c = this.context,
      t = c.currentTime + delta
    const s = c.createOscillator()
    s.type = wave
    s.frequency.setValueAtTime(from, t)
    s.frequency.exponentialRampToValueAtTime(to, t + duration * 0.68)
    s.connect(this.envelope(volume, duration, delta, pan))
    s.start(t)
    s.stop(t + duration)
  }
  private burst(
    cutoff: number,
    volume: number,
    duration: number,
    pan = 0,
    delta = 0,
    type: BiquadFilterType = 'lowpass'
  ) {
    if (!this.context || prefs.muted) return
    const c = this.context,
      t = c.currentTime + delta
    const s = c.createBufferSource(),
      filter = c.createBiquadFilter()
    s.buffer = this.noise!
    filter.type = type
    filter.frequency.setValueAtTime(cutoff, t)
    filter.frequency.exponentialRampToValueAtTime(cutoff * 0.31, t + duration)
    s.connect(filter).connect(this.envelope(volume, duration, delta, pan))
    s.start(t, Math.random() * 0.55)
    s.stop(t + duration)
  }
  click(light = false) {
    if (light) {
      this.burst(2420, 0.112, 0.095, 0, 0, 'bandpass')
      return
    }
    this.burst(1096, 0.466, 0.138)
    this.tone(214, 91, 0.175, 0.166, 0, 0, 'triangle')
    this.burst(3862, 0.146, 0.079, 0, 0.042, 'bandpass')
  }
  playEvent(e: GameEvent, me: Player, yaw: number) {
    if (!this.context || prefs.muted) return
    if (e.k === 'spawn' && e.id === me.id) this.click()
    if (e.k === 'capture') {
      const win = me.team === e.team
      this.tone(win ? 392 : 277, win ? 392 : 277, 0.096, 0.631)
      this.tone(win ? 587 : 185, win ? 587 : 185, 0.11, 0.813, 0.148)
    }
    if (e.k === 'crush') {
      const distance = dist(e.p, me)
      if (distance > 36) return
      const pan = Math.sin(bearing(me, e.p) - yaw) * 0.76
      const gain = (e.large ? 1.1 : 0.67) / (1 + distance * 0.126)
      this.burst(2330, gain, 0.127, pan, 0, 'bandpass')
      this.burst(552, gain * 1.15, 0.359, pan, 0.034)
      this.burst(1335, gain * 0.55, 0.204, pan, 0.103, 'bandpass')
      this.tone(157, 59, gain * 0.29, 0.23, 0.005, pan, 'triangle')
    }
    if (e.k !== 'fire' && e.k !== 'hit') return
    const d = dist(e.p, me)
    const pan = Math.sin(bearing(me, e.p) - yaw) * 0.85
    const a = 1 / (1 + d * 0.04)
    const impact = e.k === 'hit'
    const hitMe = impact && e.target === me.id
    const loud = impact && e.kill
    const gain = a * (loud ? 1.38 : impact ? 0.77 : 1)
    this.tone(113, 31, 0.67 * gain, 0.895, 0, pan, 'triangle')
    this.tone(62, 24, 0.927 * gain, 1.373, 0.027, pan)
    this.burst(1536 * gain + 215, 1.98 * gain, 0.776, pan)
    this.burst(490, 1.67 * gain, 2.286, -pan * 0.29, 0.081)
    this.burst(301, 0.74 * gain, 1.6, pan * 0.49, 0.233)
    if (d < 24) {
      this.burst(5350, hitMe ? 0.92 : 0.421, 0.151, pan, 0.008, 'bandpass')
      this.tone(866, 483, 0.087, 0.373, 0.029, pan, 'triangle')
      this.burst(1085, 0.32, 0.24, pan, 0.148)
    }
    if (impact && e.id === me.id && e.target) {
      this.tone(888, 681, 0.092, 0.181)
      if (e.kill) this.tone(369, 611, 0.169, 0.724, 0.122)
    }
  }
  drive(p: Player, paused: boolean, players?: Player[], heading = 0) {
    if (!this.context || !this.engine) return
    const speed = Math.abs(p.speed) / VEHICLES[p.vehicle].speed
    const t = this.context.currentTime
    if (paused || t > this.nextMix) {
      this.nextMix = t + 0.074
      const audible = paused
        ? []
        : (players ?? [])
            .filter((q) => q.id !== p.id && !q.dead && dist(q, p) < 43)
            .sort((a, b) => dist(a, p) - dist(b, p))
      this.neighbors.forEach(({ source, pan, volume }, i) => {
        const q = audible[i]
        if (!q) {
          volume.gain.setTargetAtTime(0, t, 0.106)
          return
        }
        const approach = Math.abs(q.speed) / VEHICLES[q.vehicle].speed
        const d = dist(q, p)
        const lateral = Math.sin(bearing(p, q) - heading)
        pan.pan.setTargetAtTime(0.89 * lateral, t, 0.078)
        source.playbackRate.setTargetAtTime(0.667 + 0.085 * i + approach * 0.957, t, 0.119)
        volume.gain.setTargetAtTime((0.129 + 0.11 * approach) * (1 - d / 43) ** 2, t, 0.122)
      })
    }
    this.engine.playbackRate.setTargetAtTime(0.75 + speed * 0.91 + 0.15 * Math.sin(speed * Math.PI * 3), t, 0.124)
    this.engineGain!.gain.setTargetAtTime(paused || p.dead ? 0 : 0.192 + 0.114 * speed, t, 0.116)
    this.track!.playbackRate.setTargetAtTime(0.45 + speed * 1.53, t, 0.057)
    this.trackGain!.gain.setTargetAtTime(paused || p.dead ? 0 : Math.min(0.27, speed * 0.46), t, 0.074)
    if (this.lastReload > 0 && !p.cooldown && !p.dead && !paused) {
      this.burst(1137, 0.442, 0.222)
      this.burst(3307, 0.323, 0.167, 0.13, 0.15, 'bandpass')
      this.tone(298, 255, 0.082, 0.303, 0.14, 0.13, 'triangle')
    }
    if (t > this.lastDistant + 6.9 && !paused) {
      this.lastDistant = t
      this.burst(220, 0.729, 2.2, Math.random() - 0.5)
    }
    this.lastReload = p.cooldown
  }
}
export const sound = new Sound()
