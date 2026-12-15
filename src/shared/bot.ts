import { CAPTURE, type Field } from './maps.js'
import { bearing, clamp, dist, dist2, wrap, type Point } from './math.js'
import { SHOT_SPEED, idle, type Player, type Input, type Rules, type State } from './rules.js'
import { getNavigator } from './navigation.js'

const skill = {
  rookie: { wait: 1.75, deviation: 0.096, pace: 0.73 },
  regular: { wait: 0.96, deviation: 0.052, pace: 0.89 },
  veteran: { wait: 0.45, deviation: 0.022, pace: 1 },
}

export class Bot {
  private route: Point[] = []
  private goal = -1
  private focus = 0
  private ready = 0
  private error = 0
  private refresh = 0
  private nextPath = 0
  private nextPick = 0
  private stuck = 0
  private retreat = 0
  private last: Point = { x: 0, z: 0 }
  private input = idle(0)
  private brain = 0
  private readonly offset: Point

  constructor(
    private role: number,
    private rnd: () => number
  ) {
    this.offset = { x: (rnd() - 0.5) * 11, z: (rnd() - 0.5) * 11 }
  }

  decide(p: Player, state: State, field: Field, rules: Rules): Input {
    const now = state.time
    if (now < this.brain) return this.input
    this.brain = now + 0.095 + this.rnd() * 0.045
    const config = skill[rules.difficulty]
    const nav = getNavigator(field)
    let target: Player | undefined,
      value = Infinity,
      range = 0
    let closest: Player | undefined,
      nearest = Infinity
    const high = field.y(p.x, p.z) + 2.3
    for (const t of state.players) {
      if (t.team === p.team || t.dead > 0 || t.shield > 0) continue
      const d = dist(p, t)
      if (d < nearest) {
        closest = t
        nearest = d
      }
      const cost = d * (this.focus === t.id ? 0.65 : 1)
      if (d > 115 || cost >= value) continue
      if (field.trace({ x: p.x, z: p.z, y: high }, { x: t.x, z: t.z, y: field.y(t.x, t.z) + 1.45 }) < 0.999)
        continue
      target = t
      value = cost
      range = d
    }
    const clash = rules.mode === 'clash'
    const zones = state.zones
    const current = zones[this.goal]
    if (!current || now >= this.nextPick || (current.owner === p.team && !current.contested && !clash)) {
      const first = (p.team ? [1, 2, 0, 2, 1] : [1, 0, 2, 0, 1])[this.role % 5]
      let goal = first,
        best = Infinity
      if (now > 12 || clash) {
        for (let i = 0; i < zones.length; i++) {
          const z = zones[i]
          const cost =
            dist(p, z) +
            (z.owner === p.team ? (z.contested ? 14 : 240) : 0) +
            (i === first ? -35 : 0) +
            this.rnd() * 22
          if (cost < best) {
            goal = i
            best = cost
          }
        }
      }
      if (goal !== this.goal) this.nextPath = 0
      this.goal = goal
      this.nextPick = now + 4 + this.rnd() * 2
    }
    const z = zones[this.goal]
    const dest = clash && closest ? closest : z
    const onPoint = !clash && dist(p, z) < CAPTURE - 2
    const stop =
      (onPoint && z.owner !== p.team) ||
      (!!target && range < (clash ? 44 : 27)) ||
      (!clash && onPoint && z.owner === p.team && zones.every((q) => q.owner === p.team))
    if (now >= this.nextPath) {
      const offset = { x: dest.x + this.offset.x, z: dest.z + this.offset.z }
      this.route = nav.path(p, field.blocked(offset.x, offset.z, 2.6) ? { x: dest.x, z: dest.z } : offset)
      this.nextPath = now + (clash ? 1 : 2.8) + this.rnd() * 0.6
    }
    while (this.route.length > 1 && (dist2(p, this.route[0]) < 9 || nav.clear(p, this.route[1]))) this.route.shift()
    const waypoint = this.route[0] ?? dest
    const turn = wrap(bearing(p, waypoint) - p.yaw)
    const input = idle(p.yaw)
    input.steer = clamp(turn * 2.7, -1, 1)
    input.move = stop ? 0 : config.pace * clamp(1.22 - Math.abs(turn) * 1.05, 0, 1)
    if (stop) input.brake = true
    for (const friend of state.players) {
      if (friend === p || friend.dead > 0 || dist2(p, friend) > 7 ** 2) continue
      const side = wrap(bearing(p, friend) - p.yaw)
      if (Math.abs(side) < 1.05 && input.move > 0) input.steer = side >= 0 ? -1 : 1
    }
    if (dist2(p, this.last) > 1 || stop || input.move < 0.2) {
      this.stuck = now
      this.last = { x: p.x, z: p.z }
    } else if (now - this.stuck > 1.25) {
      this.retreat = now + 0.86
      this.stuck = now
      this.nextPath = this.retreat
    }
    if (this.retreat > now) {
      input.move = -0.8
      input.steer = p.id % 2 ? -0.9 : 0.9
      input.brake = false
    }
    if (target) {
      if (this.focus !== target.id) {
        this.ready = now + config.wait * (0.75 + this.rnd() * 0.75)
        this.focus = target.id
        this.refresh = 0
      }
      if (now >= this.refresh) {
        this.refresh = now + 1.1
        this.error = (this.rnd() + this.rnd() - 1) * config.deviation * 2
      }
      const advance = ((target.speed * range) / SHOT_SPEED) * config.pace
      input.aim =
        bearing(p, { x: target.x + Math.sin(target.yaw) * advance, z: target.z - Math.cos(target.yaw) * advance }) +
        this.error
      input.slope = (field.y(target.x, target.z) + 1.5 - high) / Math.max(1, range)
      input.fire = now >= this.ready && Math.abs(wrap(input.aim - p.aim)) < 0.075
      if (input.fire && p.cooldown < 0.11) this.ready = now + config.wait * (1.5 + this.rnd() * 1.15)
    } else this.focus = 0
    this.input = input
    return input
  }
}
