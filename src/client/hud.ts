import { Vector3, type PerspectiveCamera } from 'three'
import { CAPTURE, LIMIT, MAPS, getField, type Field } from '../shared/maps.js'
import {
  MODE,
  ROUND_SECONDS,
  TAGS,
  TEAM_NAMES,
  VEHICLES,
  type GameEvent,
  type Player,
  type Rules,
  type State,
} from '../shared/rules.js'
import { TAU, bearing, clamp, dist, wrap, type Point } from '../shared/math.js'
import { prefs, touchDevice } from './prefs.js'
import type { World } from './graphics/world.js'
import type { Controls } from './controls.js'
import { icon } from './icons.js'
import { action, small } from './views.js'

const ally = '#8ad8ff',
  enemy = '#ff7863',
  white = '#fffdf5',
  yellow = '#ffcb61'
const cond = '"Barlow Condensed",sans-serif'
const mono = '"IBM Plex Mono",monospace'
const labels = (s: State, id: number) => s.players.find((p) => p.id === id)?.name ?? 'Unknown'
export const clock = (time: number) => {
  const left = Math.max(0, Math.ceil(time))
  return String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0')
}

export function standings(s: State, me: Player, rules: Rules) {
  const body = (team: 0 | 1) => {
    const sorted = s.players
      .filter((q) => q.team === team)
      .sort((a, b) => b.kills - a.kills || b.caps - a.caps || b.damage - a.damage)
    return `<div class="side ${team === me.team ? 'friend' : 'enemy'}"><div class="side-title">
      <span>${TEAM_NAMES[team]} ${team === me.team ? '· Your team' : ''}</span><b>${s.score[team]}</b></div>
      <table>
        <thead><tr><th>Callsign</th><th title="Knockouts">K</th><th title="Deaths">D</th>
        ${rules.mode === 'conquest' ? '<th title="Captures">C</th>' : ''}<th>DMG</th></tr></thead>
        <tbody>${sorted
          .map(
            (p) => `<tr class="${p.id === me.id ? 'me' : ''}">
          <td>${p.name} ${p.bot ? '<small>AI</small>' : p.id === me.id ? '<small>YOU</small>' : ''}</td>
          <td>${p.kills}</td><td>${p.deaths}</td>${rules.mode === 'conquest' ? '<td>' + p.caps + '</td>' : ''}<td>${p.damage}</td>
        </tr>`
          )
          .join('')}</tbody>
      </table>
    </div>`
  }
  return `<div class="scores">${body(me.team)}${body(me.team === 0 ? 1 : 0)}</div>`
}

export function resultPage(s: State, me: Player, rules: Rules, host: boolean, open: boolean, online: boolean) {
  const outcome = s.winner === -1 ? 'Draw' : s.winner === me.team ? 'Victory' : 'Defeat'
  return `<div class="page result-page">
    <div class="panel wide results">
      ${small(MAPS[rules.map].name + ' · ' + MODE[rules.mode].name + ' · ' + clock(s.time))}
      <h2>${outcome}</h2>
      ${standings(s, me, rules)}
      <div class="result-actions">
        ${action('leave', 'Main menu', 'back')}
        ${
          !online
            ? action('quick', 'Play again', 'quick', 'gold')
            : open
              ? action('public', 'Next match', 'quick', 'gold')
              : host
                ? action('back', 'Return to lobby', 'users', 'gold')
                : '<p>Waiting for the host…</p>'
        }
      </div>
    </div>
  </div>`
}

export function hudPage(rules: Rules) {
  const touch = touchDevice
  return `<div class="hud ${touch ? 'touch' : ''}">
    <canvas id="markers"></canvas>
    <button class="hud-menu" aria-label="Pause menu" data-control="pause">${icon('pause')}</button>
    <div class="hud-label">${MODE[rules.mode].name} <span> / </span> ${MAPS[rules.map].name}<small id="session"></small></div>
    <button aria-label="Toggle map" class="map-button" data-control="map"></button>
    <div id="board" hidden></div>
    <div class="hud-help">${touch ? 'Left stick to drive · Swipe to aim' : '<kbd>WASD</kbd> Drive &nbsp; <kbd>Mouse</kbd> Aim &nbsp; <kbd>LMB</kbd> Fire &nbsp; <kbd>RMB</kbd> Zoom &nbsp; <kbd>Esc</kbd> Menu'}</div>
    ${
      touch
        ? `<div class="stick" data-control="stick"><i></i></div>
      <button class="touch-fire" aria-label="Fire" data-control="fire">${icon('crosshair', 39)}</button>
      <button class="touch-scope" aria-label="Zoom" data-control="zoom">${icon('full', 24)}</button>
      <button class="touch-score" aria-label="Scoreboard" data-control="board">${icon('users', 20)}</button>`
        : ''
    }
  </div>`
}

function createMap(f: Field) {
  const c = document.createElement('canvas')
  c.width = c.height = 768
  const g = c.getContext('2d')!
  g.fillStyle = '#171f21'
  g.fillRect(0, 0, 768, 768)
  g.translate(384, 384)
  g.scale(384 / LIMIT, 384 / LIMIT)
  g.lineJoin = g.lineCap = 'round'
  for (const road of f.roads) {
    g.strokeStyle = road.stone ? '#525441' : '#383e34'
    g.lineWidth = road.width * 1.86
    g.beginPath()
    for (const p of road.pts) g.lineTo(p.x, p.z)
    g.stroke()
  }
  for (const b of f.blocks) {
    g.save()
    g.translate(b.x, b.z)
    g.rotate(b.angle)
    if (b.round) {
      const tree = ['pine', 'oak', 'dead'].includes(b.kind)
      g.fillStyle = tree ? '#303826' : '#685f4f'
      g.beginPath()
      g.arc(0, 0, tree ? 3 : b.radius, 0, TAU)
      g.fill()
    } else {
      g.fillStyle = b.kind === 'ruin' ? '#60594f' : '#7d7868'
      g.fillRect(-b.w / 2, -b.d / 2, b.w, b.d)
      g.strokeStyle = '#bab293'
      g.lineWidth = 0.48
      g.strokeRect(-b.w / 2, -b.d / 2, b.w, b.d)
    }
    g.restore()
  }
  for (let i = -2; i <= 2; i++) {
    g.lineWidth = 0.29
    g.strokeStyle = '#ecedd52b'
    g.beginPath()
    g.moveTo((i * LIMIT) / 3, -LIMIT)
    g.lineTo((i * LIMIT) / 3, LIMIT)
    g.moveTo(-LIMIT, (i * LIMIT) / 3)
    g.lineTo(LIMIT, (i * LIMIT) / 3)
    g.stroke()
  }
  return c
}
type Feed = { text: string; color: string; until: number }

export class Hud {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private board: HTMLElement
  private session: HTMLElement
  private help: HTMLElement
  private mapButton: HTMLElement
  private map: HTMLCanvasElement
  private lastBoard = -1
  private w = 0
  private h = 0
  private unit = 1
  private hitAt = -4
  private hitLabel = ''
  private hitColor = white
  private from?: Point
  private struck = -4
  private feed: Feed[] = []
  private banner = ''
  private announcement = -5
  private pos = new Vector3()
  private small = false
  constructor(
    host: HTMLElement,
    private rules: Rules
  ) {
    this.canvas = host.querySelector('#markers')!
    this.ctx = this.canvas.getContext('2d')!
    this.board = host.querySelector('#board')!
    this.session = host.querySelector('#session')!
    this.help = host.querySelector('.hud-help')!
    this.mapButton = host.querySelector('.map-button')!
    this.map = createMap(getField(rules.map))
    this.resize()
  }
  resize() {
    this.mapButton.style.width = ''
    this.w = innerWidth
    this.h = innerHeight
    this.small = this.w <= 740 || this.h < 540
    this.unit = clamp(Math.min(this.w / 1230, this.h / 760), this.small ? 0.71 : 0.87, 1.3)
    const dpr = Math.min(2, window.devicePixelRatio)
    this.canvas.width = Math.round(this.w * dpr)
    this.canvas.height = Math.round(this.h * dpr)
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    this.ctx.textAlign = 'center'
    this.ctx.textBaseline = 'middle'
  }
  setSession(text: string) {
    this.session.textContent = text
  }

  event(e: GameEvent, s: State, me: Player) {
    if (e.k === 'hit') {
      if (e.kill) {
        const friendly = s.players.find((p) => p.id === e.id)?.team === me.team
        this.feed.push({
          text: labels(s, e.id) + '   ›   ' + labels(s, e.target),
          color: friendly ? ally : enemy,
          until: s.time + 4.41,
        })
      }
      if (e.id === me.id && e.target !== 0) {
        this.hitAt = s.time
        this.hitLabel = e.kill ? 'KNOCKOUT  +' + e.damage : e.damage ? 'HIT  +' + e.damage : 'PROTECTED'
        this.hitColor = e.kill ? yellow : white
      }
      if (e.target === me.id && e.damage) {
        const shooter = s.players.find((p) => p.id === e.id)
        this.struck = s.time
        if (shooter) this.from = { x: shooter.x, z: shooter.z }
      }
    }
    if (e.k === 'capture') {
      this.announcement = s.time
      this.banner = 'SECTOR ' + TAGS[e.zone] + (e.team === me.team ? ' CAPTURED' : ' LOST')
    }
  }

  private text(
    label: string,
    x: number,
    y: number,
    size: number,
    color = white,
    align: CanvasTextAlign = 'center',
    numbers = false
  ) {
    const g = this.ctx
    g.font = (numbers ? '500 ' : '600 ') + Math.round(size * this.unit) + 'px ' + (numbers ? mono : cond)
    g.textAlign = align
    g.fillStyle = color
    g.shadowBlur = 5
    g.shadowColor = '#000d'
    g.shadowOffsetY = 1
    g.fillText(label, x, y)
    g.shadowBlur = 0
    g.shadowOffsetY = 0
  }
  private plate(x: number, y: number, w: number, h: number) {
    const g = this.ctx
    g.fillStyle = '#081014bc'
    g.fillRect(x, y, w, h)
    g.strokeStyle = '#e8ead654'
    g.lineWidth = 1
    g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
  }
  private badge(x: number, y: number, i: number, s: State, p: Player, r: number) {
    const z = s.zones[i],
      col = z.owner === -1 ? white : z.owner === p.team ? ally : enemy
    const g = this.ctx
    g.save()
    g.translate(x, y)
    g.rotate(Math.PI / 4)
    g.fillStyle = '#091213ce'
    g.fillRect(-r, -r, 2 * r, 2 * r)
    g.strokeStyle = z.contested ? yellow : col
    g.lineWidth = 1.7
    g.strokeRect(-r, -r, 2 * r, 2 * r)
    g.restore()
    this.text(TAGS[i], x, y + 0.35, (r * 1.39) / this.unit, col)
  }
  private strip(s: State, p: Player) {
    const g = this.ctx,
      x = this.w / 2,
      u = this.unit
    const y = (this.small ? 31 : 42) * u
    const width = Math.min(this.w * 0.367, 279 * u)
    const half = 46 * u
    const gradient = g.createLinearGradient(0, 0, 0, y * 2.75)
    gradient.addColorStop(0, '#000b')
    gradient.addColorStop(1, '#0000')
    g.fillStyle = gradient
    g.fillRect(0, 0, this.w, 2.75 * y)
    for (const k of [-1, 1]) {
      const team = k < 0 ? p.team : 1 - p.team
      const color = k < 0 ? ally : enemy
      const score = s.score[team],
        fraction = score / MODE[this.rules.mode].goal
      const start = x + k * half
      g.fillStyle = '#081014b8'
      g.fillRect(start, y - 4 * u, k * (width - half), 7 * u)
      g.fillStyle = color
      g.fillRect(start + k * (width - half), y - 4 * u, -k * (width - half) * Math.max(0.02, fraction), 7 * u)
      this.text(String(score), x + k * (width + 26 * u), y, 27, color)
    }
    this.text(clock(ROUND_SECONDS - Math.max(s.time, 0)), x, y, 20, white, 'center', true)
    if (this.rules.mode === 'conquest') {
      for (let i = 0; i < 3; i++) this.badge(x + (i - 1) * 43 * u, y + 33 * u, i, s, p, 11.7 * u)
    }
  }

  private radar(s: State, me: Player, ctl: Controls, world: World) {
    const g = this.ctx,
      u = this.unit
    const large = ctl.bigMap
    const size = large ? Math.min(this.h * 0.72, this.w * 0.88, 680) : Math.round((this.small ? 139 : 191) * u)
    const x = large ? (this.w - size) / 2 : this.w - size - (this.small ? 15 : 31) * u
    const y = large ? (this.h - size) / 2 : touchDevice ? 78 * u : this.h - size - 29 * u
    if (this.mapButton.style.width !== size + 'px') {
      Object.assign(this.mapButton.style, {
        left: x + 'px',
        top: y + 'px',
        width: size + 'px',
        height: size + 'px',
      })
    }
    const scale = size / (2 * LIMIT)
    g.save()
    this.plate(x - 3, y - 3, size + 6, size + 6)
    g.globalAlpha = large ? 0.99 : 0.88
    g.drawImage(this.map, x, y, size, size)
    g.globalAlpha = 1
    g.beginPath()
    g.rect(x, y, size, size)
    g.clip()
    g.translate(x + size / 2, y + size / 2)
    if (this.rules.mode === 'conquest') {
      for (let i = 0; i < 3; i++) {
        const z = s.zones[i],
          xx = z.x * scale,
          yy = z.z * scale
        if (large) {
          g.fillStyle = '#fff2'
          g.beginPath()
          g.arc(xx, yy, CAPTURE * scale, 0, TAU)
          g.fill()
        }
        this.badge(xx, yy, i, s, me, (large ? 14 : this.small ? 6.5 : 8) * u)
      }
    }
    for (const p of s.players) {
      if (p.id !== me.id && (!world.seen.has(p.id) || p.dead)) continue
      const self = p === me || p.id === me.id
      g.save()
      g.translate(p.x * scale, p.z * scale)
      if (self) {
        g.rotate(ctl.yaw)
        g.beginPath()
        g.moveTo(0, 0)
        g.arc(0, 0, size * 0.29, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55)
        g.closePath()
        g.fillStyle = '#fff5c42c'
        g.fill()
        g.rotate(-ctl.yaw)
      }
      g.rotate(p.yaw)
      const r = (self ? 8 : 5) * (large ? 1.52 : 1) * u
      g.fillStyle = self ? yellow : p.team === me.team ? ally : enemy
      g.strokeStyle = '#10161c'
      g.lineWidth = 1.1
      g.beginPath()
      g.moveTo(0, -r)
      g.lineTo(-0.81 * r, r)
      g.lineTo(0, 0.62 * r)
      g.lineTo(0.81 * r, r)
      g.closePath()
      g.fill()
      g.stroke()
      g.restore()
    }
    g.restore()
    this.text('N', x + 10 * u, y + 12 * u, 13, white)
    if (!touchDevice)
      this.text(large ? 'M  CLOSE MAP' : 'M', x + size - 5 * u, y + size + 13 * u, 11, white, 'right', true)
  }

  private status(p: Player, s: State) {
    const g = this.ctx,
      u = this.unit,
      stats = VEHICLES[p.vehicle]
    const w = (this.small ? 213 : 276) * u,
      h = 77 * u
    const x = (this.small ? 15 : 33) * u
    const y = touchDevice ? 78 * u : this.h - h - 30 * u
    this.plate(x, y, w, h)
    const hp = p.hp / stats.hp
    const color = hp < 0.28 ? enemy : hp < 0.52 ? yellow : ally
    g.fillStyle = color
    g.fillRect(x, y, 3 * u, h)
    this.text(stats.name.toUpperCase(), x + 15 * u, y + 21 * u, 21, white, 'left')
    this.text(p.hp + ' / ' + stats.hp, x + w - 13 * u, y + 21 * u, 15, color, 'right', true)
    const inner = w - 29 * u
    g.fillStyle = '#eaece933'
    g.fillRect(x + 15 * u, y + 37 * u, inner, 7 * u)
    g.fillStyle = color
    g.fillRect(x + 15 * u, y + 37 * u, inner * hp, 7 * u)
    for (let i = 1; i < 6; i++) {
      g.fillStyle = '#172129'
      g.fillRect(x + 15 * u + (inner * i) / 6, y + 37 * u, 2, 7 * u)
    }
    const speed = Math.round(p.speed * 3.6)
    this.text((speed < 0 ? 'R  ' : '') + Math.abs(speed) + ' KM/H', x + 15 * u, y + 60 * u, 13, white, 'left', true)
    this.text(
      p.shield > 0 && s.time > 0 ? 'PROTECTED' : p.kills + ' KO  /  ' + p.deaths + ' LOST',
      x + w - 13 * u,
      y + 60 * u,
      12,
      p.shield > 0 && s.time > 0 ? yellow : '#d1dadc',
      'right',
      true
    )
  }
  private project(cam: PerspectiveCamera, x: number, y: number, z: number) {
    const v = this.pos.set(x, y, z).project(cam)
    if (v.z > 1 || v.z < 0 || Math.abs(v.x) > 1.07 || Math.abs(v.y) > 1) return null
    return { x: (v.x + 1) * this.w * 0.5, y: (1 - v.y) * this.h * 0.5 }
  }
  private markers(s: State, me: Player, world: World) {
    const { field: f, camera, seen } = world
    const g = this.ctx,
      u = this.unit
    if (this.rules.mode === 'conquest') {
      for (const [i, z] of s.zones.entries()) {
        const v = this.project(camera, z.x, f.y(z.x, z.z) + 10.78, z.z)
        const range = dist(me, z)
        if (v && range > CAPTURE) {
          const y = Math.max(102 * u, v.y)
          this.badge(v.x, y, i, s, me, 12.7 * u)
          this.text(Math.round(range) + ' m', v.x, y + 27 * u, 13, white, 'center', true)
        }
        if (range <= CAPTURE && !me.dead) {
          const lead = z.progress >= 0 ? 0 : 1
          const col = lead === me.team ? ally : enemy
          const x = this.w * 0.5,
            y = this.h * 0.229
          const label = z.contested
            ? 'CONTESTED'
            : z.owner === me.team
              ? 'HELD'
              : z.owner === -1
                ? 'CAPTURING'
                : 'NEUTRALIZING'
          this.text(TAGS[i] + '   /   ' + label, x, y, 19, z.contested ? yellow : white)
          g.fillStyle = '#091118bc'
          g.fillRect(x - 91 * u, y + 14 * u, 182 * u, 6 * u)
          g.fillStyle = col
          g.fillRect(x - 91 * u, y + 14 * u, 182 * u * Math.abs(z.progress), 6 * u)
        }
      }
    }
    for (const q of s.players) {
      if (!seen.has(q.id)) continue
      const v = this.project(camera, q.x, f.y(q.x, q.z) + 3.76, q.z)
      if (!v || v.y < 82 * u) continue
      const col = q.team === me.team ? ally : enemy,
        x = v.x,
        y = v.y
      const near = dist(me, q) < 66 || world.target?.p.id === q.id
      if (near) this.text(q.name, x, y - 18 * u, 16, col)
      g.fillStyle = '#101516dd'
      g.fillRect(x - 26 * u, y - 7 * u, 52 * u, 5 * u)
      g.fillStyle = col
      g.fillRect(x - 25 * u, y - 6 * u, 50 * u * (q.hp / VEHICLES[q.vehicle].hp), 3 * u)
      g.beginPath()
      g.moveTo(x - 4 * u, y)
      g.lineTo(x + 4 * u, y)
      g.lineTo(x, y + 4 * u)
      g.fill()
    }
  }
  private reticle(s: State, p: Player, world: World, ctl: Controls) {
    const g = this.ctx,
      x = this.w / 2,
      y = this.h / 2,
      u = this.unit
    const ready = p.cooldown <= 0.01
    if (ctl.zoom) {
      const shade = g.createRadialGradient(x, y, this.h * 0.25, x, y, this.h * 0.555)
      shade.addColorStop(0, '#02050400')
      shade.addColorStop(0.77, '#02050478')
      shade.addColorStop(1, '#030706ee')
      g.fillStyle = shade
      g.fillRect(0, 0, this.w, this.h)
      g.lineWidth = 1
      g.strokeStyle = '#111b18df'
      g.beginPath()
      for (const side of [-1, 1]) {
        g.moveTo(x + 24 * side * u, y)
        g.lineTo(x + side * this.h * 0.405, y)
        for (let k = 1; k < 13; k++) {
          const q = x + k * 24 * side * u
          g.moveTo(q, y - 5 * u)
          g.lineTo(q, y + (k % 2 ? 5 : 11) * u)
        }
      }
      g.moveTo(x, y + 31 * u)
      g.lineTo(x, y + this.h * 0.405)
      g.stroke()
    }
    const ring = (xx: number, yy: number, r: number, end: number, col: string, lw: number) => {
      g.beginPath()
      g.arc(xx, yy, r, -Math.PI * 0.5, -Math.PI * 0.5 + TAU * end)
      g.strokeStyle = col
      g.lineWidth = lw
      g.stroke()
    }
    const point = world.aimPoint
    const aim = this.project(world.camera, point.x, point.y, point.z)
    const r = 22 * u
    g.shadowColor = '#000a'
    g.shadowBlur = 4
    ring(x, y, r, 1, '#20221f7f', 3)
    ring(x, y, r, 1, '#f3f1e59f', 1)
    if (!ready) ring(x, y, r, 1 - p.cooldown / VEHICLES[p.vehicle].delay, yellow, 2.85)
    g.beginPath()
    for (let i = 0; i < 4; i++) {
      const dx = Math.cos((i * Math.PI) / 2),
        dy = Math.sin((i * Math.PI) / 2)
      g.moveTo(x + dx * r * 0.685, y + dy * r * 0.685)
      g.lineTo(x + dx * r * 1.34, y + dy * r * 1.34)
    }
    g.strokeStyle = '#fffdf4'
    g.lineWidth = 1.73
    g.stroke()
    if (aim) {
      ring(aim.x, aim.y, 6 * u, 1, world.target ? enemy : yellow, 2)
    }
    ring(x, y, 1.34 * u, 1, white, 1.87)
    g.shadowBlur = 0
    if (!ready) this.text(p.cooldown.toFixed(1) + ' s', x, y + 43 * u, 13, yellow, 'center', true)
    else if (world.target)
      this.text(Math.round(world.target.distance) + ' m', x, y + 43 * u, 13, white, 'center', true)
    if (s.time - this.hitAt < 0.862) {
      this.text(this.hitLabel, x, y + 66 * u, 20, this.hitColor)
      g.beginPath()
      for (const a of [-1, 1])
        for (const b of [-1, 1]) {
          g.moveTo(x + a * 8 * u, y + b * 8 * u)
          g.lineTo(x + a * 17 * u, y + b * 17 * u)
        }
      g.lineWidth = 2.9
      g.strokeStyle = this.hitColor
      g.stroke()
    }
    if (this.from && s.time - this.struck < 1.5) {
      const angle = wrap(bearing(p, this.from) - ctl.yaw) - Math.PI / 2
      g.beginPath()
      g.arc(x, y, 96 * u, angle - 0.32, angle + 0.32)
      g.lineWidth = 5 * u
      g.strokeStyle = enemy
      g.stroke()
    }
  }

  draw(s: State, me: Player, world: World, ctl: Controls) {
    const g = this.ctx,
      u = this.unit
    g.clearRect(0, 0, this.w, this.h)
    if (!me.dead && s.time >= 0) this.reticle(s, me, world, ctl)
    this.strip(s, me)
    if (s.time >= 0 && !me.dead && !ctl.bigMap && !ctl.board) this.markers(s, me, world)
    this.status(me, s)
    this.radar(s, me, ctl, world)
    this.feed = this.feed.filter((f) => f.until > s.time).slice(-4)
    if (!this.small && !touchDevice)
      this.feed.forEach((e, i) => this.text(e.text, this.w - 33 * u, (35 + i * 24) * u, 18, e.color, 'right'))
    if (!ctl.bigMap) {
      const x = this.w / 2,
        y = this.h * 0.37
      if (s.time < 0) {
        this.text('DEPLOYING IN  ' + Math.ceil(-s.time), x, y - 25 * u, 28, yellow)
        this.text(MODE[this.rules.mode].desc, x, y + 9 * u, 20)
      } else if (me.dead) {
        this.text('VEHICLE LOST', x, y - 11 * u, 35, enemy)
        this.text('REDEPLOYING IN  ' + Math.ceil(me.dead), x, y + 24 * u, 21)
      } else if (s.time - this.announcement < 2.16) this.text(this.banner, x, y - 41 * u, 21, yellow)
      if (Math.max(Math.abs(me.x), Math.abs(me.z)) > LIMIT - 4)
        this.text('EDGE OF BATTLEFIELD', x, this.h * 0.78, 19, yellow)
    }
    this.help.hidden = s.time > 8 || ctl.bigMap || ctl.board || (prefs.trials > 1 && s.time > 1)
    if (ctl.board && (this.board.hidden || s.time - this.lastBoard > 0.32)) {
      this.lastBoard = s.time
      this.board.innerHTML = standings(s, me, this.rules)
    }
    this.board.hidden = !ctl.board
  }
}
