import { Match } from '../shared/game.js'
import {
  STEP,
  idle,
  type GameEvent,
  type Input,
  type Player,
  type Reply,
  type Rules,
  type State,
} from '../shared/rules.js'
import { Controls } from './controls.js'
import { sound } from './audio.js'
import { Hud, hudPage } from './hud.js'
import { prefs, save } from './prefs.js'
import { Playback } from './sync.js'
import { World } from './graphics/world.js'
import type { Link } from './link.js'
import type { WebGLRenderer } from 'three'

type Packet = Extract<Reply, { k: 'state' }>
export class Battle {
  readonly world: World
  private ctl: Controls
  private hud: Hud
  private playback: Playback
  private match?: Match
  private run = 0
  private state?: State
  private inputs = new Map<number, Input>()
  private last = 0
  private carry = 0
  private ready = false
  private loaded = false
  private done = false
  private canceled = false
  private events: GameEvent[] = []
  private heading?: number
  paused = false
  get current() {
    return this.state
  }
  constructor(
    gl: WebGLRenderer,
    host: HTMLElement,
    readonly rules: Rules,
    readonly id: number,
    private link: Link | undefined,
    private onPause: () => void,
    private onEnd: (s: State, p: Player) => void,
    private onReady: () => void,
    private onError: (e: unknown) => void
  ) {
    host.innerHTML = hudPage(rules)
    host.style.visibility = 'hidden'
    this.world = new World(gl, rules)
    this.ctl = new Controls(gl.domElement, host, () => this.onPause())
    this.hud = new Hud(host, rules)
    this.playback = new Playback(this.world.field, id, !!link)
    if (!link) {
      this.match = new Match(
        rules,
        [{ ...prefs.profile, id, team: 0, bot: false }],
        prefs.trials + 1,
        Math.floor(Math.random() * 1000000)
      )
      this.state = this.match.state
      this.hud.setSession('SOLO   /   ' + rules.size + 'v' + rules.size)
    }
  }
  setSession(label: string) {
    this.hud.setSession(label)
  }
  async start() {
    try {
      await this.world.prepare()
      if (this.canceled) {
        this.world.dispose()
        return
      }
      this.loaded = true
      this.run = requestAnimationFrame(this.frame)
    } catch (err) {
      this.world.dispose()
      if (!this.canceled) this.onError(err)
    }
  }
  resize() {
    this.world.resize()
    this.hud.resize()
  }
  receive(m: Packet) {
    if (this.done || !this.link) return
    this.state = m.state
    this.playback.confirm(m.state, m.seq)
    if (this.ready) this.events.push(...m.events)
  }
  reconnect() {
    this.playback.reset()
    this.carry = 0
  }
  pause() {
    if (this.done || this.paused) return
    this.paused = true
    this.ctl.suspend()
    if (this.link) this.link.send({ k: 'input', seq: ++this.playback.seq, input: idle(this.ctl.yaw) })
    const p = this.state?.players.find((q) => q.id === this.id)
    if (p) sound.drive(p, true)
  }
  resume() {
    if (!this.paused) return
    this.paused = false
    this.ctl.enabled = true
    this.ctl.lock()
    this.last = performance.now()
  }
  dispose() {
    this.canceled = true
    cancelAnimationFrame(this.run)
    this.ctl.dispose()
    if (this.loaded) this.world.dispose()
    sound.battle(false)
  }
  private frame = (now: number) => {
    if (this.done || this.canceled) return
    this.run = requestAnimationFrame(this.frame)
    try {
      this.tick(now)
    } catch (e) {
      this.onError(e)
    }
  }
  private tick(now: number) {
    const dt = Math.max(0.001, Math.min(0.14, (now - (this.last || now - 16)) / 1000))
    this.last = now
    if (!this.state || (this.paused && !this.link)) return
    const s = this.playback.interpolate(this.state, dt)
    const me = s.players.find((q) => q.id === this.id)
    if (!me) return
    if (this.heading === undefined) {
      this.ctl.reset(me.aim)
      this.heading = me.aim
    }
    if (s.winner !== null) {
      this.done = true
      cancelAnimationFrame(this.run)
      this.ctl.suspend()
      sound.battle(false)
      this.onEnd(s, me)
      return
    }
    for (const e of this.events) {
      if (e.k === 'spawn' && e.id === me.id) this.ctl.reset(me.aim)
      this.world.event(e, this.id)
      this.hud.event(e, s, me)
      sound.playEvent(e, me, this.ctl.yaw)
    }
    this.events = []
    const input = this.ctl.sample(dt, me.yaw)
    this.world.draw(dt, me, s, this.ctl, input)
    this.hud.draw(s, me, this.world, this.ctl)
    if (!this.ready) {
      this.ready = true
      this.ctl.enabled = true
      this.onReady()
      prefs.trials++
      save()
      sound.battle(true)
      this.last = performance.now()
      return
    }
    sound.drive(me, this.paused, s.players, this.ctl.yaw)
    this.carry += dt
    while (this.carry >= STEP) {
      this.carry -= STEP
      if (this.link) {
        if (!this.paused && this.link.up) this.link.send({ k: 'input', seq: this.playback.input(input), input })
      } else {
        this.inputs.set(this.id, input)
        this.match!.step(this.inputs)
        this.events.push(...this.match!.takeEvents())
      }
      this.ctl.consume()
    }
  }
}
