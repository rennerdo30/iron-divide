// A real-time end-to-end run. All player actions travel from the two browser
// windows. Nothing in this test advances the clock or changes the score.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, delay } from './session.mjs'

test('two browsers play an entire network round with eight bots', { timeout: 420_000 }, async (t) => {
  const { client, game } = await setup(t)
  const host = await client('Indigo', { viewport: { width: 1536, height: 900 } })
  const guest = await client('Sage', { viewport: { width: 1280, height: 768 } })
  await host.rename()
  await guest.rename()
  await host.click('multiplayer')
  await host.click('create')
  const map = process.env.WINTER ? 'winter' : 'bocage'
  await host.select('map', map)
  const code = await host.p.locator('.invite strong').innerText()
  await guest.click('multiplayer')
  await guest.p.locator('#invite').fill(code)
  await guest.click('join')
  await host.p.locator('.member').filter({ hasText: 'Sage' }).waitFor()
  const room = game.arena.games.get(code)
  assert.equal(room.rules.map, map)
  await host.click('start')
  await Promise.all([host.playing(), guest.playing()])
  const team = [host, guest]
  for (const { p } of team) {
    await p.evaluate(() => {
      window.samples = []
      let n = 0,
        start = performance.now()
      const frame = (t) => {
        n++
        if (t - start > 1500) {
          window.samples.push((n * 1000) / (t - start))
          start = t
          n = 0
        }
        requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    })
    await p.keyboard.down('w')
    await p.keyboard.down('Space')
  }
  const { state } = room.match
  assert.equal(state.players.length, 10)
  assert.equal(state.players.filter((p) => p.bot).length, 8)
  let prev = -1
  while (state.winner === null) {
    const second = Math.floor(state.time)
    if (second !== prev) {
      // Vary the two input streams to exercise turning, braking, recovery
      // and new scenery as each player returns from a knockout.
      for (const [i, { p }] of team.entries()) {
        const dir = (Math.floor(second / 14) + i) % 2 ? 'a' : 'd'
        const start = second % 14
        if (start === 8 + i) {
          await p.keyboard.up('w')
          await p.keyboard.down(dir)
        } else if (start === 9 + i) {
          await p.keyboard.up(dir)
          await p.keyboard.down('w')
        } else if (start === 12) {
          await p.keyboard.down('x')
        } else if (start === 13) {
          await p.keyboard.up('x')
        }
      }
      if (second >= 0 && second % 15 === 0)
        console.log(
          second + ' s',
          state.score,
          state.zones.map((z) => z.owner)
        )
      if (second >= 0 && (second % 10 === 0 || [3, 5, 6, 7, 9, 11, 16, 19].includes(second)))
        await host.capture(map + '-' + second, 25)
      prev = second
    }
    await delay(89)
  }
  for (const [i, { p }] of team.entries()) {
    const heading = p.locator('.results h2')
    await heading.waitFor()
    const outcome = state.winner === -1 ? 'draw' : state.winner === room.roster[i].team ? 'victory' : 'defeat'
    assert.equal((await heading.innerText()).toLowerCase(), outcome)
    const fps = await p.evaluate(() => window.samples)
    console.log(
      outcome,
      'average browser frame rate',
      Math.round(fps.reduce((a, b) => a + b, 0) / fps.length),
      'over',
      fps.length,
      'samples'
    )
  }
  await host.capture(map + '-results')
  assert.ok(state.players.some((p) => p.kills))
  assert.ok(state.fallen.some((w) => w !== 0))
  console.log('Finished after', state.time.toFixed(1), 'seconds', state.score)
})
