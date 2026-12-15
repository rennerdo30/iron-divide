import { dist, random, type Vec3 } from './math.js'
import type { Field } from './maps.js'
import { VEHICLES, type GameEvent, type Player } from './rules.js'

export type Post = Vec3 & {
  index: number
  pole: boolean
  acrossX: number
  acrossZ: number
  prev?: Post
}
const cell = (x: number, z: number) => Math.floor(x / 10) * 64 + Math.floor(z / 10)
const all = new WeakMap<Field, Roadside>()

/** The server transmits only two bits per post. Geometry is generated in the
 * same order on every client, including when joining partway through a round. */
export function fallSide(words: number[], i: number) {
  return (words[Math.floor(i / 15)] >> ((i % 15) * 2)) & 3
}
export function getRoadside(field: Field) {
  let entry = all.get(field)
  if (!entry) {
    entry = new Roadside(field)
    all.set(field, entry)
  }
  return entry
}

class Roadside {
  readonly posts: Post[] = []
  private readonly cells = new Map<number, Post[]>()
  constructor(field: Field) {
    const rnd = random(field.seed + 716)
    const register = (post: Post) => {
      this.posts.push(post)
      for (const x of [post.x - 4, post.x + 4]) {
        for (const z of [post.z - 4, post.z + 4]) {
          const id = cell(x, z)
          if (!this.cells.has(id)) this.cells.set(id, [])
          const list = this.cells.get(id)!
          if (list.at(-1) !== post) list.push(post)
        }
      }
    }
    field.roads.forEach((road, i) => {
      let pole: Post | undefined
      for (let j = 1; j < road.pts.length; j++) {
        const a = road.pts[j - 1],
          b = road.pts[j]
        const dx = b.x - a.x,
          dz = b.z - a.z,
          len = dist(a, b)
        const acrossX = dz / len,
          acrossZ = -dx / len
        const n = Math.ceil(len / 2.91)
        for (const sign of [-1, 1]) {
          const pad = (road.width + 2.3) * sign
          let last: Post | undefined
          for (let k = 0; k < n; k++) {
            const x = a.x + (dx * k) / n + acrossX * pad,
              z = a.z + (dz * k) / n + acrossZ * pad
            if (
              field.blocked(x, z, 1.6) ||
              Math.max(Math.abs(x), Math.abs(z)) < 41 ||
              field.roadDistance(x, z) < 0.59
            ) {
              last = undefined
              continue
            }
            const point = { index: this.posts.length, x, z, y: field.y(x, z), acrossX, acrossZ }
            if (i <= 1 && sign === 1 && k % 8 === 0) {
              pole = { ...point, pole: true, prev: pole && dist(pole, point) < 37 ? pole : undefined }
              register(pole)
              last = undefined
            } else if (rnd() > 0.14) {
              last = { ...point, pole: false, prev: last }
              register(last)
            } else last = undefined
          }
        }
      }
    })
  }

  empty() {
    return Array<number>(Math.ceil(this.posts.length / 15)).fill(0)
  }

  cross(p: Player, words: number[], events: GameEvent[]) {
    const near = this.cells.get(cell(p.x, p.z))
    if (!near) return
    const size = VEHICLES[p.vehicle].scale,
      si = Math.sin(p.yaw),
      co = Math.cos(p.yaw)
    for (const post of near) {
      const i = post.index
      if (fallSide(words, i)) continue
      const dx = post.x - p.x,
        dz = post.z - p.z
      if (Math.abs(dx * co + dz * si) > 2.02 * size || Math.abs(dx * si - dz * co) > 3.07 * size) continue
      const side = (si * post.acrossX - co * post.acrossZ) * Math.sign(p.speed) >= 0 ? 1 : 2
      words[Math.floor(i / 15)] |= side << ((i % 15) * 2)
      events.push({ k: 'crush', id: p.id, p: { x: post.x, y: post.y + 0.6, z: post.z }, large: post.pole })
    }
  }
}
