import { execFile } from 'node:child_process'
import { once } from 'node:events'
import { networkInterfaces } from 'node:os'
import { gameServer } from './http.js'

const dev = process.argv.includes('--dev')
const lan = process.argv.includes('--lan')
const launch = process.argv.includes('--open')
const port = Number(process.env.PORT ?? (dev ? 5173 : lan ? 4174 : 4173))
const host = process.env.HOST ?? (lan ? '0.0.0.0' : '127.0.0.1')
const wildcard = host === '0.0.0.0' || host === '::'
const loopback = wildcard ? '127.0.0.1' : host.includes(':') ? '[' + host + ']' : host
const game = await gameServer(dev, {
  origin: process.env.GAME_ORIGIN,
  basePath: process.env.GAME_BASE_PATH,
  maxClients: process.env.MAX_CLIENTS !== undefined ? Number(process.env.MAX_CLIENTS) : undefined,
  maxRooms: process.env.MAX_ROOMS !== undefined ? Number(process.env.MAX_ROOMS) : undefined,
})

function urls(actualPort: number) {
  const result = ['http://' + loopback + ':' + actualPort + '/']
  if (!wildcard) return result
  const interfaces = Object.entries(networkInterfaces()).sort(
    ([a], [b]) => Number(/^en\d|^eth|^wl|^wi-fi/i.test(b)) - Number(/^en\d|^eth|^wl|^wi-fi/i.test(a))
  )
  for (const [, nics] of interfaces) {
    for (const nic of nics ?? []) {
      if (nic.family === 'IPv4' && !nic.internal && !nic.address.startsWith('169.254.')) {
        result.push('http://' + nic.address + ':' + actualPort + '/')
      }
    }
  }
  return result
}

function show(actualPort: number, alreadyRunning = false) {
  const [local, ...network] = urls(actualPort)
  console.log('\nIron Divide  •  Western Front 1944')
  console.log('Local   ' + local)
  for (const url of network) console.log('LAN     ' + url)
  if (network.length) console.log('Open the same LAN address on every device, including the host.')
  if (alreadyRunning) console.log('The game is already running in another window.')
  else console.log('Keep this window open to play. Press Ctrl+C here to stop the server.\n')
  if (launch && process.platform === 'darwin' && !process.env.IRON_DIVIDE_NO_OPEN) {
    const url = lan && network.length ? network[0] : local
    execFile('/usr/bin/open', [url], (err) => {
      if (err) console.log('Open ' + url + ' in a browser to play.')
    })
  }
}

async function sameGame() {
  if (!launch || !['0.0.0.0', '127.0.0.1', 'localhost'].includes(host)) return false
  try {
    const response = await fetch('http://127.0.0.1:' + port + '/health', {
      signal: AbortSignal.timeout(900),
      redirect: 'error',
    })
    const health = (await response.json()) as { game?: string; lan?: boolean }
    return health.game === 'iron-divide' && health.lan === wildcard
  } catch {
    return false
  }
}

async function listen(requested: number) {
  game.http.listen(requested, host)
  await once(game.http, 'listening')
  const address = game.http.address()
  if (address && typeof address !== 'string') show(address.port)
}
try {
  await listen(port)
} catch (e) {
  const busy = (e as NodeJS.ErrnoException).code === 'EADDRINUSE'
  if (busy && (await sameGame())) {
    await game.close()
    show(port, true)
  } else if (busy && launch) {
    await listen(0)
  } else {
    await game.close()
    if (busy) console.error('Port ' + port + ' is in use. Choose another port with the PORT environment variable.')
    else console.error(e)
    process.exitCode = 1
  }
}

for (const signal of ['SIGINT', 'SIGTERM'])
  process.once(signal, async () => {
    await game.close()
    process.exit(0)
  })
