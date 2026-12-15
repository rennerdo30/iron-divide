import { movePlayer } from '../shared/game.js'
import { dist2, lerp, wrap } from '../shared/math.js'
import type { Field } from '../shared/maps.js'
import { STEP, type Input, type Player, type State } from '../shared/rules.js'

function approach(a: number, b: number, k: number) {
  return wrap(a + wrap(b - a) * k)
}

/** Keep the displayed pose separate from the authoritative state. A client may
 * predict only motion. Hits, cooldowns, spawns and scores come from the match. */
export class Playback {
  private visible = new Map<number, Player>()
  private unconfirmed: { seq: number; input: Input }[] = []
  private prediction?: Player
  seq = 0
  constructor(
    readonly field: Field,
    readonly id: number,
    readonly multiplayer: boolean
  ) {}
  confirm(state: State, ack: number) {
    this.unconfirmed = this.unconfirmed.filter((i) => i.seq > ack)
    const me = state.players.find((p) => p.id === this.id)
    if (!me || me.dead || state.time < 0 || state.winner !== null) {
      this.prediction = undefined
      this.unconfirmed = []
      return
    }
    this.prediction = { ...me }
    for (const c of this.unconfirmed) movePlayer(this.prediction, c.input, this.field, STEP)
  }
  input(i: Input) {
    const input = { ...i }
    this.unconfirmed.push({ seq: ++this.seq, input })
    if (this.unconfirmed.length > 10) this.unconfirmed.shift()
    if (this.prediction && this.unconfirmed.length < 10) movePlayer(this.prediction, input, this.field, STEP)
    return this.seq
  }
  reset() {
    this.unconfirmed = []
    this.prediction = undefined
    this.visible.clear()
  }
  interpolate(state: State, dt: number) {
    const players = state.players.map((t) => {
      const own = t.id === this.id
      const b = (own && this.prediction) || t
      const old = this.visible.get(t.id)
      const p = { ...t }
      if (old && old.deaths === t.deaths && !!old.dead === !!t.dead && dist2(b, old) < 100 && !t.dead) {
        const k = 1 - Math.exp(-dt * (this.multiplayer && !own ? 16 : 38))
        p.x = lerp(old.x, b.x, k)
        p.z = lerp(old.z, b.z, k)
        p.yaw = approach(old.yaw, b.yaw, k)
        p.aim = approach(old.aim, b.aim, k)
        p.slope = lerp(old.slope, b.slope, k)
      }
      this.visible.set(t.id, p)
      return p
    })
    for (const key of this.visible.keys()) if (!players.some((p) => p.id === key)) this.visible.delete(key)
    return { ...state, players }
  }
}
