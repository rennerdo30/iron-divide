import assert from 'node:assert/strict'
import test from 'node:test'
import { Match } from '../src/shared/game.js'
import { getField, MAPS, RADIUS, spawnPoint, type MapId } from '../src/shared/maps.js'
import { dist } from '../src/shared/math.js'
import { getNavigator } from '../src/shared/navigation.js'
import { fallSide, getRoadside } from '../src/shared/roadside.js'
import {
  DEFAULT_RULES,
  MODE,
  RESPAWN,
  STEP,
  VEHICLES,
  idle,
  inputOf,
  profileOf,
  rulesOf,
  type Member,
} from '../src/shared/rules.js'

const crew: Member[] = [0, 1].map((i) => ({
  id: i + 1,
  bot: false,
  team: i ? 1 : 0,
  name: 'P' + i,
  vehicle: 'vanguard',
  paint: 0,
}))
const duel = () => new Match({ ...DEFAULT_RULES, fill: false }, crew)
const empty = new Map()
for (const map of Object.keys(MAPS) as MapId[]) {
  test(map + ' spawns are open and connected to every sector', () => {
    const f = getField(map),
      nav = getNavigator(f)
    for (const team of [0, 1] as const)
      for (let i = 0; i < 11; i++)
        for (let r = 0; r < 2; r++) {
          const start = spawnPoint(team, i, r)
          assert.ok(!f.blocked(start.x, start.z, RADIUS))
          for (const end of f.centers) {
            const route = nav.path(start, end)
            assert.ok(route.length && dist(route.at(-1)!, end) < 1)
            for (let j = 0; j < route.length; j++) assert.ok(nav.clear(route[j - 1] ?? start, route[j]))
          }
        }
  })
  for (const mode of ['conquest', 'clash'] as const) {
    test(map + ' ' + mode + ' bots finish a full match deterministically', () => {
      const play = () => {
        const game = new Match({ ...DEFAULT_RULES, map, mode }, [])
        let i = 0
        while (game.state.winner === null && i++ < 11_000) {
          game.step(empty)
          game.takeEvents()
        }
        assert.equal(Math.max(...game.state.score), MODE[mode].goal)
        assert.equal(game.state.players.length, 10)
        assert.ok(game.state.players.every((p) => !Number.isNaN(p.x) && p.hp >= 0))
        assert.ok(game.state.players.some((p) => p.kills > 0))
        const done = structuredClone(game.state)
        game.step(empty)
        assert.deepEqual(game.state, done)
        return done
      }
      assert.deepEqual(play(), play())
    })
  }
}

test('a hit awards damage once, respects cooldown, gives a point and respawns', () => {
  const m = duel()
  m.state.time = 0
  const [a, b] = m.state.players
  Object.assign(a, { x: 0, z: 14, shield: 0, aim: 0 })
  Object.assign(b, { x: 0, z: -14, shield: 0, hp: 15 })
  const input = new Map([[a.id, { ...idle(0), fire: true }]])
  for (let i = 0; i < 30; i++) m.step(input)
  assert.equal(a.kills, 1)
  assert.equal(a.damage, 15)
  assert.equal(b.hp, 0)
  assert.ok(b.dead > 0)
  assert.equal(m.takeEvents().filter((e) => e.k === 'fire').length, 1)
  assert.equal(m.state.score[0], 5)
  for (let i = 0; i < Math.ceil(RESPAWN / STEP); i++) m.step(empty)
  assert.ok(b.shield > 0)
  assert.equal(b.hp, VEHICLES.vanguard.hp)
})

test('two opposing occupants contest capture and stop scoring', () => {
  const m = duel()
  m.state.time = 0
  const [a, b] = m.state.players
  Object.assign(a, { x: 0, z: -4 })
  Object.assign(b, { x: 0, z: 4 })
  const zone = m.state.zones[1]
  for (let i = 0; i < 180; i++) m.step(empty)
  assert.ok(zone.contested)
  assert.equal(zone.owner, -1)
  b.z = 55
  for (let i = 0; i < 180; i++) m.step(empty)
  assert.equal(zone.owner, 0)
  assert.ok(m.state.score[0] >= 1)
  assert.equal(a.caps, 1)
  b.z = 4
  const prior = m.state.score[0]
  for (let i = 0; i < 90; i++) m.step(empty)
  assert.equal(m.state.score[0], prior)
})

test('scenery blocks sight and movement through a house', () => {
  const f = getField('bocage')
  const p = { x: 16, z: 14.5 }
  assert.ok(f.blocked(p.x, p.z, RADIUS))
  f.resolve(p)
  assert.ok(!f.blocked(p.x, p.z, RADIUS - 0.001))
  assert.ok(f.trace({ x: 0, z: 14, y: 3 }, { x: 35, z: 14, y: 3 }) < 0.5)
  assert.equal(f.trace({ x: 0, z: 14, y: 20 }, { x: 35, z: 14, y: 20 }), 1)
})

test('untrusted player fields cannot select arbitrary assets, stats or unsafe markup', () => {
  assert.equal(inputOf({ ...idle(1), steer: NaN }), null)
  assert.equal(inputOf({ ...idle(1), move: 300 })?.move, 1)
  assert.equal(profileOf({ name: '<b>Bob</b>' }).name, 'bBobb')
  assert.equal(profileOf({ vehicle: 'constructor' as never }).vehicle, 'vanguard')
  assert.equal(rulesOf({ size: 100 }).size, 5)
})

test('fences and poles fall only once and are independent between rounds on a shared field', () => {
  for (const map of ['bocage', 'winter'] as const) {
    const first = new Match({ ...DEFAULT_RULES, map, fill: false }, crew)
    const second = new Match({ ...DEFAULT_RULES, map, fill: false }, crew)
    const roadside = getRoadside(first.field)
    first.state.time = 0
    for (const pole of [false, true]) {
      const post = roadside.posts.find(
        (p) => p.pole === pole && !first.field.blocked(p.x, p.z, 2.75) && Math.abs(p.z) < 123 && Math.abs(p.x) < 123
      )!
      assert.ok(post)
      const player = first.state.players[0]
      Object.assign(player, { x: post.x, z: post.z, speed: 7, yaw: Math.atan2(post.acrossX, -post.acrossZ) })
      first.step(empty)
      assert.equal(fallSide(first.state.fallen, post.index), 1)
      assert.equal(fallSide(second.state.fallen, post.index), 0)
      assert.ok(first.takeEvents().some((e) => e.k === 'crush' && e.large === pole))
      first.step(empty)
      assert.ok(!first.takeEvents().some((e) => e.k === 'crush' && e.p.x === post.x && e.p.z === post.z))
    }
    assert.ok(Math.max(...first.state.fallen) < 2 ** 30)
  }
})

test('friendly vehicles take no damage and a respawn shield absorbs an incoming hit', () => {
  const game = duel()
  game.state.time = 0
  const [a, b] = game.state.players
  Object.assign(a, { x: 0, z: 14, shield: 1 })
  Object.assign(b, { x: 0, z: -14, shield: 3 })
  const friend = game.add({ ...crew[0], id: 3, name: 'Wing' })
  Object.assign(friend, { x: 0, z: 0, shield: 0 })
  const fire = new Map([[a.id, { ...idle(0), fire: true }]])
  for (let i = 0; i < 19; i++) game.step(fire)
  assert.equal(friend.hp, 120)
  assert.equal(b.hp, 120)
  assert.equal(a.shield, 0)
  assert.ok(game.takeEvents().some((e) => e.k === 'hit' && e.target === b.id && e.damage === 0))
  assert.equal(a.damage, 0)
})

test('an even score at the time limit draws, and a lead wins', () => {
  for (const [delta, winner] of [
    [0, -1],
    [1, 0],
  ]) {
    const game = duel()
    game.state.time = 360 - STEP / 2
    game.state.score = [65 + delta, 65]
    game.step(empty)
    assert.equal(game.state.winner, winner)
  }
})
