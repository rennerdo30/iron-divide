import { strict as assert } from 'node:assert'
import test from 'node:test'
import { Playback } from '../src/client/sync.js'
import { Match, movePlayer } from '../src/shared/game.js'
import { DEFAULT_RULES, STEP, idle, type Member } from '../src/shared/rules.js'

function running() {
  const roster: Member[] = [0, 1].map((i) => ({
    id: i + 1,
    team: i ? 1 : 0,
    name: 'Side ' + i,
    vehicle: 'vanguard',
    paint: 0,
    bot: false,
  }))
  const match = new Match({ ...DEFAULT_RULES, fill: false }, roster)
  match.state.time = 1
  const view = new Playback(match.field, 1, true)
  view.confirm(match.state, 0)
  view.interpolate(match.state, STEP)
  return { match, view }
}

test('client replays only unacknowledged movement, never speculative hits or score', () => {
  const { match, view } = running()
  const input = { ...idle(0.44), move: 1, steer: 0.3, fire: true }
  const original = structuredClone(match.state)
  assert.equal(view.input(input), 1)
  assert.equal(view.input(input), 2)
  const predicted = view.interpolate(match.state, 1)
  assert.ok(predicted.players[0].z < original.players[0].z)
  assert.deepEqual(match.state, original)
  assert.deepEqual(predicted.shots, [])
  assert.equal(predicted.players[0].cooldown, 0)
  assert.deepEqual(predicted.score, [0, 0])
  match.step(new Map([[1, input]]))
  const expected = { ...match.state.players[0] }
  movePlayer(expected, input, match.field, STEP)
  view.confirm(match.state, 1)
  const display = view.interpolate(match.state, 1)
  assert.ok(Math.abs(expected.z - display.players[0].z) < 1e-7)
  assert.equal(display.players[0].cooldown, match.state.players[0].cooldown)
  view.confirm(match.state, 2)
  assert.equal(view.interpolate(match.state, 1).players[0].z, match.state.players[0].z)
})

test('discontinuous poses snap at a knockout, respawn or reconnection', () => {
  const { match, view } = running()
  const me = match.state.players[0]
  view.input({ ...idle(0), move: 1 })
  me.deaths++
  me.dead = 7
  me.hp = 0
  me.z -= 3
  view.confirm(match.state, 0)
  assert.equal(view.interpolate(match.state, 0.004).players[0].z, me.z)
  Object.assign(me, { z: 109, dead: 0, hp: 120, shield: 4 })
  view.confirm(match.state, 0)
  assert.deepEqual(view.interpolate(match.state, 0.004).players[0], me)
  view.input({ ...idle(0), move: -1 })
  view.reset()
  me.z = 106
  view.confirm(match.state, 0)
  assert.deepEqual(view.interpolate(match.state, STEP).players[0], me)
})

test('remote rotation takes the shortest arc through the heading boundary', () => {
  const { match, view } = running()
  const other = match.state.players[1]
  other.yaw = -Math.PI + 0.082
  const rendered = view.interpolate(match.state, STEP).players[1]
  assert.ok(Math.abs(rendered.yaw) > 3)
  assert.notEqual(rendered.yaw, other.yaw)
})
