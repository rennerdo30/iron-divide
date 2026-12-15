import { Bot } from './bot.js'
import { getRoadside } from './roadside.js'
import { CAPTURE, LIMIT, RADIUS, getField, spawnPoint, type Field } from './maps.js'
import { clamp, dist2, lerp, random, turnTo, wrap, type Vec3 } from './math.js'
import {
  MODE,
  RESPAWN,
  ROUND_SECONDS,
  SHOT_SPEED,
  STEP,
  VEHICLES,
  WARMUP,
  idle,
  uniqueName,
  type GameEvent,
  type Input,
  type Member,
  type Player,
  type Rules,
  type Shot,
  type State,
} from './rules.js'

const NAMES = ['Finch', 'Gable', 'Badger', 'Sable', 'Mercer', 'Rivet', 'Doyle', 'Frost', 'Brook', 'Archer']
export function fillRoster(humans: Member[], rules: Rules) {
  const roster = humans.slice()
  if (rules.fill) {
    for (const team of [0, 1] as const) {
      for (let slot = humans.filter((p) => p.team === team).length; slot < rules.size; slot++) {
        const n = team * 5 + slot
        roster.push({
          name: uniqueName(NAMES[n], roster),
          id: -(n + 1),
          team,
          bot: true,
          vehicle: (['vanguard', 'kestrel', 'bastion', 'kestrel', 'vanguard'] as const)[slot],
          paint: rules.map === 'winter' ? (n % 2 ? 3 : 2) : team ? 2 : n % 3 ? 0 : 4,
        })
      }
    }
  }
  return roster
}

export function movePlayer(p: Player, input: Input, f: Field, dt: number) {
  const stats = VEHICLES[p.vehicle]
  const speed = input.brake ? 0 : input.move * stats.speed * (input.move < 0 ? 0.62 : 1)
  const accel = input.brake ? 27 : !input.move || input.move * p.speed < 0 ? 12.4 : stats.speed * 0.74
  p.speed += clamp(speed - p.speed, -accel * dt, accel * dt)
  p.yaw = wrap(p.yaw + input.steer * dt * stats.turn * (1 - 0.23 * Math.abs(p.speed / stats.speed)))
  p.aim = turnTo(p.aim, input.aim, dt * stats.track)
  p.slope += clamp(input.slope - p.slope, -dt * 1.4, dt * 1.4)
  const startX = p.x,
    startZ = p.z
  p.x += Math.sin(p.yaw) * p.speed * dt
  p.z -= Math.cos(p.yaw) * p.speed * dt
  f.resolve(p)
  if ((p.x - startX) ** 2 + (p.z - startZ) ** 2 < (p.speed * dt * 0.3) ** 2) p.speed *= 0.42
}

export function pilotHeight(p: Player) {
  return 2.32 * VEHICLES[p.vehicle].scale
}

export class Match {
  readonly state: State
  readonly field: Field
  private readonly roadside: ReturnType<typeof getRoadside>
  private readonly ai = new Map<number, Bot>()
  private readonly events: GameEvent[] = []
  private readonly slots = new Map<number, number>()
  private nextShot = 1
  private scoreIn = 1
  private readonly rnd: () => number
  constructor(
    readonly rules: Rules,
    roster: Member[],
    round = 1,
    seed = 1138
  ) {
    this.field = getField(rules.map)
    this.roadside = getRoadside(this.field)
    this.rnd = random(seed + round * 53)
    this.state = {
      round,
      time: -WARMUP,
      players: [],
      score: [0, 0],
      shots: [],
      winner: null,
      fallen: this.roadside.empty(),
      zones: this.field.centers.map((point) => ({
        ...point,
        owner: -1,
        progress: 0,
        contested: false,
        presence: 0,
      })),
    }
    for (const m of fillRoster(roster, rules)) this.add(m)
  }
  private place(p: Player, fresh: boolean) {
    const slot = this.slots.get(p.id)!
    const yaw = p.team ? Math.PI : 0
    let pos = spawnPoint(p.team, slot)
    for (let offset = 0; offset < 11; offset++) {
      pos = spawnPoint(p.team, slot, offset + (fresh ? 0 : 2 * p.deaths))
      if (
        !this.field.blocked(pos.x, pos.z, RADIUS) &&
        !this.state.players.some((t) => t !== p && !t.dead && dist2(t, pos) < 6.5 ** 2)
      )
        break
    }
    Object.assign(p, pos, {
      yaw,
      aim: yaw,
      slope: 0,
      hp: VEHICLES[p.vehicle].hp,
      speed: 0,
      cooldown: 0,
      dead: 0,
      shield: fresh ? 2 : 4,
    })
    if (p.bot) this.ai.set(p.id, new Bot(slot, random(Math.floor(this.rnd() * 0xffffffff))))
    if (!fresh) this.events.push({ k: 'spawn', id: p.id })
  }
  add(m: Member) {
    const p = { ...m, kills: 0, deaths: 0, caps: 0, damage: 0 } as Player
    const slots = this.state.players.filter((t) => t.team === p.team).map((t) => this.slots.get(t.id))
    let slot = 0
    while (slots.includes(slot)) slot++
    this.slots.set(p.id, slot)
    this.place(p, this.state.time <= 0)
    this.state.players.push(p)
    return p
  }
  remove(id: number) {
    this.state.players = this.state.players.filter((p) => p.id !== id)
    this.state.shots = this.state.shots.filter((s) => s.owner !== id)
    this.slots.delete(id)
    this.ai.delete(id)
  }
  takeEvents() {
    return this.events.splice(0)
  }

  private fire(p: Player) {
    const stats = VEHICLES[p.vehicle]
    p.cooldown = stats.delay
    p.shield = 0
    const x = p.x,
      z = p.z,
      y = this.field.y(x, z) + pilotHeight(p)
    const sx = Math.sin(p.aim),
      sz = -Math.cos(p.aim)
    const start = { x, y, z }
    const end = { x: x + sx * 4.5, y: y + p.slope * 4.5, z: z + sz * 4.5 }
    this.events.push({ k: 'fire', id: p.id, p: end, aim: p.aim, slope: p.slope })
    const shot: Shot = {
      ...start,
      owner: p.id,
      team: p.team,
      id: this.nextShot++,
      damage: stats.power,
      vx: sx * SHOT_SPEED,
      vy: p.slope * SHOT_SPEED,
      vz: sz * SHOT_SPEED,
      life: 2.15,
    }
    if (!this.fly(shot, 4.5 / SHOT_SPEED)) this.state.shots.push(shot)
  }

  private fly(s: Shot, dt: number) {
    s.life -= dt
    const dx = s.vx * dt,
      dz = s.vz * dt
    const end = { x: s.x + dx, y: s.y + s.vy * dt, z: s.z + dz }
    const len2 = dx * dx + dz * dz
    let stop = this.field.trace(s, end)
    let hit: Player | undefined
    for (const t of this.state.players) {
      if (t.dead > 0 || t.team === s.team) continue
      const a = s.x - t.x,
        b = s.z - t.z
      const dot = a * dx + b * dz,
        r = 2.32 * VEHICLES[t.vehicle].scale
      const discriminant = dot * dot - len2 * (a * a + b * b - r * r)
      if (discriminant < 0) continue
      const root = Math.sqrt(discriminant)
      const u = Math.max(0, (-dot - root) / len2)
      if (u > stop || -dot + root < 0) continue
      const high = lerp(s.y, end.y, u) - this.field.y(t.x, t.z)
      if (high < -0.4 || high > 3.15 * VEHICLES[t.vehicle].scale) continue
      hit = t
      stop = u
    }
    const p: Vec3 = { x: s.x + dx * stop, z: s.z + dz * stop, y: lerp(s.y, end.y, stop) }
    Object.assign(s, p)
    if (hit || stop < 1 || s.life <= 0 || Math.max(Math.abs(p.x), Math.abs(p.z)) > LIMIT + 30) {
      const damage = hit && hit.shield <= 0 ? Math.min(s.damage, hit.hp) : 0
      if (hit && damage) {
        const source = this.state.players.find((player) => player.id === s.owner)
        if (source) source.damage += damage
        hit.hp -= damage
        if (hit.hp <= 0) {
          hit.dead = RESPAWN
          hit.deaths++
          hit.speed = 0
          if (source) source.kills++
          this.state.score[s.team] += this.rules.mode === 'clash' ? 1 : 5
        }
      }
      this.events.push({ k: 'hit', p, id: s.owner, target: hit?.id ?? 0, damage, kill: hit?.hp === 0 })
      return true
    }
    return false
  }

  private sectors() {
    const { zones, players, score } = this.state
    this.scoreIn -= STEP
    const tick = this.scoreIn <= 0
    if (tick) this.scoreIn += 1
    for (let i = 0; i < zones.length; i++) {
      const z = zones[i]
      const present = players.filter((t) => !t.dead && dist2(t, z) <= CAPTURE * CAPTURE)
      const a = present.filter((t) => t.team === 0).length,
        b = present.length - a
      z.contested = a > 0 && b > 0
      z.presence = a - b
      if (!z.contested && present.length) {
        const team = present[0].team
        const before = z.owner
        z.progress = clamp(
          z.progress + ((team ? -1 : 1) * STEP * Math.min(1.8, 1 + 0.34 * (present.length - 1))) / 4,
          -1,
          1
        )
        if ((z.owner === 0 && z.progress <= 0) || (z.owner === 1 && z.progress >= 0)) z.owner = -1
        if (Math.abs(z.progress) >= 1) z.owner = z.progress > 0 ? 0 : 1
        if (before !== z.owner && z.owner === team) {
          for (const p of present) p.caps++
          this.events.push({ k: 'capture', zone: i, team })
        }
      } else if (!present.length && z.owner !== -1) {
        z.progress = clamp(z.progress + ((z.owner ? -1 : 1) * STEP) / 8, -1, 1)
      }
      if (tick && z.owner !== -1 && !z.contested) score[z.owner]++
    }
  }

  step(inputs: ReadonlyMap<number, Input>) {
    const { state, field } = this
    if (state.winner !== null) return
    state.time += STEP
    if (state.time < 0) return
    for (const p of state.players) {
      if (p.dead > 0) {
        p.dead = Math.max(0, p.dead - STEP)
        if (!p.dead) this.place(p, false)
        continue
      }
      const input = this.ai.get(p.id)?.decide(p, state, field, this.rules) ?? inputs.get(p.id) ?? idle(p.aim)
      p.shield = Math.max(0, p.shield - STEP)
      p.cooldown = Math.max(0, p.cooldown - STEP)
      movePlayer(p, input, field, STEP)
      this.roadside.cross(p, state.fallen, this.events)
      if (input.fire && p.cooldown <= 0) this.fire(p)
    }
    for (let i = 0; i < state.players.length; i++) {
      const a = state.players[i]
      if (a.dead) continue
      for (let j = 0; j < i; j++) {
        const b = state.players[j]
        if (b.dead || dist2(a, b) >= RADIUS ** 2 * 4) continue
        const d = Math.sqrt(dist2(a, b))
        const push = RADIUS - d / 2
        const x = d ? (push * (a.x - b.x)) / d : push,
          z = d ? (push * (a.z - b.z)) / d : 0
        a.x += x
        a.z += z
        b.x -= x
        b.z -= z
        field.resolve(a)
        field.resolve(b)
      }
    }
    for (let i = state.shots.length - 1; i >= 0; i--) {
      if (this.fly(state.shots[i], STEP)) state.shots.splice(i, 1)
    }
    if (this.rules.mode === 'conquest') this.sectors()
    const [a, b] = state.score,
      goal = MODE[this.rules.mode].goal
    if (a >= goal || b >= goal || state.time >= ROUND_SECONDS) {
      state.winner = a === b ? -1 : a > b ? 0 : 1
      state.score = [Math.min(a, goal), Math.min(b, goal)]
    }
  }
}
