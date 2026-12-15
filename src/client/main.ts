import './base.css'
import './panels.css'
import './hud.css'
import { MAPS } from '../shared/maps.js'
import {
  MODE,
  rulesOf,
  safeName,
  type Reply,
  type Request,
  type Room,
  type Rules,
  type State,
  type Player,
} from '../shared/rules.js'
import { sound } from './audio.js'
import { backdrop } from './backdrop.js'
import { Link } from './link.js'
import { prefs, save } from './prefs.js'
import {
  home,
  setup,
  multiplayer,
  lobby,
  settings,
  manual,
  pause,
  profilePage,
  loading,
  panel,
  action,
} from './views.js'
import { resultPage } from './hud.js'
import { icon } from './icons.js'
import type { Battle } from './battle.js'
import type { Garage } from './garage.js'
import type { WebGLRenderer } from 'three'

type Page =
  | 'home'
  | 'garage'
  | 'manual'
  | 'settings'
  | 'multiplayer'
  | 'profile'
  | 'setup'
  | 'lobby'
  | 'loading'
  | 'battle'
  | 'results'
  | 'error'
const link = new Link()
const screens = document.querySelector<HTMLElement>('#screens')!
const overlay = document.querySelector<HTMLElement>('#overlay')!
const canvas = document.querySelector<HTMLCanvasElement>('#viewport')!
const messages = document.querySelector<HTMLElement>('#notices')!
let page: Page = 'home',
  dialog = ''
let battle: Battle | undefined, garage: Garage | undefined
let gl: WebGLRenderer | undefined
let room: Room | undefined
let myId = 0
let latest: Extract<Reply, { k: 'state' }> | undefined
let busy = false,
  launch = 0
let noticeTimer = 0
// Fragments stay in the browser, keeping invitation codes out of HTTP logs.
// Continue accepting query links copied by older clients.
function readInvite() {
  const fragment = new URLSearchParams(location.hash.slice(1))
  const code = fragment.get('room') ?? new URL(location.href).searchParams.get('room') ?? ''
  return code
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6)
}
let invite = readInvite()
window.addEventListener('hashchange', () => {
  if (page !== 'home' && page !== 'multiplayer') return
  invite = readInvite()
  if (invite || page === 'multiplayer') show('multiplayer')
})

function notice(text: string) {
  const node = document.createElement('div')
  node.className = 'notice'
  node.textContent = text
  messages.replaceChildren(node)
  clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => messages.replaceChildren(), 3460)
}

function clearInvite() {
  if (invite) {
    invite = ''
    const url = new URL(location.href)
    url.searchParams.delete('room')
    if (new URLSearchParams(url.hash.slice(1)).has('room')) url.hash = ''
    history.replaceState({}, '', url)
  }
}
function status() {
  for (const el of document.querySelectorAll<HTMLElement>('[data-connection]')) {
    el.dataset.live = String(link.up)
    el.innerHTML = link.up ? 'Online' + (link.ping >= 0 ? '<em>' + link.ping + ' ms</em>' : '') : 'Offline'
  }
  for (const el of document.querySelectorAll('[data-online]'))
    el.textContent = link.up ? link.online + ' connected' : 'Reconnecting…'
  if (room && battle) {
    battle.setSession(
      link.up ? (room.open ? 'PUBLIC' : room.code) + '   /   ' + Math.max(0, link.ping) + ' ms' : 'RECONNECTING…'
    )
  }
  if (link.reconnecting) notice('Connection lost. Reconnecting…')
  if (!link.up) busy = false
}

function request(message: Request, wait = false) {
  if (busy) return
  if (!link.send(message)) {
    notice('Multiplayer is unavailable. Try Quick Battle.')
    link.connect()
  } else if (wait) busy = true
}

function clearStage() {
  launch++
  battle?.dispose()
  battle = undefined
  garage?.dispose()
  garage = undefined
  dialog = ''
  overlay.replaceChildren()
  screens.style.visibility = ''
  document.body.classList.remove('playing', 'in-garage')
}
function leave() {
  if (room) link.leave()
  room = undefined
  latest = undefined
  myId = 0
  busy = false
  clearInvite()
  show('home')
}
function show(next: Page) {
  clearStage()
  page = next
  let html = ''
  if (next === 'home') {
    clearInvite()
    html = home()
  }
  if (next === 'manual') html = manual()
  if (next === 'settings') html = settings()
  if (next === 'profile') html = profilePage()
  if (next === 'multiplayer') html = multiplayer(invite)
  if (next === 'setup') html = setup()
  if (next === 'lobby' && room) html = lobby(room, myId)
  screens.innerHTML = html
  if (next === 'profile') document.querySelector<HTMLInputElement>('#callsign')?.select()
  status()
}
function fail(error: unknown) {
  console.error(error)
  clearStage()
  if (room) link.leave()
  room = undefined
  busy = false
  page = 'error'
  screens.innerHTML = panel(
    'Unable to load',
    'Graphics',
    `
    <p>The battlefield needs WebGL 2 and local game assets. Check hardware acceleration and reload the game.</p>
    ${action('home', 'Main menu', 'back', 'block gold')}`
  )
}

async function graphics() {
  if (!gl) {
    const { renderer } = await import('./graphics/atmosphere.js')
    if (!gl) gl = renderer(canvas)
  }
  return gl
}
async function openGarage() {
  clearStage()
  page = 'loading'
  const nonce = launch
  overlay.innerHTML = loading('Garage', 'Inspect your vehicles and choose a paint finish.')
  screens.innerHTML = ''
  try {
    const [renderer, { Garage }] = await Promise.all([graphics(), import('./garage.js')])
    if (launch !== nonce) return
    garage = new Garage(renderer, screens)
    await garage.init()
    if (launch !== nonce) return
    page = 'garage'
    overlay.replaceChildren()
    document.body.classList.add('in-garage')
  } catch (e) {
    if (launch === nonce) fail(e)
  }
}
async function begin(rules: Rules, online: boolean) {
  clearStage()
  page = 'loading'
  const nonce = launch
  const map = MAPS[rules.map]
  screens.innerHTML = ''
  overlay.innerHTML = loading(map.name, map.region + ' · ' + map.date + '  /  ' + MODE[rules.mode].desc)
  try {
    const [renderer, { Battle }] = await Promise.all([graphics(), import('./battle.js')])
    if (nonce !== launch) return
    const ready = () => {
      if (nonce !== launch) return
      page = 'battle'
      document.body.classList.add('playing')
      screens.style.visibility = ''
      overlay.replaceChildren()
      canvas.focus()
      status()
    }
    const results = (state: State, p: Player) => {
      page = 'results'
      dialog = ''
      document.body.classList.add('playing')
      screens.style.visibility = 'hidden'
      overlay.innerHTML = resultPage(state, p, rules, room?.host === myId, !!room?.open, online)
    }
    battle = new Battle(
      renderer,
      screens,
      rules,
      online ? myId : 1,
      online ? link : undefined,
      () => pop('pause'),
      results,
      ready,
      fail
    )
    if (online && latest) battle.receive(latest)
    await battle.start()
  } catch (e) {
    if (nonce === launch) fail(e)
  }
}

function pop(next: string) {
  if (!battle || page !== 'battle') return
  dialog = next
  if (!next) {
    overlay.replaceChildren()
    battle.resume()
    canvas.focus()
    return
  }
  if (!battle.paused) battle.pause()
  overlay.innerHTML = next === 'manual' ? manual('pause') : next === 'settings' ? settings('pause') : pause(!!room)
}
function changeRoom(next: Room, resumed = false) {
  const old = room
  room = next
  if (next.phase === 'lobby') {
    latest = undefined
    show('lobby')
  } else if (
    (next.phase === 'battle' || resumed) &&
    (!old || old.phase === 'lobby' || old.code !== next.code || (old.phase === 'result' && next.phase === 'battle'))
  ) {
    latest = undefined
    void begin({ ...next.rules }, true)
  } else if (next.phase === 'result' && page === 'results' && next.host !== old?.host) {
    const state = battle?.current
    const me = state?.players.find((p) => p.id === myId)
    if (state && me) overlay.innerHTML = resultPage(state, me, next.rules, next.host === myId, next.open, true)
  } else if (resumed) battle?.reconnect()
  status()
}

link.onStatus = status
link.onMessage = (m) => {
  if (m.k === 'error') {
    busy = false
    if (m.fatal) leave()
    notice(m.message)
    if (!m.fatal && page === 'lobby') show('lobby')
  }
  if (m.k === 'welcome') {
    busy = false
    const resumed = room?.code === m.room.code
    myId = m.id
    clearInvite()
    changeRoom(m.room, true)
    if (resumed) notice('Connection restored.')
  }
  if (m.k === 'room' && room?.code === m.room.code) changeRoom(m.room)
  if (m.k === 'state' && room) {
    latest = m
    battle?.receive(m)
  }
}

async function copyInvite() {
  if (!room) return
  const url = new URL('./', document.baseURI)
  url.pathname = url.pathname.replace(/\/$/, '') || '/'
  url.hash = 'room=' + room.code
  try {
    if (!navigator.clipboard) throw Error('Clipboard unavailable')
    await navigator.clipboard.writeText(url.href)
    notice('Invite link copied.')
  } catch {
    const input = document.createElement('input')
    input.value = url.href
    document.body.appendChild(input)
    input.select()
    let ok = false
    try {
      ok = document.execCommand('copy')
    } catch {
      /* The selectable room code is always available. */
    }
    input.remove()
    notice(ok ? 'Invite link copied.' : 'Share room code ' + room.code + ' on this server.')
  }
}
function join() {
  const code = document.querySelector<HTMLInputElement>('#invite')!.value.trim().toUpperCase()
  if (!/^[A-Z0-9]{6}$/.test(code)) return notice('Enter a six-character room code.')
  request({ k: 'join', profile: prefs.profile, code }, true)
}
function saveName() {
  const value = document.querySelector<HTMLInputElement>('#callsign')!.value
  if (!/[\p{L}\p{N}]/u.test(value)) return notice('Enter a callsign with at least one letter or number.')
  prefs.profile.name = safeName(value)
  save()
  show('home')
}

function run(id: string) {
  if (page === 'loading' || busy) return
  sound.unlock()
  sound.click()
  if (id === 'quick') return void begin({ ...prefs.solo }, false)
  if (id === 'garage') return void openGarage()
  if (id === 'equip') {
    garage?.equip()
    show('home')
    return
  }
  if (garage && /^(pick|paint)-/.test(id)) {
    garage.select(id)
    return
  }
  if (id === 'sound') {
    prefs.muted = !prefs.muted
    save()
    sound.refresh()
    show('home')
    return
  }
  if (id === 'full') {
    if (!document.fullscreenEnabled) return notice('Fullscreen is unavailable in this window.')
    const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
    void p?.catch(() => notice('Fullscreen is unavailable in this window.'))
    return
  }
  if (id === 'leave') return leave()
  if (id === 'resume') return pop('')
  if (id === 'pause') return pop('pause')
  if (id === 'pauseManual') return pop('manual')
  if (id === 'pauseSettings') return pop('settings')
  if (id === 'saveName') return saveName()
  if (id === 'join') return join()
  if (id === 'create') return request({ k: 'create', rules: { ...prefs.solo }, profile: prefs.profile }, true)
  if (id === 'public') {
    if (room) leave()
    return request({ k: 'public', profile: prefs.profile }, true)
  }
  if (id === 'copy') return void copyInvite()
  if (id === 'team' || id === 'start' || id === 'back') return request({ k: id })
  if (id === 'home' && room) return leave()
  if (['home', 'profile', 'multiplayer', 'manual', 'settings', 'setup'].includes(id)) show(id as Page)
}
document.addEventListener('click', (e) => {
  const target = (e.target as Element).closest<HTMLElement>('[data-action]')
  if (!target) return
  e.preventDefault()
  run(target.dataset.action!)
})
document.addEventListener('pointerover', (e) => {
  const button = (e.target as Element).closest('button')
  if (button && !button.contains(e.relatedTarget as Node | null) && page !== 'battle') sound.click(true)
})
document.addEventListener('submit', (e) => {
  e.preventDefault()
  run((e.target as HTMLFormElement).id === 'joinForm' ? 'join' : 'saveName')
})
document.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement
  if (el.type === 'range') {
    el.nextElementSibling!.textContent = el.value + '%'
    if (el.dataset.option === 'volume') {
      prefs.volume = Number(el.value) / 100
      sound.refresh()
    }
    if (el.dataset.option === 'sensitivity') prefs.sensitivity = Number(el.value) / 100
    save()
  }
  if (el.id === 'invite') el.value = el.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
})
document.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement
  const key = el.dataset.option
  if (!key) return
  if (['mode', 'size', 'difficulty', 'fill', 'map'].includes(key)) {
    const v = key === 'size' ? Number(el.value) : key === 'fill' ? el.checked : el.value
    const rules = rulesOf({ ...(room?.rules ?? prefs.solo), [key]: v })
    if (room) return request({ k: 'rules', rules })
    prefs.solo = rules
    const description = screens.querySelector('.rules .subtext')
    if (description) description.textContent = MODE[rules.mode].desc
  } else if (key === 'quality') prefs.quality = el.value as typeof prefs.quality
  else if (key === 'audio') prefs.muted = !el.checked
  else if (key === 'music' || key === 'shake' || key === 'invert' || key === 'assist') prefs[key] = el.checked
  sound.refresh()
  save()
})
document.addEventListener(
  'keydown',
  (e) => {
    if (e.repeat || e.metaKey || e.altKey || e.ctrlKey) return
    if (page === 'battle' && !dialog) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopImmediatePropagation()
      if (page === 'battle') pop(dialog === 'pause' ? '' : 'pause')
      else if (page === 'loading' || page === 'lobby' || page === 'results') leave()
      else if (page !== 'home') show('home')
      return
    }
    if (page === 'home') {
      if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault()
        run('quick')
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('nav button'))
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
        buttons[i === -1 ? 0 : (i + buttons.length + (e.key === 'ArrowDown' ? 1 : -1)) % buttons.length].focus()
      }
    }
  },
  true
)
document.addEventListener('fullscreenchange', () => {
  const btn = document.querySelector<HTMLElement>('[data-action=full]')
  if (btn) btn.innerHTML = icon(document.fullscreenElement ? 'exitFull' : 'full')
})
document.addEventListener('visibilitychange', () => sound.refresh())
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault()
  fail('WebGL context lost')
  gl = undefined
})
window.addEventListener('resize', () => {
  battle?.resize()
  garage?.resize()
})
window.addEventListener('pagehide', () => link.leave())
backdrop()
show(invite ? 'multiplayer' : 'home')
link.connect()
