import * as T from 'three'
import type { Field } from '../../shared/maps.js'
import { clamp, random } from '../../shared/math.js'
import { fallSide, getRoadside, type Post } from '../../shared/roadside.js'

const up = new T.Vector3(0, 1, 0)
const unit = new T.Vector3(1, 1, 1)
const v = (p: Post, height: number, span = 0) =>
  new T.Vector3(p.x + p.acrossX * span, p.y + height, p.z + p.acrossZ * span)
const from = new T.Matrix4(),
  hinge = new T.Matrix4(),
  temp = new T.Matrix4()
const q = new T.Quaternion(),
  axis = new T.Vector3(),
  origin = new T.Vector3()
type Group = {
  post: Post
  peer?: Post
  wire: boolean
  pieces: { id: number; pose: T.Matrix4 }[]
  side: number
  age: number
}

/** All of the fence boards share a single draw call. The server remembers which
 * way each post fell. Only boards that are moving need new transforms. */
export function timber(root: T.Group, field: Field, wood: T.Material) {
  const rnd = random(field.seed + 224)
  const posts = getRoadside(field).posts
  const groups: Group[] = []
  const colors: T.Color[] = []
  function group(post: Post, peer?: Post, wire = false) {
    const g: Group = { post, peer, wire, pieces: [], age: 0, side: 0 }
    groups.push(g)
    return (a: T.Vector3, b: T.Vector3, w: number, d: number, color: number) => {
      const dir = b.clone().sub(a),
        len = dir.length()
      const pose = new T.Matrix4().compose(
        a.clone().lerp(b, 0.5),
        q.setFromUnitVectors(up, dir.normalize()),
        new T.Vector3(w, len, d)
      )
      g.pieces.push({ id: colors.length, pose })
      colors.push(new T.Color(color).multiplyScalar(0.85 + rnd() * 0.28))
    }
  }
  for (const p of posts) {
    const beam = group(p)
    if (p.pole) {
      beam(v(p, -0.2), v(p, 8.18), 0.226, 0.245, 0xb39172)
      for (const k of [7.09, 7.81]) {
        beam(v(p, k, -1.56), v(p, k, 1.56), 0.138, 0.127, 0x956c51)
        for (const side of [-1, 1]) beam(v(p, k, side * 1.26), v(p, k + 0.235, side * 1.26), 0.117, 0.114, 0xf4ecd9)
      }
      const prev = p.prev
      if (prev) {
        const wire = group(p, prev, true)
        for (const side of [-1, 1]) {
          const point = (u: number) =>
            v(p, 8, side * 1.26)
              .lerp(v(prev, 8, side * 1.26), u)
              .sub(new T.Vector3(0, 4.24 * u * (1 - u), 0))
          for (let i = 0; i < 10; i++) wire(point(i / 10), point((i + 1) / 10), 0.033, 0.032, 0x322c28)
        }
      }
    } else {
      beam(v(p, -0.14), v(p, 1.18 + rnd() * 0.164, rnd() * 0.27 - 0.135), 0.161, 0.164, 0x8c725c)
      if (p.prev) {
        const rail = group(p, p.prev)
        for (const h of [0.49, 1.02]) {
          if (rnd() < 0.08) continue
          rail(v(p.prev, h, 0.097), v(p, h * (rnd() < 0.084 ? 0.16 : 1), 0.097), 0.087, 0.144, 0xb99b7c)
        }
      }
    }
  }
  const mesh = new T.InstancedMesh(new T.BoxGeometry(), wood, colors.length)
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.receiveShadow = mesh.castShadow = true
  for (const g of groups)
    for (const part of g.pieces) {
      mesh.setMatrixAt(part.id, part.pose)
      mesh.setColorAt(part.id, colors[part.id])
    }
  mesh.computeBoundingSphere()
  root.add(mesh)
  const moving: Group[] = []
  let remaining = groups,
    first = true
  const previous: number[] = []
  return (words: number[], dt: number) => {
    if (words.some((word, i) => previous[i] !== word)) {
      remaining = remaining.filter((g) => {
        const side = fallSide(words, g.post.index) || (g.peer && fallSide(words, g.peer.index))
        if (!side) return true
        g.side = side === 1 ? 1 : -1
        if (first) g.age = 2
        moving.push(g)
        return false
      })
      words.forEach((word, i) => (previous[i] = word))
    }
    first = false
    if (!moving.length) return
    for (let i = moving.length - 1; i >= 0; i--) {
      const g = moving[i],
        p = g.post
      g.age += dt
      const u = clamp(g.age / (p.pole ? 1.12 : 0.676))
      const bounce = Math.sin(Math.PI * clamp((u - 0.74) / 0.26)) * 0.112
      const fall = Math.min(1, (u / 0.74) ** (p.pole ? 1.67 : 1.12)) - bounce
      if (g.wire) {
        hinge.makeTranslation(0, -14 * fall, 0)
      } else {
        // Poles tip along the road so the crossarms land flat. Fence boards
        // hinge across the road, then settle against the local ground slope.
        const dx = (p.pole ? -p.acrossZ : p.acrossX) * g.side
        const dz = (p.pole ? p.acrossX : p.acrossZ) * g.side
        const h = p.pole ? 8 : 1.27
        const change = field.y(p.x + dx * h, p.z + dz * h) - p.y
        const angle = Math.atan2(h, change) * fall
        axis.set(dz, 0, -dx)
        origin.set(p.x + dx * 0.13 * fall, p.y + 0.134 * fall, p.z + dz * 0.13 * fall)
        hinge.compose(origin, q.setFromAxisAngle(axis, angle), unit)
        hinge.multiply(from.makeTranslation(-p.x, -p.y, -p.z))
      }
      for (const piece of g.pieces) {
        mesh.setMatrixAt(piece.id, temp.multiplyMatrices(hinge, piece.pose))
      }
      if (u >= 1) moving.splice(i, 1)
    }
    mesh.instanceMatrix.needsUpdate = true
  }
}
