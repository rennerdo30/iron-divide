import type { MapId, Team } from './maps.js'
import { clamp, wrap, type Point, type Vec3 } from './math.js'

export const VEHICLES = {
  kestrel: {
    name: 'Kestrel',
    role: 'Light',
    hp: 90,
    speed: 17,
    turn: 1.82,
    track: 3.2,
    power: 23,
    delay: 1.35,
    scale: 0.9,
  },
  vanguard: {
    name: 'Vanguard',
    role: 'Medium',
    hp: 120,
    speed: 13,
    turn: 1.45,
    track: 2.5,
    power: 36,
    delay: 2.15,
    scale: 1,
  },
  bastion: {
    name: 'Bastion',
    role: 'Heavy',
    hp: 165,
    speed: 10,
    turn: 1.15,
    track: 2,
    power: 51,
    delay: 3.25,
    scale: 1.08,
  },
} as const
export const VEHICLE_IDS = Object.keys(VEHICLES) as VehicleId[]
export type VehicleId = keyof typeof VEHICLES
export const PAINTS = ['Olive drab', 'Dune', 'Slate', 'Winter', 'Woodland'] as const
export type Difficulty = 'rookie' | 'regular' | 'veteran'
export type Mode = 'conquest' | 'clash'
export const MODE = {
  conquest: { name: 'Conquest', goal: 300, desc: 'Hold sectors to score. First to 300 wins.' },
  clash: { name: 'Team clash', goal: 20, desc: 'Take out opposing tanks. First to 20 wins.' },
} as const
export const STEP = 1 / 30
export const SNAPSHOT_HZ = 15
export const SHOT_SPEED = 110
export const ROUND_SECONDS = 360
export const RESPAWN = 7
export const WARMUP = 3
export const TEAM_NAMES = ['Amber', 'Granite'] as const
export const TAGS = 'ABC'
export const DEFAULT_RULES: Rules = { map: 'bocage', mode: 'conquest', fill: true, difficulty: 'regular', size: 5 }

export type Rules = { map: MapId; mode: Mode; difficulty: Difficulty; fill: boolean; size: number }
export type Profile = { name: string; vehicle: VehicleId; paint: number }
export type Member = Profile & { id: number; team: Team; bot: boolean }
export type Player = Member &
  Point & {
    yaw: number
    aim: number
    slope: number
    speed: number
    hp: number
    cooldown: number
    dead: number
    shield: number
    kills: number
    deaths: number
    caps: number
    damage: number
  }
export type Zone = Point & { owner: Team | -1; progress: number; contested: boolean; presence: number }
export type Shot = Vec3 & {
  id: number
  owner: number
  vx: number
  vz: number
  vy: number
  life: number
  damage: number
  team: Team
}
export type Input = { move: number; steer: number; aim: number; slope: number; fire: boolean; brake: boolean }
export const idle = (aim: number): Input => ({ move: 0, steer: 0, aim, slope: 0, fire: false, brake: false })
export type State = {
  time: number
  players: Player[]
  shots: Shot[]
  zones: Zone[]
  score: [number, number]
  winner: Team | -1 | null
  round: number
  fallen: number[]
}
export type GameEvent =
  | { k: 'fire'; p: Vec3; id: number; aim: number; slope: number }
  | { k: 'hit'; p: Vec3; id: number; target: number; damage: number; kill: boolean }
  | { k: 'capture'; zone: number; team: Team }
  | { k: 'spawn'; id: number }
  | { k: 'crush'; id: number; p: Vec3; large: boolean }
export type Room = {
  code: string
  host: number
  roster: Member[]
  rules: Rules
  open: boolean
  phase: 'lobby' | 'battle' | 'result'
}
export type Request =
  | { k: 'create'; profile: Profile; rules: Rules }
  | { k: 'join'; profile: Profile; code: string }
  | { k: 'public'; profile: Profile }
  | { k: 'resume'; token: string; code: string }
  | { k: 'input'; input: Input; seq: number }
  | { k: 'rules'; rules: Rules }
  | { k: 'team' | 'start' | 'back' | 'leave' }
  | { k: 'ping'; t: number }
export type Reply =
  | { k: 'welcome'; id: number; room: Room; token: string }
  | { k: 'room'; room: Room }
  | { k: 'state'; state: State; events: GameEvent[]; seq: number }
  | { k: 'status'; online: number }
  | { k: 'pong'; t: number }
  | { k: 'error'; message: string; fatal?: boolean }

export function safeName(name: unknown) {
  const clean =
    typeof name === 'string'
      ? name
          .normalize('NFKC')
          .replace(/[^\p{L}\p{N} ._-]+/gu, '')
          .trim()
          .replace(/\s+/g, ' ')
      : ''
  return Array.from(clean).slice(0, 16).join('').trim() || 'Commander'
}

export function uniqueName(base: string, players: Pick<Member, 'name'>[]) {
  const inUse = new Set(players.map((p) => p.name.toLowerCase()))
  let name = base
  for (let n = 2; inUse.has(name.toLowerCase()); n++) {
    const suffix = ' ' + n
    name =
      Array.from(base)
        .slice(0, 16 - suffix.length)
        .join('')
        .trimEnd() + suffix
  }
  return name
}
const integer = (x: unknown, fallback: number, lo: number, hi: number) =>
  typeof x === 'number' && Number.isInteger(x) ? clamp(x, lo, hi) : fallback
export function profileOf(p?: Partial<Profile> | null): Profile {
  return {
    name: safeName(p?.name),
    vehicle: p?.vehicle && VEHICLE_IDS.includes(p.vehicle) ? p.vehicle : 'vanguard',
    paint: integer(p?.paint, 0, 0, PAINTS.length - 1),
  }
}
export function rulesOf(r?: Partial<Rules> | null): Rules {
  return {
    map: r?.map === 'winter' ? 'winter' : 'bocage',
    difficulty: r?.difficulty === 'rookie' || r?.difficulty === 'veteran' ? r.difficulty : 'regular',
    mode: r?.mode === 'clash' ? 'clash' : 'conquest',
    fill: r?.fill !== false,
    size: integer(r?.size, 5, 1, 5),
  }
}
export function inputOf(i?: Input): Input | null {
  if (!i || ![i.move, i.steer, i.aim, i.slope].every(Number.isFinite)) return null
  return {
    move: clamp(i.move, -1, 1),
    steer: clamp(i.steer, -1, 1),
    aim: wrap(i.aim % (Math.PI * 2)),
    slope: clamp(i.slope, -0.45, 0.38),
    fire: i.fire === true,
    brake: i.brake === true,
  }
}
