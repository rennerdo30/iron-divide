// Run against an existing deployment. No debug endpoints or server access.
// This test uses a private two-seat room and never enters the public queue.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { WebSocket } from 'ws'

if (!process.argv[2]) throw Error('Usage: npm run test:live -- https://your-game-host/iron-divide')
const page = new URL(process.argv[2])
assert.ok(
  ['http:', 'https:'].includes(page.protocol) && !page.username && !page.password && !page.search && !page.hash,
  'Pass a game URL without credentials, a query or a fragment'
)
const root = new URL(page)
if (!root.pathname.endsWith('/')) root.pathname += '/'
const endpoint = new URL('live', root)
endpoint.protocol = root.protocol === 'https:' ? 'wss:' : 'ws:'

async function get(path) {
  const url = new URL(path, root)
  assert.equal(url.origin, root.origin, 'Expected a same-origin asset')
  assert.ok(url.href === page.href || url.pathname.startsWith(root.pathname), 'Resource escaped the game path')
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20000) })
  assert.equal(res.status, 200, 'Could not load ' + url.pathname)
  return res
}

const health = await (await get('health')).json()
assert.ok(health.ok && health.game === 'iron-divide', 'Expected an Iron Divide health response')
const html = await (await get(page)).text()
const documentBase = new URL(html.match(/<base[^>]+href="([^"]+)"/)?.[1] ?? './', page)
assert.equal(documentBase.href, root.href, 'Game assets must resolve within the mounted path')
const entry = html.match(/<script[^>]+src="([^"]+\.js)"/)?.[1]
assert.ok(entry && html.includes('Iron Divide'), 'Expected the production game page')
const script = await get(entry)
assert.match(script.headers.get('content-type') ?? '', /javascript/)
assert.ok((await script.arrayBuffer()).byteLength > 0)
const model = Buffer.from(await (await get('models/vanguard.glb')).arrayBuffer())
assert.equal(model.toString('ascii', 0, 4), 'glTF')
assert.equal(model.readUInt32LE(8), model.length)
console.log(page.href, '— health, production page, JavaScript and 3D model verified')

const peers = new Set()
async function connect() {
  const ws = new WebSocket(endpoint, { origin: root.origin, handshakeTimeout: 12000, maxPayload: 256 * 1024 })
  peers.add(ws)
  const messages = []
  let failure
  ws.on('error', (e) => {
    failure = e
  })
  ws.on('close', () => peers.delete(ws))
  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data.toString())
      if (msg.k === 'error') failure = Error('Room request rejected: ' + msg.message)
      else messages.push(msg)
    } catch {
      failure = Error('Invalid game response on /live')
    }
  })
  await once(ws, 'open')
  function send(message) {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message))
  }
  async function take(kind, match = () => true) {
    const end = Date.now() + 15000
    while (Date.now() < end) {
      if (failure) throw failure
      if (ws.readyState !== WebSocket.OPEN) throw Error('Socket closed while waiting for ' + kind)
      const index = messages.findIndex((m) => m.k === kind && match(m))
      if (index >= 0) return messages.splice(index, 1)[0]
      await delay(12)
    }
    throw Error('Timed out waiting for ' + kind)
  }
  return { ws, take, send }
}

const profile = { name: 'Meadow', vehicle: 'vanguard', paint: 0 }
const rules = { map: 'bocage', mode: 'conquest', size: 1, fill: false, difficulty: 'regular' }
let controls
try {
  const a = await connect()
  const b = await connect()
  a.send({ k: 'create', profile, rules })
  const host = await a.take('welcome')
  const code = host.room.code
  assert.ok(!host.room.open && code.length === 6)
  b.send({ k: 'join', code, profile: { ...profile, name: 'Pine' } })
  const guest = await b.take('welcome')
  assert.ok(guest.room.code === code && guest.id !== host.id && guest.room.roster.length === 2)
  await a.take('room', (m) => m.room.roster.length === 2)
  a.send({ k: 'start' })
  const initial = await a.take('state')
  const players = initial.state.players
  assert.ok(players.length === 2 && players.every((p) => !p.bot))
  assert.notEqual(players[0].team, players[1].team)
  let seq = 0
  controls = setInterval(() => {
    seq++
    for (const [client, id] of [
      [a, host.id],
      [b, guest.id],
    ]) {
      const aim = players.find((p) => p.id === id).aim
      client.send({ k: 'input', seq, input: { move: 1, steer: 0, aim, slope: 0, fire: true, brake: false } })
    }
  }, 50)
  const moving = await a.take(
    'state',
    ({ state, seq }) =>
      seq > 0 &&
      state.time > 0 &&
      players.every((p) => {
        const q = state.players.find((q) => q.id === p.id)
        return q && q.speed > 0 && q.cooldown > 0 && Math.hypot(q.x - p.x, q.z - p.z) > 1
      })
  )
  const remote = await b.take('state', (m) => m.state.time === moving.state.time)
  assert.ok(remote.seq > 0)
  assert.deepEqual(remote.state, moving.state)
  clearInterval(controls)
  console.log(endpoint.protocol, '— both players moved and fired, matching server state received by both clients')

  b.ws.close()
  await once(b.ws, 'close')
  const back = await connect()
  back.send({ k: 'resume', code, token: guest.token })
  const resumed = await back.take('welcome')
  assert.equal(resumed.id, guest.id)
  assert.ok(resumed.token && resumed.token !== guest.token && resumed.room.phase === 'battle')
  await back.take('state', (m) => m.state.time > moving.state.time)
  a.send({ k: 'leave' })
  await back.take('room', (m) => m.room.host === guest.id && m.room.roster.length === 1)
  back.send({ k: 'leave' })
  back.send({ k: 'ping', t: 1 })
  await back.take('pong', (m) => m.t === 1)
  console.log('Guest reconnected, recovered the same seat and inherited hosting. Both players left.')
} finally {
  clearInterval(controls)
  for (const ws of peers) {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ k: 'leave' }))
    ws.close()
    setTimeout(() => ws.terminate(), 1500).unref()
  }
}
