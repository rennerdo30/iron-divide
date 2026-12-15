import { clamp, dist2, random, segmentDist, smooth, type Point, type Vec3 } from './math.js'

export const MAPS = {
  bocage: {
    name: 'Saint-Valère',
    region: 'Normandy, France',
    date: 'June 1944',
    weather: 'Golden hour',
    zones: ['Orchard', 'Town Square', 'Old Mill'],
    seed: 8521,
  },
  winter: {
    name: 'Bois de Fer',
    region: 'Ardennes, Belgium',
    date: 'December 1944',
    weather: 'Snowfall',
    zones: ['Logging Camp', 'Crossroads', 'Hilltop'],
    seed: 446,
  },
} as const
export type MapId = keyof typeof MAPS
export type Team = 0 | 1
export const LIMIT = 130
export const RADIUS = 1.96
export const CAPTURE = 14
export type Kind = 'house' | 'barn' | 'church' | 'ruin' | 'wall' | 'rock' | 'mill' | 'pine' | 'oak' | 'dead'
export type Block = Vec3 & {
  kind: Kind
  w: number
  d: number
  h: number
  angle: number
  c: number
  s: number
  round: boolean
  radius: number
  seed: number
}
export type Road = { pts: Point[]; width: number; stone: boolean }

const centers = {
  bocage: [
    { x: -79, z: -11 },
    { x: 0, z: 0 },
    { x: 79, z: 11 },
  ],
  winter: [
    { x: -77, z: 21 },
    { x: 0, z: 0 },
    { x: 77, z: -21 },
  ],
}
const blockHeights: Record<Kind, number> = {
  house: 7.2,
  barn: 5,
  church: 12,
  ruin: 4.8,
  mill: 11,
  wall: 1.2,
  rock: 2.9,
  pine: 11,
  oak: 9,
  dead: 8,
}

export function height(id: MapId, x: number, z: number): number {
  const winter = id === 'winter'
  const w = winter ? 1 : -1
  const field =
    1.1 * Math.sin(x * 0.061) * Math.sin(z * 0.049 * w) +
    1.26 * Math.cos(0.06 * x + w * 0.034 * z) +
    0.58 * Math.cos(0.095 * z - 0.03 * x) +
    0.13 * Math.cos(x * 0.19) * Math.sin(z * 0.22) +
    0.05 * Math.cos(z * 0.31 - x * 0.29)
  const edge = Math.max(Math.abs(x), Math.abs(z))
  const mound = winter
    ? 4.5 * Math.exp(-((x - 83) ** 2 + (z + 22) ** 2) / 1400) +
      2.8 * Math.exp(-((x + 92) ** 2 + (z - 60) ** 2) / 780)
    : 0
  return (
    field * (0.15 + 0.85 * smooth(9, winter ? 30 : 51, edge)) +
    mound +
    smooth(128, 177, edge) * (6 + 2.5 * Math.sin(0.061 * z + x * 0.09) + 2 * Math.cos(z * 0.14 - x * 0.04)) +
    smooth(160, 290, edge) * (5 + 5 * Math.cos(x * 0.023 + z * 0.012) + 1.3 * Math.sin(x * 0.13 - z * 0.1))
  )
}

// A positive heading turns from north (-Z) toward east (+X).
export function spawnPoint(team: Team, slot: number, respawn = 0): Point {
  const dir = team ? -1 : 1
  const x = [0, -14, 14, -30, 30, -38, 38, -7, 7, 22, -22][(slot + respawn) % 11]
  return { x: x * dir, z: (107 - Math.abs(x) * 0.17 + (respawn % 2) * 9) * dir }
}

const CELL = 16
const key = (x: number, z: number) => (x + 64) * 128 + (z + 64)
export class Field {
  readonly blocks: Block[] = []
  readonly roads: Road[] = []
  readonly centers: Point[]
  readonly grid = new Map<number, Block[]>()
  readonly seed: number
  constructor(readonly id: MapId) {
    this.centers = centers[id]
    this.seed = MAPS[id].seed
    const rnd = random(this.seed)
    const cold = id === 'winter'
    function point([x, z]: number[]) {
      return { x, z }
    }
    const road = (width: number, stone: boolean, ...pts: number[][]) => {
      this.roads.push({ width, stone, pts: pts.map(point) })
    }
    const add = (kind: Kind, x: number, z: number, w: number, d = w, deg = 0, h = blockHeights[kind]) => {
      const angle = (deg * Math.PI) / 180
      const round = ['pine', 'oak', 'dead', 'rock', 'mill'].includes(kind)
      const b: Block = {
        kind,
        x,
        z,
        w,
        d,
        h,
        y: this.y(x, z),
        angle,
        s: Math.sin(angle),
        c: Math.cos(angle),
        radius: round ? w / 2 : Math.hypot(w, d) / 2,
        round,
        seed: Math.floor(1e6 * rnd()),
      }
      this.blocks.push(b)
      const r = b.radius + RADIUS + 2.5
      for (let i = Math.floor((x - r) / CELL); i <= (x + r) / CELL; i++) {
        for (let j = Math.floor((z - r) / CELL); j <= (z + r) / CELL; j++) {
          const k = key(i, j)
          if (!this.grid.has(k)) this.grid.set(k, [])
          this.grid.get(k)!.push(b)
        }
      }
    }

    if (!cold) {
      road(4.5, true, [-10, -161], [0, -109], [-3, -73], [0, -35], [0, 33], [4, 69], [0, 103], [12, 165])
      road(4.1, true, [-160, 5], [-93, -11], [-59, -11], [-30, 0], [30, 0], [59, 11], [93, 11], [160, -5])
      add('church', -17.8, -16.5, 11, 19, -4)
      add('house', 16, 14.5, 10, 13, 4)
      add('ruin', 32.5, 15, 11, 11, -3)
      add('house', 17, -18, 10, 14, -6)
      add('barn', -19, 18, 15, 11, 6)
      add('wall', -24, 8, 15, 1.1)
      add('wall', 27, -7, 11, 1.2, 8)
      add('wall', -9.3, -21, 1, 14, -3)
      add('mill', 95.5, 18.5, 7)
      add('barn', -97, -24, 16, 10, -16)
      for (const k of [-1, 1]) {
        const obj = (kind: Kind, x: number, z: number, w: number, d: number, deg = 0) =>
          add(kind, k * x, k * z, w, d, deg + (k < 0 ? 180 : 0))
        road(
          3.7,
          false,
          [k * 7, k * 119],
          [k * 20, k * 92],
          [k * 53, k * 67],
          [k * 75, k * 28],
          [k * 79, k * 11],
          [k * 69, k * -24],
          [k * 34, k * -68],
          [0, k * -86]
        )
        road(2.9, false, [0, k * 54], [k * 18, k * 46], [k * 47, k * 43], [k * 70, k * 33])
        obj('house', 13.5, 35, 10, 11, 6)
        obj('ruin', -16, 35, 13, 11, -11)
        obj('house', -35, 21, 9, 15, -9)
        obj('house', -34, 37, 11, 9, -9)
        obj('ruin', -43, 5, 8, 9, -20)
        obj('wall', 32, 30, 20, 1, 3)
        obj('rock', 49, 21, 6, 6)
        obj('wall', -60, 4, 10, 1, -6)
        obj('wall', 57, 27, 1, 12, 13)
        obj('house', 40, 54, 13, 9, -6)
        obj('wall', -11, 64, 1.1, 19, -8)
        obj('barn', -43, 71, 14, 11, 14)
        obj('wall', 14, 73, 13, 1.2, -8)
        obj('rock', -29, 54, 7, 7)
        obj('rock', 27, 84, 5, 5)
        obj('ruin', -83, 47, 15, 9, 30)
        obj('rock', 89, 62, 9, 9)
        obj('house', 107, -14, 10, 14, 8)
        obj('wall', 91, -8, 14, 1, -6)
        obj('barn', 74, 77, 14, 10, -16)
        obj('wall', 65, 65, 13, 1, -27)
        obj('rock', 105, 39, 8, 8)
        obj('ruin', -52, 108, 10, 16, -20)
        obj('house', 47, 116, 12, 12, 7)
      }
    } else {
      road(4, false, [11, -170], [0, -104], [12, -65], [0, -27], [0, 21], [-11, 64], [0, 105], [-19, 174])
      road(4, false, [-164, 0], [-85, 24], [-49, 10], [0, 0], [43, -8], [76, -21], [161, -11])
      for (const k of [-1, 1]) {
        road(
          3.4,
          false,
          [0, 107 * k],
          [-44 * k, 70 * k],
          [-76 * k, 21 * k],
          [-70 * k, -25 * k],
          [-40 * k, -74 * k],
          [0, -89 * k]
        )
        add('barn', -16 * k, 17 * k, 14, 10, -20)
        add('house', 22 * k, 14 * k, 11, 14, 15)
        add('wall', 10 * k, 23 * k, 15, 1, -5)
        add('ruin', 54 * k, 26 * k, 10, 16, 20)
        add('house', -93 * k, 35 * k, 12, 12, -8)
        add('barn', -60 * k, 32 * k, 9, 15, 15)
        add('wall', -82 * k, 2 * k, 16, 1, -3)
        add('barn', 29 * k, 78 * k, 15, 10, 8)
        add('house', -25 * k, 60 * k, 11, 10, 34)
        for (const [x, z, r] of [
          [-33, -5, 8],
          [41, 2, 10],
          [9, 48, 12],
          [-20, 83, 7],
          [62, 68, 11],
          [29, 46, 8],
          [-38, 32, 7],
          [80, 17, 12],
          [102, -5, 9],
          [-64, 58, 10],
          [50, 98, 8],
          [-88, 87, 10],
          [109, 46, 11],
          [92, 78, 6],
        ]) {
          add('rock', x * k, z * k, r, r, 0, r * 0.5)
        }
      }
    }
    for (let i = 0; i < 710; i++) {
      const x = (rnd() - 0.5) * 365,
        z = (rnd() - 0.5) * 365
      const edge = Math.max(Math.abs(x), Math.abs(z))
      if (edge > 151 && rnd() > 0.4) continue
      if (edge < 46 || (Math.abs(x) < 51 && Math.abs(z) > 87 && edge < 131)) continue
      if (this.centers.some((p) => dist2({ x, z }, p) < 17 ** 2)) continue
      if (this.roadDistance(x, z) < 3 || this.blocked(x, z, cold ? 2.9 : 3.6)) continue
      if (edge < 122 && rnd() < (cold ? 0.39 : 0.67)) continue
      const tree: Kind = rnd() < (cold ? 0.21 : 0.23) ? 'dead' : cold || rnd() > 0.78 ? 'pine' : 'oak'
      const scale = 0.6 + rnd() * 0.78
      add(tree, x, z, 0.73 * scale, 0.73 * scale, 360 * rnd(), blockHeights[tree] * scale)
    }
    this.blocks.forEach((b) => {
      if (b.kind === 'house' || b.kind === 'ruin' || b.kind === 'church' || b.kind === 'barn') {
        b.y = Math.max(b.y, this.y(b.x + b.w * 0.4, b.z + b.d * 0.4), this.y(b.x - b.w * 0.4, b.z - b.d * 0.4))
      }
    })
  }

  y(x: number, z: number) {
    return height(this.id, x, z)
  }
  near(x: number, z: number) {
    return this.grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []
  }
  roadDistance(x: number, z: number, paving = false) {
    let min = 100
    for (const r of this.roads) {
      if (paving && !r.stone) continue
      for (let i = 1; i < r.pts.length; i++) {
        const a = r.pts[i - 1],
          b = r.pts[i]
        const pad = Math.min(21, min + r.width)
        if (
          x < Math.min(a.x, b.x) - pad ||
          x > Math.max(a.x, b.x) + pad ||
          z < Math.min(a.z, b.z) - pad ||
          z > Math.max(a.z, b.z) + pad
        )
          continue
        min = Math.min(min, segmentDist(x, z, a, b) - r.width)
      }
    }
    return min
  }
  blocked(x: number, z: number, margin: number) {
    for (const b of this.near(x, z)) {
      if (clearance(x, z, b) < margin) return true
    }
    return false
  }

  resolve(p: Point, radius = RADIUS) {
    p.x = clamp(p.x, -LIMIT, LIMIT)
    p.z = clamp(p.z, -LIMIT, LIMIT)
    let touched = false
    for (const b of this.near(p.x, p.z)) {
      const x = p.x - b.x,
        z = p.z - b.z
      if (Math.abs(x) > b.radius + radius || Math.abs(z) > b.radius + radius) continue
      if (b.round) {
        const d = Math.hypot(x, z)
        if (d < radius + b.radius) {
          touched = true
          p.x = b.x + (d ? x / d : 1) * (radius + b.radius)
          p.z = b.z + (d ? z / d : 0) * (radius + b.radius)
        }
      } else {
        const u = x * b.c + z * b.s,
          v = -x * b.s + z * b.c
        const dx = u - clamp(u, -b.w / 2, b.w / 2),
          dz = v - clamp(v, -b.d / 2, b.d / 2)
        const d = Math.hypot(dx, dz)
        if (d >= radius) continue
        touched = true
        let sx = 0,
          sz = 0
        if (d) {
          sx = dx * (radius / d - 1)
          sz = dz * (radius / d - 1)
        } else if (b.w / 2 - Math.abs(u) < b.d / 2 - Math.abs(v)) sx = (Math.sign(u) || 1) * (b.w / 2 + radius) - u
        else sz = (Math.sign(v) || 1) * (b.d / 2 + radius) - v
        p.x += sx * b.c - sz * b.s
        p.z += sz * b.c + sx * b.s
      }
    }
    p.x = clamp(p.x, -LIMIT, LIMIT)
    p.z = clamp(p.z, -LIMIT, LIMIT)
    // A second obstacle can push the hull back into the first. Look for a
    // free position only if the ordinary minimum translation failed.
    if (touched && this.blocked(p.x, p.z, radius - 0.04)) {
      for (let r = 0.12; r < 9; r *= 1.6)
        for (let i = 0; i < 16; i++) {
          const x = clamp(p.x + Math.cos((i * Math.PI) / 8) * r, -LIMIT, LIMIT)
          const z = clamp(p.z + Math.sin((i * Math.PI) / 8) * r, -LIMIT, LIMIT)
          if (!this.blocked(x, z, radius)) {
            p.x = x
            p.z = z
            return
          }
        }
    }
  }

  // Returns the fraction of the segment clear of scenery. Used for line of sight,
  // moving projectiles and the spring arm of the chase camera.
  trace(a: Vec3, b: Vec3, pad = 0): number {
    const dx = b.x - a.x,
      dz = b.z - a.z,
      dy = b.y - a.y
    const len2 = dx * dx + dz * dz
    const count = Math.max(1, Math.ceil(Math.sqrt(len2) / 2))
    let first = 1
    let last: Block[] | undefined
    for (let i = 0; i <= count; i++) {
      const t = i / count
      if (t > first) break
      const x = a.x + dx * t,
        z = a.z + dz * t
      if (a.y + dy * t <= this.y(x, z) + pad) return Math.max(0, t - 0.3 / count)
      const list = this.near(x, z)
      if (last === list) continue
      last = list
      for (const o of list) {
        const top = o.y + o.h + pad
        if (top < Math.min(a.y, b.y)) continue
        const rx = a.x - o.x,
          rz = a.z - o.z
        let enter = 0,
          exit = 1
        if (o.round) {
          const r = o.radius + pad
          const dot = rx * dx + rz * dz
          const det = dot * dot - len2 * (rx * rx + rz * rz - r * r)
          if (det < 0 || (len2 === 0 && rx * rx + rz * rz > r * r)) continue
          const disc = Math.sqrt(det)
          if (len2) {
            enter = Math.max(0, (-dot - disc) / len2)
            exit = Math.min(1, (-dot + disc) / len2)
          }
        } else {
          const ox = rx * o.c + rz * o.s,
            oz = -rx * o.s + rz * o.c
          const vx = dx * o.c + dz * o.s || 1e-10,
            vz = -dx * o.s + dz * o.c || 1e-10
          const p = (-o.w * 0.5 - pad - ox) / vx,
            q = (o.w * 0.5 + pad - ox) / vx
          const u = (-o.d * 0.5 - pad - oz) / vz,
            v = (o.d * 0.5 + pad - oz) / vz
          enter = Math.max(0, Math.min(p, q), Math.min(u, v))
          exit = Math.min(1, Math.max(p, q), Math.max(u, v))
        }
        if (dy < 0) enter = Math.max(enter, (top - a.y) / dy)
        else if (dy > 0) exit = Math.min(exit, (top - a.y) / dy)
        if (enter <= exit) first = Math.min(first, enter)
      }
    }
    return first
  }
}

export function clearance(x: number, z: number, b: Block) {
  const a = x - b.x,
    d = z - b.z
  if (b.round) return Math.sqrt(a * a + d * d) - b.radius
  const u = Math.abs(a * b.c + d * b.s) - b.w * 0.5
  const v = Math.abs(-a * b.s + d * b.c) - b.d * 0.5
  return Math.hypot(Math.max(0, u), Math.max(0, v)) + Math.min(0, Math.max(u, v))
}

const fields = new Map<MapId, Field>()
export function getField(id: MapId) {
  if (!fields.has(id)) fields.set(id, new Field(id))
  return fields.get(id)!
}
