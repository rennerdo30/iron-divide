import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, waitFor, delay, useWebKit } from './session.mjs'

test('two browser clients configure, fight, reconnect and replay under a shared site path', async (t) => {
  const { game, client } = await setup(t, '/iron-divide')
  const a = await client('Juniper')
  await a.rename()
  await a.capture('home')
  await a.click('multiplayer')
  await a.click('create')
  await a.select('map', 'winter')
  await a.select('mode', 'clash')
  await a.select('size', '1')
  await a.p.locator('[data-option=fill]').uncheck()
  const code = await a.p.locator('.invite strong').innerText()
  assert.match(code, /^[A-Z0-9]{6}$/)
  // Copy through a test clipboard to avoid modifying the system clipboard.
  await a.p.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text) => {
          window.lastInvite = text
        },
      },
    })
  })
  await a.click('copy')
  const link = new URL(await a.p.evaluate(() => window.lastInvite))
  assert.equal(link.search, '')
  assert.equal(link.hash, '#room=' + code)
  assert.equal(link.origin, new URL(a.p.url()).origin)
  assert.equal(link.pathname, '/iron-divide')
  const room = game.arena.games.get(code)
  assert.ok(room)
  const b = await client('Copper')
  await b.rename()
  await b.p.goto(link.href)
  await b.p.locator('#invite').waitFor()
  assert.equal(await b.p.locator('#invite').inputValue(), code)
  await b.p.locator('#invite').fill(code.toLowerCase())
  await b.click('join')
  await b.p.locator('.invite strong').waitFor()
  assert.equal(new URL(b.p.url()).hash, '')
  await a.p.locator('.member').filter({ hasText: 'Copper' }).waitFor()
  assert.equal(await b.p.locator('[data-option=map]').isDisabled(), true)
  assert.equal(room.rules.map, 'winter')
  assert.equal(room.rules.mode, 'clash')
  assert.equal(room.rules.size, 1)
  assert.equal(room.rules.fill, false)
  await a.capture('lobby')
  await a.click('start')
  await Promise.all([a.playing(), b.playing()])
  await waitFor(() => room.match.state.time >= 0, 'countdown', 6500)
  const [host, guest] = room.match.state.players
  assert.equal(room.match.state.players.length, 2)
  await Promise.all([a.p.keyboard.down('w'), b.p.keyboard.down('w')])
  await waitFor(() => host.speed > 4 && guest.speed > 4, 'both vehicles moving')
  await waitFor(() => host.z < 98 && guest.z > -98, 'both players leaving spawn')
  await a.p.keyboard.up('w')
  await b.p.keyboard.up('w')
  await a.p.keyboard.down('Space')
  await waitFor(() => host.cooldown > 1, 'fire')
  await a.p.keyboard.up('Space')
  await a.capture('winter')
  await b.p.keyboard.down('Tab')
  await b.p.locator('#board').getByText('Juniper', { exact: true }).waitFor()
  await b.capture('score')
  await b.p.keyboard.up('Tab')
  const seat = room.participants.get(guest.id)
  const oldConnection = seat.client
  b.expectDrop(true)
  oldConnection.ws.terminate()
  await waitFor(() => seat.client && seat.client !== oldConnection, 'seat recovery')
  b.expectDrop(false)
  await b.p.keyboard.down('a')
  const yaw = guest.yaw
  await waitFor(() => Math.abs(guest.yaw - yaw) > 0.2, 'input after reconnect')
  await b.p.keyboard.up('a')
  // End the round deterministically for result and rematch UI coverage.
  room.match.state.score[host.team] = 20
  await a.p.locator('.results h2').waitFor()
  await b.p.locator('.results h2').waitFor()
  assert.equal(
    await a.p
      .locator('.results h2')
      .innerText()
      .then((s) => s.toLowerCase()),
    'victory'
  )
  assert.equal(
    await b.p
      .locator('.results h2')
      .innerText()
      .then((s) => s.toLowerCase()),
    'defeat'
  )
  await a.capture('result')
  await a.click('back')
  await b.p.locator('.invite strong').waitFor()
  await a.click('start')
  await Promise.all([a.playing(), b.playing()])
  assert.equal(room.match.state.round, 2)
  await Promise.all([a.p.keyboard.down('w'), b.p.keyboard.down('w')])
  await waitFor(
    () => room.match.state.players.every((p) => p.speed > 2),
    'both clients moving in the rematch',
    5800
  )
  await Promise.all([a.p.keyboard.up('w'), b.p.keyboard.up('w')])
  // A host may leave at the results screen. The remaining player then needs
  // the return-to-lobby action without having to reload or rejoin the room.
  room.match.state.score[host.team] = 20
  await b.p.locator('.results h2').waitFor()
  await a.p.locator('.results h2').waitFor()
  await a.click('leave')
  await b.click('back')
  await b.p.locator('[data-action=start]').waitFor()
  await b.click('leave')
  await waitFor(() => game.arena.games.size === 0, 'empty room cleanup')
})

test('garage, local battle, camera, pause, audio and settings survive the menu loop', async (t) => {
  const { client } = await setup(t)
  const a = await client('Solo', { viewport: { width: 1440, height: 900 } })
  await a.click('garage')
  await a.p.locator('.garage').waitFor()
  await a.capture('garage')
  await checkScene(a.p, { x: 663, y: 315, width: 549, height: 288 })
  await a.click('pick-kestrel')
  await a.click('paint-4')
  await a.click('equip')
  await a.click('sound')
  await a.click('settings')
  assert.equal(await a.p.locator('[data-option=audio]').isChecked(), false)
  await a.p.locator('[data-option=audio]').check()
  await a.click('home')
  await a.p.reload()
  await a.click('garage')
  await a.p.locator('[data-action=pick-kestrel][aria-pressed=true]').waitFor()
  await a.p.locator('[data-action=paint-4][aria-pressed=true]').waitFor()
  await a.click('home')
  await a.click('setup')
  await a.select('mode', 'clash')
  await a.p.locator('.rules .subtext').filter({ hasText: '20' }).waitFor()
  await a.select('mode', 'conquest')
  await a.select('difficulty', 'rookie')
  await a.click('quick')
  await a.playing()
  await a.capture('deploy')
  await a.p.keyboard.down('w')
  await delay(4700)
  await a.p.keyboard.up('w')
  await a.capture('normandy')
  await a.p.keyboard.press('m')
  await a.capture('map')
  await a.p.keyboard.press('m')
  await a.p.keyboard.down('Shift')
  await a.capture('zoom')
  await a.p.keyboard.up('Shift')
  await a.p.keyboard.press('Escape')
  await a.click('pauseManual')
  await a.click('pause')
  await a.click('resume')
  await a.p.waitForSelector('#overlay:empty', { state: 'attached' })
  await delay(220)
  await a.p.keyboard.press('Escape')
  await a.click('leave')
  await a.p.locator('.main-menu').waitFor()
})

test('public matchmaking works from desktop and a touch viewport', async (t) => {
  const { game, client } = await setup(t)
  const a = await client('Touch', {
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 1,
  })
  await a.capture('menu')
  await a.click('garage')
  await a.p.locator('.garage').waitFor()
  await a.capture('garage')
  await checkScene(a.p, { x: 47, y: 186, width: 295, height: 177 })
  await a.click('equip')
  await a.click('multiplayer')
  await a.click('public')
  await a.playing()
  const b = await client('Desktop')
  await b.click('multiplayer')
  await b.click('public')
  await b.playing()
  assert.equal(game.arena.games.size, 1)
  const room = [...game.arena.games.values()][0]
  assert.equal(room.roster.length, 2)
  assert.equal(room.match.state.players.filter((p) => p.bot).length, 8)
  await waitFor(() => room.match.state.time >= 0, 'countdown', 6500)
  const host = room.match.state.players.find((q) => q.id === room.host)
  await a.capture('portrait')
  await a.p.setViewportSize({ width: 844, height: 390 })
  await a.capture('landscape')
  if (!useWebKit) {
    const driver = await a.p.context().newCDPSession(a.p)
    const touch = (type, points) => driver.send('Input.dispatchTouchEvent', { type, touchPoints: points })
    const steer = [{ id: 1, x: 97, y: 261 }]
    await touch('touchStart', steer)
    await touch('touchMove', [{ id: 1, x: 97, y: 186 }])
    await waitFor(() => host.speed > 4, 'touch steering')
    await touch('touchEnd', [])
  }
  await a.p.locator('.touch-fire').tap()
  await waitFor(() => host.cooldown > 0, 'touch firing')
  await a.p.locator('.touch-scope').tap()
  await a.capture('scope')
  await a.p.locator('.touch-scope').tap()
  await a.p.locator('.hud-menu').tap()
  await a.click('leave')
  await waitFor(() => room.roster.length === 1, 'public bot refill')
  assert.equal(room.match.state.players.filter((p) => p.bot).length, 9)
  await b.p.keyboard.press('Escape')
  await b.click('leave')
  await waitFor(() => game.arena.games.size === 0, 'public game cleanup')
})

// A DOM assertion cannot tell when the camera has passed through a wall.
// Sample the vehicle area of the actual composited frame in both orientations.
async function checkScene(page, clip) {
  const frame = await page.screenshot({ clip })
  const contrast = await page.evaluate(
    async (src) => {
      const img = new Image()
      img.src = src
      await img.decode()
      const ctx = document.createElement('canvas').getContext('2d')
      ctx.drawImage(img, 0, 0, 80, 48)
      const pixels = ctx.getImageData(0, 0, 80, 48).data
      let sum = 0,
        sumSquare = 0
      for (let i = 1; i < pixels.length; i += 4) {
        sum += pixels[i]
        sumSquare += pixels[i] * pixels[i]
      }
      const count = pixels.length / 4
      return Math.sqrt(sumSquare / count - (sum / count) ** 2)
    },
    'data:image/png;base64,' + frame.toString('base64')
  )
  assert.ok(contrast > 15, 'Rendered vehicle is visible. Image contrast was ' + contrast.toFixed(2))
}
