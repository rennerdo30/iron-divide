import type { Reply, Request } from '../shared/rules.js'

export class Link {
  private socket?: WebSocket
  private failures = 0
  private interval?: number
  private session?: { code: string; token: string }
  private retry?: number
  private lastPing = 0
  onMessage: (m: Reply) => void = () => {}
  onStatus = () => {}
  online = 0
  ping = -1
  get up() {
    return this.socket?.readyState === WebSocket.OPEN
  }
  get reconnecting() {
    return !!this.session && !this.up
  }

  connect() {
    if (this.socket && this.socket.readyState <= 1) return
    clearTimeout(this.retry)
    const endpoint = new URL('live', document.baseURI)
    endpoint.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
    const ws = (this.socket = new WebSocket(endpoint))
    ws.onopen = () => {
      this.failures = 0
      if (this.session) this.send({ k: 'resume', ...this.session })
      const ping = () => {
        this.lastPing = performance.now()
        this.send({ k: 'ping', t: this.lastPing })
      }
      ping()
      this.interval = window.setInterval(ping, 3800)
      this.onStatus()
    }
    ws.onmessage = (evt) => {
      const m = JSON.parse(evt.data) as Reply
      if (m.k === 'pong') {
        this.ping = Math.max(0, Math.round(performance.now() - m.t))
        this.onStatus()
      } else if (m.k === 'status') {
        this.online = m.online
        this.onStatus()
      } else {
        if (m.k === 'welcome') this.session = { code: m.room.code, token: m.token }
        if (m.k === 'error' && m.fatal) this.session = undefined
        this.onMessage(m)
      }
    }
    ws.onclose = (evt) => {
      clearInterval(this.interval)
      this.ping = -1
      this.online = 0
      if (evt.code === 4001) {
        this.session = undefined
        this.onMessage({ k: 'error', message: 'This session moved to another connection.', fatal: true })
      }
      this.onStatus()
      this.retry = window.setTimeout(() => this.connect(), Math.min(4800, 500 * 2 ** this.failures++))
    }
  }
  leave() {
    if (this.session) this.send({ k: 'leave' })
    this.session = undefined
  }
  send(m: Request) {
    if (!this.up || !this.socket || (m.k === 'input' && this.socket.bufferedAmount > 100000)) return false
    this.socket.send(JSON.stringify(m))
    return true
  }
}
