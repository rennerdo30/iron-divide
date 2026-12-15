import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { test, type TestContext } from 'node:test'
import { WebSocket } from 'ws'
import { gameServer, type ServerOptions } from '../src/server/http.js'
import { DEFAULT_RULES, idle, type Profile, type Reply, type Request } from '../src/shared/rules.js'

const profile: Profile = { name: 'Baker', vehicle: 'vanguard', paint: 0 }
async function setup(t: TestContext, options: ServerOptions = {}) {
  const game = await gameServer(false, options)
  game.http.listen(0, '127.0.0.1')
  await once(game.http, 'listening')
  const port = game.http.address()
  assert.ok(port && typeof port !== 'string')
  const url = 'ws://127.0.0.1:' + port.port + '/live'
  t.after(async () => game.close())
  async function connect() {
    const ws = new WebSocket(url)
    const messages: Reply[] = []
    ws.on('message', (buf) => messages.push(JSON.parse(buf.toString())))
    await once(ws, 'open')
    const send = (r: Request) => ws.send(JSON.stringify(r))
    async function take<K extends Reply['k']>(k: K, filter?: (r: Extract<Reply, { k: K }>) => boolean) {
      const start = Date.now()
      while (Date.now() - start < 2500) {
        const index = messages.findIndex((r) => r.k === k && (!filter || filter(r as Extract<Reply, { k: K }>)))
        if (index !== -1) return messages.splice(index, 1)[0] as Extract<Reply, { k: K }>
        await new Promise((r) => setTimeout(r, 5))
      }
      throw Error('No response for ' + k + ' after ' + messages.map((s) => s.k).join(', '))
    }
    return { ws, take, send }
  }
  return { connect, game, url }
}

test('private game owns movement, guards host controls, supports resumption and host succession', async (t) => {
  const { connect, game } = await setup(t)
  const a = await connect(),
    b = await connect()
  a.send({ k: 'create', profile, rules: { ...DEFAULT_RULES, fill: false } })
  const host = await a.take('welcome')
  const code = host.room.code
  a.send({ k: 'start' })
  assert.match((await a.take('error')).message, /Invite/)
  b.send({ k: 'join', profile: { ...profile, name: 'Fox' }, code })
  const guest = await b.take('welcome')
  assert.notEqual(guest.room.roster[1].team, host.room.roster[0].team)
  b.send({ k: 'start' })
  assert.match((await b.take('error')).message, /host/)
  a.send({ k: 'start' })
  await b.take('room', (r) => r.room.phase === 'battle')
  game.arena.games.get(code)!.match!.state.time = 1
  a.send({ k: 'input', seq: 2, input: { ...idle(0), move: 1 } })
  a.send({ k: 'input', seq: 1, input: { ...idle(0), move: -1 } })
  const first = await a.take('state', (s) => s.seq === 2)
  const same = await b.take('state', (s) => s.state.time === first.state.time)
  assert.deepEqual(same.state, first.state)
  assert.ok(first.state.players[0].speed > 0)
  b.ws.terminate()
  await once(b.ws, 'close')
  const back = await connect()
  back.send({ k: 'resume', code, token: 'invalid' })
  assert.equal((await back.take('error')).fatal, true)
  back.send({ k: 'resume', code, token: guest.token })
  const again = await back.take('welcome')
  assert.equal(again.id, guest.id)
  assert.notEqual(again.token, guest.token)
  assert.equal(again.room.phase, 'battle')
  a.send({ k: 'leave' })
  const remaining = await back.take('room', (r) => r.room.host === guest.id)
  assert.equal(remaining.room.phase, 'lobby')
  back.send({ k: 'leave' })
  back.send({ k: 'ping', t: 123 })
  await back.take('pong')
  assert.equal(game.arena.games.size, 0)
})

test('public matchmaking replaces bots, holds ten seats and refills an empty seat', async (t) => {
  const { connect } = await setup(t)
  const a = await connect(),
    b = await connect()
  a.send({ k: 'public', profile })
  const host = await a.take('welcome')
  b.send({ k: 'public', profile })
  const other = await b.take('welcome')
  assert.equal(other.room.code, host.room.code)
  const active = await b.take('state')
  assert.equal(active.state.players.length, 10)
  assert.equal(active.state.players.filter((p) => !p.bot).length, 2)
  b.send({ k: 'leave' })
  const later = await a.take('state', (r) => r.state.time > active.state.time)
  assert.equal(later.state.players.length, 10)
  assert.equal(later.state.players.filter((p) => p.bot).length, 9)
})

test('an unrecognized join code fails, and other sites cannot open a socket', async (t) => {
  const { connect, url } = await setup(t)
  const c = await connect()
  c.send({ k: 'join', code: 'B4D123', profile })
  assert.match((await c.take('error')).message, /not found/)
  const other = new WebSocket(url, { origin: 'https://example.org' })
  const [error] = await once(other, 'error')
  assert.match(error.message, /403/)
})

test('ten simultaneous players fill one game, the next player gets a new game, and all callsigns are distinct', async (t) => {
  const { game, connect } = await setup(t)
  const peers = await Promise.all(Array.from({ length: 11 }, () => connect()))
  const seats = []
  for (const peer of peers) {
    peer.send({ k: 'public', profile })
    seats.push(await peer.take('welcome'))
  }
  const key = seats[0].room.code
  assert.ok(seats.slice(0, 10).every((s) => s.room.code === key))
  assert.notEqual(seats[10].room.code, key)
  assert.equal(game.arena.games.size, 2)
  const full = game.arena.games.get(key)!
  assert.equal(full.roster.length, 10)
  assert.equal(full.match!.state.players.filter((p) => p.bot).length, 0)
  assert.equal(new Set(full.roster.map((p) => p.name)).size, 10)
  assert.equal(full.roster.filter((p) => p.team === 1).length, 5)
  full.match!.state.time = 1
  for (const peer of peers.slice(0, 10)) peer.send({ k: 'input', seq: 1, input: { ...idle(0), move: 1 } })
  const frames = await Promise.all(
    peers.slice(0, 10).map((c) => c.take('state', (r) => r.seq === 1 && r.state.players.every((p) => p.speed > 0)))
  )
  assert.equal(frames.length, 10)
  for (const frame of frames) assert.equal(frame.state.players.length, 10)
  for (const p of peers) {
    p.send({ k: 'leave' })
    p.send({ k: 'ping', t: 852 })
  }
  await Promise.all(peers.map((p) => p.take('pong')))
  assert.equal(game.arena.games.size, 0)
})

test('expiring a disconnected host releases a private seat and denies the old resumption token', async (t) => {
  const { connect, game } = await setup(t)
  const a = await connect(),
    b = await connect(),
    c = await connect()
  a.send({ k: 'create', profile, rules: { ...DEFAULT_RULES, size: 1 } })
  const { room, id, token } = await a.take('welcome')
  const code = room.code
  b.send({ k: 'join', profile, code })
  const { id: guest } = await b.take('welcome')
  c.send({ k: 'join', profile, code })
  assert.match((await c.take('error')).message, /full/)
  const seat = game.arena.games.get(code)!.participants.get(id)!
  const closed = once(seat.client!.ws, 'close')
  a.ws.terminate()
  await closed
  assert.equal(seat.client, undefined)
  assert.ok(seat.expires > Date.now())
  seat.expires = Date.now() - 1
  game.arena.tick()
  await b.take('room', (r) => r.room.host === guest)
  c.send({ k: 'resume', token, code })
  assert.equal((await c.take('error')).fatal, true)
  c.send({ k: 'join', profile, code })
  assert.equal((await c.take('welcome')).room.roster.length, 2)
})

test('a short input pulse survives packet batching, stale steering stops, and a rematch accepts sequence one', async (t) => {
  const { game, connect } = await setup(t)
  const p = await connect()
  p.send({ k: 'create', profile, rules: { ...DEFAULT_RULES, size: 1 } })
  const { room, id } = await p.take('welcome')
  const g = game.arena.games.get(room.code)!
  p.send({ k: 'start' })
  await p.take('room', (r) => r.room.phase === 'battle')
  g.match!.state.time = 1
  p.send({ k: 'input', seq: 100, input: { ...idle(0), move: 1, fire: true } })
  p.send({ k: 'input', seq: 101, input: { ...idle(0), move: 1 } })
  const state = await p.take('state', (r) => r.seq === 101)
  assert.ok(state.state.players.find((q) => q.id === id)!.cooldown > 0)
  assert.equal(g.inputs.get(id)?.fire, false)
  g.participants.get(id)!.lastInput = Date.now() - 1200
  game.arena.tick()
  assert.equal(g.inputs.has(id), false)
  g.match!.state.score[0] = 300
  await p.take('room', (r) => r.room.phase === 'result')
  p.send({ k: 'back' })
  await p.take('room', (r) => r.room.phase === 'lobby')
  p.send({ k: 'start' })
  await p.take('room', (r) => r.room.phase === 'battle')
  assert.equal(g.participants.get(id)!.seq, 0)
  g.match!.state.time = 1
  p.send({ k: 'input', seq: 1, input: { ...idle(0), move: 1 } })
  const next = await p.take('state', (r) => r.seq === 1 && r.state.round === 2)
  assert.ok(next.state.players.find((q) => q.id === id)!.speed > 0)
})

test('room capacity admits invited guests and public drop-ins, then recovers after exits', async (t) => {
  const { connect, game } = await setup(t, { maxRooms: 1 })
  const host = await connect()
  const guest = await connect()
  host.send({ k: 'create', profile, rules: DEFAULT_RULES })
  const { room } = await host.take('welcome')
  guest.send({ k: 'create', profile, rules: DEFAULT_RULES })
  assert.match((await guest.take('error')).message, /busy/)
  guest.send({ k: 'public', profile })
  assert.match((await guest.take('error')).message, /busy/)
  guest.send({ k: 'join', code: room.code, profile })
  assert.equal((await guest.take('welcome')).room.roster.length, 2)
  host.send({ k: 'leave' })
  await guest.take('room', (r) => r.room.host !== room.host)
  guest.send({ k: 'leave' })
  guest.send({ k: 'public', profile })
  const open = await guest.take('welcome')
  host.send({ k: 'public', profile })
  assert.equal((await host.take('welcome')).room.code, open.room.code)
  assert.equal(game.arena.games.size, 1)
})

test('the socket limit rejects excess connections and keeps health checks available', async (t) => {
  const { connect, url, game } = await setup(t, { maxClients: 1 })
  const client = await connect()
  const rejected = new WebSocket(url)
  const [error] = await once(rejected, 'error')
  assert.match(error.message, /503/)
  const health = await fetch(new URL('/health', url.replace('ws:', 'http:')))
  assert.equal(health.status, 200)
  assert.equal((await health.json()).online, 1)
  assert.equal(health.headers.get('cache-control'), 'no-store')
  assert.equal(health.headers.get('referrer-policy'), 'no-referrer')
  assert.match(health.headers.get('content-security-policy')!, /default-src 'self'/)
  const closed = once([...game.arena.clients][0].ws, 'close')
  client.ws.close()
  await closed
  const next = await connect()
  assert.equal((await next.take('status')).online, 1)
})

test('a configured public origin requires its matching Origin and Host behind a proxy', async (t) => {
  const origin = 'https://play.example.org'
  const { url } = await setup(t, { origin })
  const headers = { Host: 'play.example.org' }
  for (const options of [{ headers }, { origin }, { headers, origin: 'http://play.example.org' }]) {
    const denied = new WebSocket(url, options)
    const [reason] = await once(denied, 'error')
    assert.match(reason.message, /403/)
  }
  const allowed = new WebSocket(url, { origin, headers })
  await once(allowed, 'open')
  allowed.close()
  const response = await fetch(new URL('/health', url.replace('ws:', 'http:')))
  assert.match(response.headers.get('content-security-policy')!, /connect-src 'self' wss:\/\/play\.example\.org;/)
})

test('invalid public host and capacity settings fail before listening', async () => {
  for (const options of [
    { maxClients: 0 },
    { maxRooms: NaN },
    { maxRooms: 1.7 },
    { origin: 'file:///tmp' },
    { origin: 'https://example.org/other' },
    { basePath: '//other-site' },
    { basePath: '/game/../admin' },
    { basePath: '/game?unsafe' },
  ]) {
    await assert.rejects(gameServer(false, options))
  }
})

test('a burst of room updates is limited separately from movement', async (t) => {
  const { connect } = await setup(t)
  const a = await connect()
  a.send({ k: 'create', profile, rules: DEFAULT_RULES })
  await a.take('welcome')
  const closed = once(a.ws, 'close')
  for (let i = 0; i < 25; i++) a.send({ k: 'rules', rules: DEFAULT_RULES })
  assert.equal((await closed)[0], 1008)
})

test('mounted games route health and WebSockets through both proxy styles', async (t) => {
  const { url } = await setup(t, { basePath: '/iron-divide/' })
  const origin = new URL(url.replace('ws:', 'http:')).origin
  for (const prefix of ['/iron-divide', '']) {
    const health = await fetch(origin + prefix + '/health')
    assert.equal(health.status, 200)
    assert.equal((await health.json()).game, 'iron-divide')
    const ws = new WebSocket(new URL(prefix + '/live', url), { origin })
    const first = once(ws, 'message')
    await once(ws, 'open')
    assert.equal(JSON.parse((await first)[0].toString()).k, 'status')
    ws.close()
    await once(ws, 'close')
  }
  assert.equal((await fetch(origin + '/iron-divide-other/health')).status, 404)
})
