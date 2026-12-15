import { Field, LIMIT, RADIUS } from './maps.js'
import { dist, type Point } from './math.js'

const SPACING = 3.2
const HALF = 40
const N = HALF * 2 + 1
const nodes = Array.from({ length: N * N }, (_, i) => ({
  x: ((i % N) - HALF) * SPACING,
  z: (Math.floor(i / N) - HALF) * SPACING,
}))

// Walkable cells and their connections are built once per map. The navigator
// checks the width of the whole vehicle when removing redundant waypoints.
export class Navigator {
  private edges: number[][] = []
  private costs = new Float32Array(N * N)
  private previous = new Int32Array(N * N)
  private estimate = new Float32Array(N * N)
  constructor(private field: Field) {
    const free = nodes.map((p) => !field.blocked(p.x, p.z, RADIUS + 0.38))
    for (let i = 0; i < nodes.length; i++) {
      const links = (this.edges[i] = [] as number[])
      if (!free[i]) continue
      for (const offset of [1, -1, N, -N, N - 1, N + 1, 1 - N, -1 - N]) {
        const j = i + offset
        if (free[j] && Math.abs((i % N) - (j % N)) <= 1 && this.clear(nodes[i], nodes[j])) links.push(j)
      }
    }
  }
  clear(a: Point, b: Point) {
    const steps = Math.ceil(dist(a, b) / 1.3)
    for (let i = 1; i <= steps; i++) {
      const x = a.x + (b.x - a.x) * (i / steps),
        z = a.z + (b.z - a.z) * (i / steps)
      if (Math.abs(x) >= LIMIT || Math.abs(z) >= LIMIT || this.field.blocked(x, z, RADIUS + 0.16)) return false
    }
    return true
  }
  private nearest(p: Point) {
    const k = (Math.round(p.z / SPACING) + HALF) * N + Math.round(p.x / SPACING) + HALF
    if (this.edges[k]?.length) return k
    let best = -1,
      d = Infinity
    for (let z = -4; z <= 4; z++) {
      for (let x = -4; x <= 4; x++) {
        const i = k + N * z + x
        if (!this.edges[i]?.length) continue
        const distance = dist(nodes[i], p)
        if (distance < d) {
          d = distance
          best = i
        }
      }
    }
    return best
  }
  path(a: Point, b: Point): Point[] {
    if (this.clear(a, b)) return [b]
    const start = this.nearest(a),
      goal = this.nearest(b)
    if (start < 0 || goal < 0) return []
    const open = [start]
    const { previous, costs, estimate } = this
    costs.fill(Infinity)
    previous.fill(-1)
    costs[start] = 0
    estimate[start] = 0
    while (open.length) {
      let low = 0
      for (let i = 1; i < open.length; i++) if (estimate[open[i]] < estimate[open[low]]) low = i
      const cur = open[low]
      if (cur === goal) break
      open[low] = open[open.length - 1]
      open.pop()
      for (const n of this.edges[cur]) {
        const cost = costs[cur] + (Math.abs(cur - n) === N || Math.abs(cur - n) === 1 ? 1 : Math.SQRT2)
        if (cost >= costs[n] - 1e-4) continue
        if (costs[n] === Infinity) open.push(n)
        previous[n] = cur
        costs[n] = cost
        estimate[n] = cost + dist(nodes[n], nodes[goal]) / SPACING
      }
    }
    if (costs[goal] === Infinity) return []
    const path: Point[] = []
    for (let v = goal; v !== -1; v = previous[v]) path.push(nodes[v])
    path.reverse()
    if (this.clear(nodes[goal], b)) path.push(b)
    const result: Point[] = []
    let from = a
    for (let i = 0; i < path.length; i++) {
      let j = path.length - 1
      while (j > i && !this.clear(from, path[j])) j--
      from = path[j]
      result.push(from)
      i = j
    }
    return result
  }
}
const navigators = new WeakMap<Field, Navigator>()
export function getNavigator(field: Field) {
  if (!navigators.has(field)) navigators.set(field, new Navigator(field))
  return navigators.get(field)!
}
