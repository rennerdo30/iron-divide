import { MAPS, type MapId } from '../shared/maps.js'
import { MODE, TEAM_NAMES, VEHICLES, type Room, type Rules } from '../shared/rules.js'
import { icon, type Icon } from './icons.js'
import { prefs, touchDevice } from './prefs.js'

export const action = (id: string, text: string, glyph?: Icon, className = '', extra = '') =>
  `<button class="action ${className}" data-action="${id}" ${extra}>${glyph ? icon(glyph) : ''}<span>${text}</span></button>`
export const square = (id: string, name: string, glyph: Icon, className = '') =>
  `<button aria-label="${name}" title="${name}" class="square ${className}" data-action="${id}">${icon(glyph)}</button>`
export const small = (text: string) => `<div class="eyebrow">${text}</div>`
export const divider = '<i class="divide"></i>'
export const wordmark = `<h1 class="title" aria-label="Iron Divide"><span>IRON<i class="bars"><i></i><i></i><i></i></i></span><span>DIVIDE</span></h1>`
export function home() {
  const { profile, solo } = prefs,
    map = MAPS[solo.map]
  return `<div class="home page">
    <div class="topright">
      <button class="identity" data-action="profile" title="Edit callsign">
        <i>${icon('profile', 25)}</i><span>${profile.name}</span>${icon('edit', 14)}
      </button>
      ${square('sound', prefs.muted ? 'Unmute audio' : 'Mute audio', prefs.muted ? 'mute' : 'sound')}
      ${document.fullscreenEnabled ? square('full', 'Toggle fullscreen', document.fullscreenElement ? 'exitFull' : 'full') : ''}
    </div>
    <div class="main-menu">
      <div class="era"><i></i> WESTERN FRONT <b>${icon('star', 12)}</b> 1944</div>
      ${wordmark}
      <nav aria-label="Main menu">
        <button class="deploy action gold" data-action="quick">${icon('quick')}<span>Quick Battle</span><kbd>↵</kbd></button>
        ${action('multiplayer', 'Multiplayer', 'users')}
        ${action('garage', 'Garage', 'tank')}
        ${action('manual', 'Field manual', 'manual')}
        ${action('settings', 'Settings', 'settings')}
      </nav>
    </div>
    <footer>
      <div class="server-info"><span class="connection" data-connection></span><i></i><span>v1.0</span></div>
      <button class="location" data-action="setup" title="Configure quick battle">
        <span><strong>${map.name}</strong><small>${map.region} ${divider} ${map.date}</small></span>
        <i>${icon('tune', 21)}</i>
      </button>
    </footer>
  </div>`
}

export function panel(title: string, caption: string, content: string, wide = false, close = 'home') {
  return `<section class="page panel-page">
    <article class="panel${wide ? ' wide' : ''}">
      <header>${small(caption)}<h2>${title}</h2>${square(close, 'Back', 'close', 'transparent')}</header>
      <div class="panel-content">${content}</div>
    </article>
  </section>`
}
export function profilePage() {
  return panel(
    'Callsign',
    'Player profile',
    `
    <form id="profileForm">
      <label class="field"><span>Display name</span>
        <input id="callsign" required maxlength="16" autocomplete="off" value="${prefs.profile.name}" />
      </label>
      <p class="subtext">Your callsign appears above your tank and on the scoreboard.</p>
      ${action('saveName', 'Save callsign', 'check', 'gold block')}
    </form>`
  )
}
function keyRow(key: string, text: string) {
  return `<div class="keyrow"><span>${text}</span><div>${key
    .split('|')
    .map((x) => '<kbd>' + x + '</kbd>')
    .join('')}</div></div>`
}
export function manual(close = 'home') {
  const keys = touchDevice
    ? [
        ['Left stick', 'Drive & turn'],
        ['Swipe', 'Look around'],
        ['Crosshair', 'Fire'],
        ['Scope', 'Zoom'],
        ['II', 'Pause menu'],
      ]
    : [
        ['W|S', 'Forward / reverse'],
        ['A|D', 'Steer'],
        ['Mouse|←|→', 'Look & aim'],
        ['LMB|Space', 'Fire'],
        ['RMB|Shift', 'Hold to zoom'],
        ['X', 'Brake'],
        ['C', 'Center camera'],
        ['M', 'Toggle map'],
        ['Tab', 'Scoreboard'],
        ['Esc', 'Pause menu'],
      ]
  return panel(
    'Field manual',
    'How to play',
    `<div class="manual-grid">
    <div>
      <h3>Conquest</h3>
      <p>Drive into a marked sector and stay inside until your team takes control. Both teams inside will stall capture.</p>
      <p>Each uncontested sector earns one point per second. Each knockout earns five. Reach 300 points to win.</p>
      <h3>Team clash</h3>
      <p>First team to 20 knockouts wins. In either mode, the higher score wins when time runs out.</p>
      <h3>In the field</h3>
      <p>Blue markers are allies. Red markers are opponents. The small aim ring follows your turret. You rejoin the battle seven seconds after a knockout.</p>
      ${touchDevice ? '' : '<p>Click the battlefield to capture the mouse. If capture is unavailable, drag or use the arrow keys.</p>'}
    </div>
    <div>${keys.map(([key, label]) => keyRow(key, label)).join('')}</div>
  </div>${action(close, 'Back', 'back', 'muted block')}`,
    true,
    close
  )
}
export function select(
  id: string,
  label: string,
  current: string | number,
  items: [string | number, string][],
  disabled = false
) {
  return `<label class="option"><span>${label}</span><select data-option="${id}" ${disabled ? 'disabled' : ''}>
    ${items.map(([k, v]) => `<option value="${k}" ${current === k ? 'selected' : ''}>${v}</option>`).join('')}
    </select></label>`
}
function toggle(key: string, label: string, value: boolean, disabled = false) {
  return `<label class="option"><span>${label}</span><input type="checkbox" role="switch" data-option="${key}" ${value ? 'checked' : ''} ${disabled ? 'disabled' : ''}/></label>`
}
function slider(key: string, label: string, value: number, min: number, max: number) {
  return `<label class="option"><span>${label}</span><span class="range-wrap"><input type="range" data-option="${key}" min="${min}" max="${max}" value="${value}"><output>${value}%</output></span></label>`
}
export function settings(close = 'home') {
  return panel(
    'Settings',
    'Game options',
    `
    ${select(
      'quality',
      'Graphics',
      prefs.quality,
      [
        ['low', 'Low'],
        ['high', 'High'],
        ['ultra', 'Ultra'],
      ],
      close !== 'home'
    )}
    ${close !== 'home' ? '<p class="subtext">Graphics quality can be changed at the main menu.</p>' : ''}
    ${slider('sensitivity', 'Look sensitivity', Math.round(prefs.sensitivity * 100), 25, 300)}
    ${toggle('invert', 'Invert vertical look', prefs.invert)}
    ${toggle('assist', 'Aim assistance', prefs.assist)}
    ${toggle('shake', 'Camera shake', prefs.shake)}
    ${slider('volume', 'Master volume', Math.round(prefs.volume * 100), 0, 100)}
    ${toggle('audio', 'Game audio', !prefs.muted)}
    ${toggle('music', 'Menu music', prefs.music)}
    ${action(close, 'Done', 'check', 'gold block')}
  `,
    false,
    close
  )
}

export function rulesBlock(rules: Rules, online: boolean, readonly = false) {
  return `<div class="rules">
    ${select(
      'map',
      'Battlefield',
      rules.map,
      (Object.keys(MAPS) as MapId[]).map((id) => [
        id,
        MAPS[id].name + ' · ' + (id === 'bocage' ? 'Normandy' : 'Ardennes'),
      ]),
      readonly
    )}
    ${select(
      'mode',
      'Mode',
      rules.mode,
      [
        ['conquest', 'Conquest'],
        ['clash', 'Team clash'],
      ],
      readonly
    )}
    ${select(
      'size',
      'Team size',
      rules.size,
      [1, 2, 3, 4, 5].map((i) => [i, i + ' v ' + i]),
      readonly
    )}
    ${online ? toggle('fill', 'Fill empty slots with bots', rules.fill, readonly) : ''}
    ${
      rules.fill
        ? select(
            'difficulty',
            'Bot difficulty',
            rules.difficulty,
            [
              ['rookie', 'Rookie'],
              ['regular', 'Regular'],
              ['veteran', 'Veteran'],
            ],
            readonly
          )
        : ''
    }
    <p class="subtext">${MODE[rules.mode].desc}</p>
  </div>`
}
export function setup() {
  return panel(
    'Quick battle',
    'Solo · Battle setup',
    `${rulesBlock(prefs.solo, false)}
    ${action('quick', 'Start battle', 'quick', 'gold block')}`
  )
}
export function multiplayer(invite = '') {
  return panel(
    'Multiplayer',
    'Online play',
    `
    <div class="connect-row"><span class="connection" data-connection></span><span data-online></span></div>
    ${action('public', 'Find public match', 'quick', 'gold block')}
    <p class="subtext">Join a 5v5 Conquest match on this server. Bots fill open seats until more players join.</p>
    <h3>Private room</h3>
    ${action('create', 'Create a room', 'plus', 'create-btn')}
    <form id="joinForm"><input id="invite" value="${invite}" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="6" placeholder="ROOM CODE" aria-label="Room code" required/>
    ${action('join', 'Join', 'expand', 'join-btn')}</form>
  `
  )
}
export function lobby(room: Room, me: number) {
  const host = room.host === me
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)
  const teamBlock = (team: 0 | 1) => {
    const members = room.roster.filter((p) => p.team === team)
    const remaining = room.rules.size - members.length
    return `<div class="team-block">
      <h3>${TEAM_NAMES[team]}<small>${members.length} / ${room.rules.size}</small></h3>
      ${members
        .map(
          (
            p
          ) => `<div class="member ${p.id === me ? 'you' : ''}">${icon(p.id === room.host ? 'star' : 'profile', 16)}
        <b>${p.name}${p.id === me ? ' (you)' : ''}</b><span>${VEHICLES[p.vehicle].name}</span></div>`
        )
        .join('')}
      ${remaining > 0 ? `<div class="member dim">+ ${remaining} ${room.rules.fill ? 'bot' : 'open seat'}${remaining === 1 ? '' : 's'}</div>` : ''}
    </div>`
  }
  return panel(
    'Private room',
    'Multiplayer lobby',
    `
    <div class="invite">
      <div>${small('Room code')}<strong>${room.code}</strong></div>
      ${action('copy', 'Copy invite link', 'copy', 'copy-btn')}
    </div>
    ${local ? '<p class="subtext">This link works on this device only. For other devices, start in LAN mode and open the network address.</p>' : ''}
    <div class="lobby-columns">
      <div class="roster">${teamBlock(0)}${teamBlock(1)}
        ${action('team', 'Switch teams', 'cursor', 'switch-btn')}
      </div>
      <div>${rulesBlock(room.rules, true, !host)}</div>
    </div>
    ${host ? action('start', 'Start battle', 'quick', 'gold block') : '<p class="wait">Waiting for the host to start the battle…</p>'}
  `,
    true,
    'leave'
  )
}
export function loading(title: string, desc: string) {
  return `<div class="page loading">
    <div class="loader">
      ${small('Western front · 1944')}
      <h2>${title}</h2><p>${desc}</p>
      <div class="loadline"></div>
      <span>Preparing the battlefield</span>
    </div>
  </div>`
}
export function pause(online: boolean) {
  return panel(
    online ? 'Battle menu' : 'Paused',
    online ? 'Multiplayer · Battle continues' : 'Quick battle',
    `
    <div class="buttons">
      ${action('resume', 'Resume', 'quick', 'gold')}
      ${action('pauseManual', 'Field manual', 'manual')}
      ${action('pauseSettings', 'Settings', 'settings')}
      ${action('leave', 'Leave battle', 'back')}
    </div>`,
    false,
    'resume'
  )
}
