import { randomBytes, randomInt } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { WebSocket, WebSocketServer } from 'ws'
import { Match } from '../shared/game.js'
import {
  DEFAULT_RULES,
  STEP,
  SNAPSHOT_HZ,
  inputOf,
  profileOf,
  rulesOf,
  uniqueName,
  type Input,
  type Member,
  type Profile,
  type Reply,
  type Request,
  type Room,
  type Rules,
} from '../shared/rules.js'
import type { Team } from '../shared/maps.js'

type Game = Room & {
  match?: Match
  participants: Map<number, Seat>
  inputs: Map<number, Input>
}
type Seat = {
  token: string
  game: Game
  id: number
  client?: Client
  expires: number
  lastInput: number
  seq: number
  tap: boolean
}
type Client = { ws: WebSocket; seat?: Seat; alive: boolean }
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const code = () => Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('')
const token = () => randomBytes(24).toString('hex')
export const GRACE = 18_000
const MAX_BACKLOG = 256 * 1024
const info = (g: Game): Room => ({
  code: g.code,
  host: g.host,
  roster: g.roster,
  rules: g.rules,
  open: g.open,
  phase: g.phase,
})
function send(c: Client, data: Reply) {
  if (c.ws.readyState !== WebSocket.OPEN) return
  if (c.ws.bufferedAmount > MAX_BACKLOG) return c.ws.terminate()
  c.ws.send(JSON.stringify(data))
}
function broadcast(g: Game, reply: Reply) {
  for (const seat of g.participants.values()) if (seat.client) send(seat.client, reply)
}
function error(c: Client, message: string, fatal = false) {
  send(c, { k: 'error', message, fatal })
}
function roomChange(g: Game) {
  broadcast(g, { k: 'room', room: info(g) })
}
function count(g: Game, team: Team) {
  return g.roster.filter((p) => p.team === team).length
}
function canStart(g: Game) {
  return g.rules.fill || (count(g, 0) && count(g, 1))
}
function start(g: Game) {
  g.match = new Match(g.rules, g.roster, (g.match?.state.round ?? 0) + 1, randomInt(0x7fffffff))
  g.phase = 'battle'
  g.inputs.clear()
  // Each browser creates a new prediction buffer for the new round.
  for (const seat of g.participants.values()) {
    seat.seq = 0
    seat.lastInput = 0
    seat.tap = false
  }
  roomChange(g)
}
function sync(seat: Seat) {
  const { game: g, client } = seat
  if (!client) return
  send(client, { k: 'welcome', room: info(g), id: seat.id, token: seat.token })
  if (g.match && g.phase !== 'lobby') send(client, { k: 'state', state: g.match.state, events: [], seq: seat.seq })
}

export class Arena {
  readonly wss = new WebSocketServer({ noServer: true, maxPayload: 2048, perMessageDeflate: false })
  readonly games = new Map<string, Game>()
  readonly clients = new Set<Client>()
  private next = 1
  private ticks = 0
  private timer: NodeJS.Timeout
  private heartbeat: NodeJS.Timeout

  constructor(private readonly maxRooms = 24) {
    this.wss.on('connection', (ws) => this.connect(ws))
    let previous = performance.now(),
      carry = 0
    this.timer = setInterval(() => {
      const now = performance.now()
      carry += Math.min((now - previous) / 1000, 0.25)
      previous = now
      while (carry >= STEP) {
        this.tick()
        carry -= STEP
      }
    }, 12)
    this.heartbeat = setInterval(() => {
      for (const c of this.clients) {
        if (!c.alive) c.ws.terminate()
        else {
          c.alive = false
          c.ws.ping()
          send(c, { k: 'status', online: this.clients.size })
        }
      }
    }, 12_000)
  }

  close() {
    clearInterval(this.timer)
    clearInterval(this.heartbeat)
    for (const c of this.clients) c.ws.terminate()
    this.wss.close()
    this.games.clear()
  }

  private connect(ws: WebSocket) {
    const c: Client = { ws, alive: true }
    this.clients.add(c)
    const update = () => {
      for (const peer of this.clients) if (!peer.seat) send(peer, { k: 'status', online: this.clients.size })
    }
    update()
    let capacity = 120,
      actions = 16,
      last = Date.now()
    ws.on('pong', () => {
      c.alive = true
    })
    ws.on('error', () => ws.terminate())
    ws.on('close', () => {
      this.clients.delete(c)
      if (c.seat?.client === c) {
        c.seat.game.inputs.delete(c.seat.id)
        c.seat.client = undefined
        c.seat.expires = Date.now() + GRACE
      }
      update()
    })
    ws.on('message', (data, binary) => {
      const now = Date.now()
      const elapsed = Math.max(0, now - last)
      capacity = Math.min(120, capacity + elapsed * 0.075) - 1
      actions = Math.min(16, actions + elapsed * 0.004)
      last = now
      if (binary || capacity < 0) return ws.close(1008)
      let r: Request
      try {
        r = JSON.parse(data.toString())
      } catch {
        return ws.close(1007)
      }
      if (!r || typeof r.k !== 'string') return
      // Lobby changes are much more expensive than a single frame of controls.
      if (r.k !== 'input' && r.k !== 'ping' && r.k !== 'leave' && --actions < 0)
        return ws.close(1008, 'Too many room actions')
      this.handle(c, r)
    })
  }

  private newGame(c: Client, profile: Profile, rules: Rules, open: boolean) {
    if (this.games.size >= this.maxRooms) return error(c, 'All rooms are busy. Try again shortly.')
    let key = code()
    while (this.games.has(key)) key = code()
    const game: Game = {
      code: key,
      rules,
      host: 0,
      roster: [],
      open,
      phase: 'lobby',
      participants: new Map(),
      inputs: new Map(),
    }
    this.games.set(key, game)
    this.join(c, game, profile)
  }

  private join(c: Client, g: Game, profile: Profile) {
    const team: Team = count(g, 0) > count(g, 1) ? 1 : 0
    if (count(g, team) >= g.rules.size) return error(c, 'This room is full.')
    if (g.phase === 'result') return error(c, 'This round just ended. Wait for the host to reopen the room.')
    const id = this.next++
    const m: Member = { ...profileOf(profile), id, team, bot: false }
    m.name = uniqueName(m.name, g.phase === 'battle' && g.match ? g.match.state.players : g.roster)
    g.roster.push(m)
    if (!g.host) g.host = id
    const seat: Seat = { id, client: c, game: g, token: token(), expires: 0, lastInput: 0, seq: 0, tap: false }
    c.seat = seat
    g.participants.set(id, seat)
    if (g.phase === 'battle' && g.match) {
      const bot = g.match.state.players.find((p) => p.bot && p.team === team)
      if (bot) g.match.remove(bot.id)
      g.match.add(m)
    }
    sync(seat)
    if (g.open && g.phase === 'lobby') start(g)
    else roomChange(g)
  }

  private leave(seat: Seat) {
    const { game: g, id } = seat
    if (seat.client) seat.client.seat = undefined
    g.participants.delete(id)
    g.inputs.delete(id)
    g.roster = g.roster.filter((p) => p.id !== id)
    if (!g.roster.length) {
      this.games.delete(g.code)
      return
    }
    if (g.host === id) g.host = g.roster.find((p) => g.participants.get(p.id)?.client)?.id ?? g.roster[0].id
    if (g.match && g.phase === 'battle') {
      const old = g.match.state.players.find((p) => p.id === id)
      g.match.remove(id)
      if (old && g.rules.fill) {
        let botId = -1
        while (g.match.state.players.some((p) => p.id === botId)) botId--
        const name = uniqueName('Echo ' + -botId, g.match.state.players)
        g.match.add({ id: botId, team: old.team, vehicle: old.vehicle, paint: old.paint, name, bot: true })
      }
      if (!canStart(g)) g.phase = 'lobby'
    }
    roomChange(g)
  }

  private handle(c: Client, r: Request) {
    if (r.k === 'ping' && Number.isFinite(r.t)) return send(c, { k: 'pong', t: r.t })
    if (!c.seat) {
      if (r.k === 'resume') {
        const g = this.games.get(r.code)
        const seat = g && [...g.participants.values()].find((p) => p.token === r.token)
        if (!seat || (!seat.client && Date.now() > seat.expires))
          return error(c, 'Your seat has expired. Join the room again.', true)
        if (seat.client) {
          seat.client.seat = undefined
          seat.client.ws.close(4001, 'Session moved')
        }
        seat.client = c
        seat.token = token()
        seat.seq = 0
        seat.game.inputs.delete(seat.id)
        seat.tap = false
        c.seat = seat
        sync(seat)
        return
      }
      if (r.k === 'create') return this.newGame(c, r.profile, rulesOf(r.rules), false)
      if (r.k === 'join') {
        const g = this.games.get(typeof r.code === 'string' ? r.code.toUpperCase().trim() : '')
        if (!g || g.open) return error(c, 'Room not found. Check the six-character code.')
        return this.join(c, g, r.profile)
      }
      if (r.k === 'public') {
        const existing = [...this.games.values()].find(
          (g) =>
            g.open && g.phase === 'battle' && g.roster.length < g.rules.size * 2 && (g.match?.state.time ?? 0) < 210
        )
        if (existing) return this.join(c, existing, r.profile)
        const map = randomInt(3) === 0 ? 'winter' : 'bocage'
        return this.newGame(c, r.profile, { ...DEFAULT_RULES, map }, true)
      }
      return
    }
    const seat = c.seat
    const { game: g, id } = seat
    if (r.k === 'leave') return this.leave(seat)
    if (r.k === 'input') {
      const input = inputOf(r.input)
      if (g.phase === 'battle' && input && Number.isSafeInteger(r.seq) && r.seq > seat.seq) {
        if (input.fire && !g.inputs.get(id)?.fire) seat.tap = true
        g.inputs.set(id, input)
        seat.seq = r.seq
        seat.lastInput = Date.now()
      }
      return
    }
    if (g.open) return
    if (r.k === 'team' && g.phase === 'lobby') {
      const me = g.roster.find((p) => p.id === id)!
      const other = me.team ? 0 : 1
      if (count(g, other) >= g.rules.size) return error(c, 'That team is full.')
      me.team = other
      return roomChange(g)
    }
    if (g.host !== id) return error(c, 'Only the host can change this room.')
    if (r.k === 'rules' && g.phase === 'lobby') {
      const next = rulesOf(r.rules)
      if (next.size < Math.max(count(g, 0), count(g, 1))) return error(c, 'Switch teams before reducing team size.')
      g.rules = next
      roomChange(g)
    } else if (r.k === 'start' && g.phase !== 'battle') {
      if (!canStart(g)) return error(c, 'Invite a player to the other team or enable bots.')
      start(g)
    } else if (r.k === 'back' && g.phase === 'result') {
      g.phase = 'lobby'
      roomChange(g)
    }
  }

  tick() {
    this.ticks++
    const now = Date.now()
    for (const g of this.games.values()) {
      for (const seat of g.participants.values()) {
        if (!seat.client && now >= seat.expires) this.leave(seat)
        if (now - seat.lastInput > 450) g.inputs.delete(seat.id)
      }
      if (!g.match || g.phase !== 'battle' || !g.participants.size) continue
      // A quick tap and its release can both arrive between simulation ticks.
      // Merge the edge for one tick without changing the last held controls.
      let sampled = g.inputs
      for (const s of g.participants.values()) {
        if (!s.tap) continue
        s.tap = false
        const input = g.inputs.get(s.id)
        if (input && !input.fire) {
          if (sampled === g.inputs) sampled = new Map(g.inputs)
          sampled.set(s.id, { ...input, fire: true })
        }
      }
      g.match.step(sampled)
      const state = g.match.state
      const end = state.winner !== null
      if (!end && this.ticks % Math.round(1 / (STEP * SNAPSHOT_HZ))) continue
      const events = g.match.takeEvents()
      const payload = JSON.stringify({ k: 'state', state, events }, (_, v) =>
        typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 10000) / 10000 : v
      ).slice(0, -1)
      for (const s of g.participants.values()) {
        const ws = s.client?.ws
        if (ws?.readyState === WebSocket.OPEN && (end || ws.bufferedAmount < 200_000)) {
          ws.send(payload + ',"seq":' + s.seq + '}')
        }
      }
      if (end) {
        g.phase = 'result'
        roomChange(g)
      }
    }
  }
}
