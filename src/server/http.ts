import { createReadStream, stat } from 'node:fs'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import type { ViteDevServer } from 'vite'
import { Arena } from './arena.js'

const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.glb': 'model/gltf-binary',
  '.json': 'application/json',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.ico': 'image/x-icon',
}

export type ServerOptions = { origin?: string; maxClients?: number; maxRooms?: number }

export async function gameServer(dev = false, options: ServerOptions = {}) {
  const maxClients = options.maxClients ?? 128
  const origin = options.origin && new URL(options.origin)
  if (origin && (!['http:', 'https:'].includes(origin.protocol) || origin.href !== origin.origin + '/'))
    throw Error('GAME_ORIGIN must be an HTTP or HTTPS origin without a path or credentials.')
  for (const limit of [maxClients, options.maxRooms ?? 24]) {
    if (!Number.isSafeInteger(limit) || limit < 1) throw Error('Server limits must be positive integers.')
  }
  const arena = new Arena(options.maxRooms)
  const socketSource = origin ? origin.origin.replace(/^http/, 'ws') : 'ws: wss:'
  const policy = [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "connect-src 'self' " + socketSource,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join('; ')
  const root = resolve('dist/play')
  let vite: ViteDevServer | undefined
  const http = createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    if (!dev) res.setHeader('Content-Security-Policy', policy)
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end()
      return
    }
    let path: string
    try {
      path = decodeURIComponent(new URL(req.url ?? '/', 'http://game').pathname)
    } catch {
      res.writeHead(400).end()
      return
    }
    if (path === '/health') {
      const address = http.address()
      const lan = !!address && typeof address !== 'string' && ['0.0.0.0', '::'].includes(address.address)
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(
        JSON.stringify({
          game: 'iron-divide',
          ok: true,
          lan,
          online: arena.clients.size,
          rooms: arena.games.size,
        })
      )
      return
    }
    if (vite) return vite.middlewares(req, res)
    const file = resolve(root, path === '/' ? 'index.html' : '.' + path)
    if (file.includes('\0') || !file.startsWith(root + sep)) {
      res.writeHead(403).end()
      return
    }
    stat(file, (err, entry) => {
      if (err || !entry.isFile()) {
        res.writeHead(404).end()
        return
      }
      const etag = '"' + entry.size + '-' + entry.mtimeMs + '"'
      res.setHeader('ETag', etag)
      res.setHeader(
        'Cache-Control',
        path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
      )
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304).end()
        return
      }
      res.writeHead(200, {
        'Content-Type': mime[extname(file)] ?? 'application/octet-stream',
        'Content-Length': entry.size,
      })
      if (req.method === 'HEAD') res.end()
      else
        createReadStream(file)
          .on('error', () => res.destroy())
          .pipe(res)
    })
  })
  if (dev) {
    const { createServer: createVite } = await import('vite')
    vite = await createVite({ server: { middlewareMode: true, hmr: { server: http } }, appType: 'spa' })
  }
  http.on('upgrade', (req, socket, head) => {
    if (req.url !== '/live') {
      if (!dev) socket.destroy()
      return
    }
    const from = req.headers.origin
    const allowed = origin
      ? from === origin.origin && req.headers.host === origin.host
      : !from || ['http://' + req.headers.host, 'https://' + req.headers.host].includes(from)
    if (!allowed) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
      return
    }
    if (arena.clients.size >= maxClients) {
      socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n')
      return
    }
    arena.wss.handleUpgrade(req, socket, head, (ws) => arena.wss.emit('connection', ws, req))
  })
  const close = async () => {
    arena.close()
    await vite?.close()
    await new Promise<void>((done) => http.close(() => done()))
  }
  return { http, arena, close }
}
