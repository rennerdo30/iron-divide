// Generate all three fictional vehicles, including simplified distance meshes.
// Run "npm ci --prefix tools && npm run armor --prefix tools" to regenerate.
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { MeshBVH } from 'three-mesh-bvh'
import { Document, NodeIO } from '@gltf-transform/core'
import { EXTMeshoptCompression } from '@gltf-transform/extensions'
import { MeshoptEncoder } from 'meshoptimizer'
import { fileURLToPath } from 'node:url'

const V = T.Vector3,
  pi = Math.PI,
  tau = 2 * pi
const tilt = [pi / 2, 0, 0],
  side = [0, 0, pi / 2]
// Palette keys are decoded in vehicle.ts. Vertex channels store a palette
// index, ambient occlusion and wear. All dimensions are game-space units.
const paint = 1,
  edge = 2,
  black = 3,
  rubber = 4,
  iron = 5,
  chrome = 6,
  glass = 7,
  lamp = 8,
  star = 9,
  canvas = 10,
  strap = 11,
  wood = 12,
  red = 13,
  sand = 14,
  grille = 15,
  brass = 16
let lod, parts, part, articulation, rng
function add(g, at, color, rotation = [], wear = 0.02, useBevel = false) {
  if (g.index) g = g.toNonIndexed()
  g.deleteAttribute('uv')
  const n = g.attributes.normal,
    count = n.count
  const colors = new Float32Array(3 * count)
  const pivot = new Float32Array(2 * count)
  const variation = 0.94 + rng() * 0.06
  for (let i = 0; i < count; i++) {
    colors[i * 3] = color / 255
    colors[i * 3 + 1] = variation
    colors[i * 3 + 2] =
      useBevel && Math.max(Math.abs(n.getX(i)), Math.abs(n.getY(i)), Math.abs(n.getZ(i))) < 0.98 ? 0.86 : wear
    if (articulation) {
      pivot[i * 2] = articulation[0]
      pivot[i * 2 + 1] = articulation[1]
    }
  }
  g.setAttribute('color', new T.BufferAttribute(colors, 3))
  g.setAttribute('uv', new T.BufferAttribute(pivot, 2))
  if (rotation.isQuaternion) g.applyQuaternion(rotation)
  else if (rotation.length) g.applyQuaternion(new T.Quaternion().setFromEuler(new T.Euler(...rotation)))
  g.translate(...at)
  ;(parts[part] ??= []).push(g)
}
function box(at, dim, color = paint, radius = 0, rot = [], wear = 0.02) {
  const rounded = !lod && radius > 0
  const g = rounded ? new RoundedBoxGeometry(...dim, radius > 0.075 ? 2 : 1, radius) : new T.BoxGeometry(...dim)
  add(g, at, color, rot, wear, rounded)
}
function cyl(at, r, h, color, rot = [], seg = 16, top = r, wear = 0.08) {
  const count = lod ? Math.max(5, seg >> 1) : seg
  const rings = h > 0.6 ? Math.ceil(h / (lod ? 0.48 : 0.116)) : 1
  add(new T.CylinderGeometry(top, r, h, count, rings), at, color, rot, wear)
}
function ring(at, radius, width, color, rot = tilt, seg = 24) {
  add(new T.TorusGeometry(radius, width, lod ? 4 : 7, lod ? seg >> 1 : seg), at, color, rot, 0.27)
}
function line(a, b, r, color, n = 8, top = r) {
  const d = new V(...b).sub(new V(...a)),
    h = d.length()
  const q = new T.Quaternion().setFromUnitVectors(new V(0, 1, 0), d.normalize())
  cyl(
    a.map((v, i) => (v + b[i]) * 0.5),
    r,
    h,
    color,
    q,
    n,
    top
  )
}
function hose(pts, r, color, divisions = 20) {
  const path = new T.CatmullRomCurve3(pts.map((v) => new V(...v)))
  add(new T.TubeGeometry(path, divisions, r, 7), [0, 0, 0], color, [], 0.3)
}
function ball(at, xyz, color, n = 16) {
  add(new T.SphereGeometry(1, n, Math.ceil(n * 0.68)).scale(...xyz), at, color)
}
function pin(at, r = 0.035, rot = [], color = edge) {
  cyl(at, r, 0.032, color, rot, 6, r * 0.92, 0.46)
}
// Loft a set of chamfered rectangular or elliptical sections. The bands of
// matching bevels catch the light even when the main plates are broad and flat.
function shell(rows, color, circular = false) {
  const rings = rows.map(([y, w, front, rear, cut, shift = 0]) => {
    if (circular)
      return Array.from({ length: lod ? 14 : 36 }, (_, i) => {
        const t = (tau * i) / (lod ? 14 : 36)
        const power = (v) => Math.sign(v) * Math.abs(v) ** cut
        return [shift + w * power(Math.cos(t)), y, (front + rear) * 0.5 + (rear - front) * 0.5 * power(Math.sin(t))]
      })
    return [
      [-w + cut, front],
      [w - cut, front],
      [w, front + cut],
      [w, rear - cut],
      [w - cut, rear],
      [-w + cut, rear],
      [-w, rear - cut],
      [-w, front + cut],
    ].map(([x, z]) => [x + shift, y, z])
  })
  const n = rings[0].length
  const positions = rings.flat(2),
    faces = []
  for (let j = 1; j < rows.length; j++) {
    for (let i = 0; i < n; i++) {
      const cur = (j - 1) * n + i,
        next = (j - 1) * n + ((i + 1) % n)
      faces.push(cur, cur + n, next, next, cur + n, next + n)
    }
  }
  const last = (rows.length - 1) * n
  for (let i = 1; i < n - 1; i++) faces.push(0, i, i + 1, last, last + i + 1, last + i)
  let g = new T.BufferGeometry()
  g.setIndex(faces)
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  if (!circular) g = g.toNonIndexed()
  g.computeVertexNormals()
  add(g, [0, 0, 0], color, [], 0.035)
}
function handle(x, y, z, w, h, angle = 0) {
  const a = (Math.cos(angle) * w) / 2,
    b = (Math.sin(angle) * w) / 2
  hose(
    [
      [x - a, y, z - b],
      [x - a, y + h, z - b],
      [x, y + h * 1.05, z],
      [x + a, y + h, z + b],
      [x + a, y, z + b],
    ],
    0.016,
    iron,
    10
  )
}
function duffel(x, y, z, w, h, d, c = canvas) {
  box([x, y, z], [w, h, d], c, Math.min(0.13, h * 0.38, d * 0.3))
  if (lod) return
  for (const sign of [-1, 1]) {
    box([x + sign * w * 0.295, y, z], [0.051, h + 0.011, d + 0.01], strap, 0.016)
    box([x + sign * w * 0.295, y + h / 2 + 0.01, z + 0.08], [0.061, 0.027, 0.057], iron)
  }
}
function starDecal(at, r, rot) {
  const s = new T.Shape()
  for (let i = 0; i < 10; i++) {
    const angle = pi * 0.5 + (i / 10) * tau,
      l = r * (i % 2 ? 0.41 : 1)
    if (!i) s.moveTo(0, r)
    else s.lineTo(Math.cos(angle) * l, Math.sin(angle) * l)
  }
  s.closePath()
  add(new T.ShapeGeometry(s), at, star, rot)
}

function undercarriage(heavy, light) {
  const a = 2.28,
    cy = 0.672,
    r = 0.568,
    total = 4 * a + tau * r
  const count = lod ? 41 : 66
  for (const s of [-1, 1]) {
    const x = s * 1.395
    part = 'tracks'
    for (let i = 0; i < count; i++) {
      const u = (i * total) / count
      let y = cy - r,
        z = u - a,
        t = 0
      if (u > 4 * a + pi * r) {
        t = pi + (u - 4 * a - pi * r) / r
        y = cy - r * Math.cos(t)
        z = -a + r * Math.sin(t)
      } else if (u > 2 * a + pi * r) {
        t = pi
        z = a - (u - 2 * a - pi * r)
        y = cy + r
      } else if (u > 2 * a) {
        t = (u - 2 * a) / r
        y = cy - r * Math.cos(t)
        z = a + r * Math.sin(t)
      }
      articulation = [u, 0]
      const rot = [-t, 0, 0]
      box([x, y, z], [0.71, 0.122, (total / count) * 1.018], iron, 0, rot)
      if (lod) continue
      const c = Math.cos(t),
        sn = Math.sin(t)
      box([x, y - c * 0.079, z + sn * 0.079], [0.61, 0.04, 0.08], iron, 0, rot, 0.4)
      for (const f of [-1, 1]) {
        box([x + f * 0.322, y - sn * 0.094, z - c * 0.094], [0.073, 0.141, 0.092], iron, 0, rot)
      }
      cyl([s * 1.76, y, z], 0.041, 0.048, edge, side, 6)
      box([x, y + 0.105 * c, z - 0.105 * sn], [0.084, 0.132, 0.068], black, 0, rot)
    }
    articulation = null
    part = 'hull'
    box([s * 1.06, 0.815, 0], [0.44, 0.67, 4.89], black)
    const groups = heavy ? 5 : light ? 3 : 4
    for (let i = 0; i < groups; i++) {
      const z = (i - (groups - 1) * 0.5) * (3.56 / groups)
      box([x, 0.68, z], [0.37, 0.56, 0.49], paint, 0.046)
      if (!lod) {
        line([x + s * 0.2, 0.98, z], [x + s * 0.2, 0.52, z - 0.22], 0.073, paint)
        line([x + s * 0.2, 0.98, z], [x + s * 0.2, 0.52, z + 0.22], 0.073, paint)
        cyl([s * 1.64, 0.93, z], 0.101, 0.065, iron, side, 12)
      }
    }
    const wheels = heavy ? 7 : light ? 4 : 5
    for (let j = -1; j <= wheels; j++) {
      const end = j < 0 || j === wheels
      const z = end ? (j < 0 ? -a : a) : (j / (wheels - 1) - 0.5) * 3.08
      const rad = end ? 0.506 : heavy ? 0.278 : light ? 0.47 : 0.38,
        y = end ? cy : 0.168 + rad
      part = 'wheels'
      articulation = [y, z]
      cyl([x, y, z], rad, 0.515, end ? iron : rubber, side, 30)
      cyl([s * 1.65, y, z], rad * 0.81, 0.047, paint, side, 28)
      cyl([s * 1.684, y, z], rad * 0.34, 0.11, edge, side, 18)
      if (!lod) {
        ring([s * 1.685, y, z], rad * 0.72, 0.024, paint, [0, pi / 2, 0], 24)
        cyl([s * 1.745, y, z], rad * 0.245, 0.034, paint, side, 10)
        for (let k = 0; k < (end ? 12 : 6); k++) {
          const theta = (tau * k) / (end ? 12 : 6),
            c = Math.cos(theta),
            sn = Math.sin(theta)
          cyl([s * 1.675, y + c * rad * 0.546, z + sn * rad * 0.546], rad * 0.102, 0.025, black, side, 8)
          pin([s * 1.747, y + c * rad * 0.27, z + sn * rad * 0.27], 0.019, side, chrome)
          if (end) box([s * 1.632, y + rad * c, z + rad * sn], [0.156, 0.1, 0.08], iron, 0, [theta, 0, 0])
        }
      }
    }
    articulation = null
    part = 'hull'
    box([s * 1.405, 1.397, 0], [0.842, 0.088, 5.68], paint, 0.026)
    box([s * 1.806, 1.38, 0], [0.056, 0.128, 5.67], edge, 0.014)
    for (const q of [-1, 1])
      box([s * 1.405, 1.252, q * 2.934], [0.832, 0.086, 0.41], paint, 0.016, [q * 0.835, 0, 0])
    if (heavy)
      for (let i = 0; i < 6; i++) {
        const z = (i - 2.5) * 0.92
        box([s * 1.878, 1.098, z], [0.09, 0.703, 0.884], paint, 0.035, [0, 0, s * 0.094])
        if (!lod) for (const k of [-1, 1]) pin([s * 1.916, 1.28, z + k * 0.31], 0.035, side)
      }
    if (lod) continue
    for (let i = -4; i <= 4; i++) {
      pin([s * 1.818, 1.4, i * 0.647], 0.029, side)
      box([s * 1.56, 1.442, i * 0.647], [0.459, 0.024, 0.044], edge)
    }
    line([s * 1.75, 1.43, 2.75], [s * 1.26, 1.79, 2.66], 0.022, iron)
    line([s * 1.75, 1.43, -2.75], [s * 1.26, 1.72, -1.94], 0.022, iron)
  }
}
function body(heavy, light) {
  part = 'hull'
  shell(
    [
      [0.4, 0.98, -2.3, 2.3, 0.14],
      [0.53, 1.08, -2.61, 2.58, 0.11],
      [1.13, 1.15, -2.91, 2.75, 0.18],
      [1.19, 1.16, -2.91, 2.75, 0.19],
      [1.7, 1.26, -2.22, 2.64, 0.23],
    ],
    paint
  )
  shell(
    [
      [1.33, 1.31, -2.724, 2.68, 0.18],
      [1.41, 1.37, -2.62, 2.69, 0.16],
      [1.76, 1.266, -2.156, 2.59, 0.21],
      [1.81, 1.226, -2.086, 2.548, 0.18],
    ],
    paint
  )
  box([0, 1.176, -2.909], [2.07, 0.098, 0.049], edge, 0.017)
  box([0, 1.242, 2.751], [2.19, 0.589, 0.086], paint, 0.054)
  box([0, 1.455, 2.8], [2.21, 0.128, 0.094], edge, 0.014)
  box([0, 1.445, -2.575], [1.893, 0.055, 0.746], paint, 0.018, [-0.646, 0, 0])
  starDecal([0, 1.52, -2.586], 0.316, [-2.2, 0, pi])
  for (const s of [-1, 1]) {
    box([s * 1.409, 1.674, 1.843], [0.631, 0.436, 1.34], paint, 0.047)
    box([s * 1.411, 1.893, 1.843], [0.665, 0.064, 1.372], edge, 0.019)
    box([s * 0.644, 1.849, -1.781], [0.646, 0.118, 0.477], paint, 0.057)
    box([s * 0.644, 1.942, -1.9], [0.269, 0.131, 0.148], edge, 0.021)
    box([s * 0.644, 1.952, -1.981], [0.186, 0.059, 0.02], glass)
    box([s * 0.484, 1.828, 1.852], [0.889, 0.063, 1.283], black, 0.021)
    box([s * 0.767, 0.924, 2.821], [0.368, 0.568, 0.209], iron, 0.05)
    cyl([s * 0.767, 0.826, 2.963], 0.147, 0.349, iron, tilt, 18)
    cyl([s * 0.767, 0.828, 3.142], 0.119, 0.014, black, tilt, 18)
    ring([s * 0.84, 1.034, -2.935], 0.109, 0.04, iron, [], 16)
    box([s * 0.84, 1.084, -2.807], [0.119, 0.228, 0.269], paint, 0.027)
    box([s * 1.317, 1.588, -2.108], [0.086, 0.316, 0.147], iron, 0.025)
    cyl([s * 1.317, 1.761, -2.15], 0.149, 0.223, paint, tilt, 22)
    cyl([s * 1.317, 1.761, -2.269], 0.124, 0.024, lamp, tilt, 20)
    ring([s * 1.317, 1.761, -2.278], 0.133, 0.019, iron, [], 22)
    box([s * 1.57, 1.568, 2.551], [0.14, 0.084, 0.083], red, 0.015)
    if (s > 0) {
      duffel(1.545, 1.662, 0.27, 0.481, 0.408, 1.32, canvas)
      duffel(1.541, 1.626, -0.96, 0.472, 0.384, 0.964, sand)
    } else {
      box([-1.532, 1.632, -0.6], [0.45, 0.349, 1.84], paint, 0.04)
      box([-1.539, 1.822, -0.6], [0.457, 0.068, 1.854], edge, 0.012)
      duffel(-1.552, 1.632, 0.731, 0.477, 0.415, 0.692, strap)
    }
    if (lod) continue
    for (let i = 0; i < 16; i++) {
      const z = 1.253 + 0.079 * i
      box([s * 0.483, 1.879, z], [0.817, 0.047, 0.052], edge, 0, [-0.27, 0, 0], 0.23)
    }
    for (let j = 0; j < 3; j++) {
      box([s * (0.078 + j * 0.407), 1.901, 1.853], [0.035, 0.05, 1.316], paint, 0.007)
      for (const b of [-1, 1]) pin([s * (0.078 + j * 0.407), 1.931, 1.853 + b * 0.613], 0.022)
    }
    for (const k of [-1, 1]) {
      const z = 1.851 + k * 0.412
      box([s * 1.729, 1.822, z], [0.045, 0.161, 0.088], iron, 0.01)
      box([s * 1.731, 1.799, z], [0.058, 0.037, 0.079], brass, 0.01)
      const zn = -2.261 + k * 0.118
      hose(
        [
          [s * 1.146, 1.52, zn],
          [s * 1.154, 1.91, zn],
          [s * 1.308, 1.981, zn],
          [s * 1.492, 1.942, zn],
          [s * 1.527, 1.46, zn],
        ],
        0.016,
        iron
      )
    }
    line([s * 1.506, 1.845, -2.382], [s * 1.166, 1.845, -2.382], 0.012, iron)
    line([s * 1.506, 1.696, -2.382], [s * 1.166, 1.696, -2.382], 0.012, iron)
    for (let i = 0; i < 6; i++) {
      pin([s * (0.13 + i * 0.161), 1.169, -2.938], 0.034, tilt)
      pin([s * (0.05 + i * 0.179), 1.451, 2.86], 0.03, tilt)
    }
    for (let i = 0; i < 12; i++) pin([s * 1.121, 1.809, -1.875 + i * 0.376], 0.024)
    for (let i = 0; i < 10; i++) box([s * 0.752, 1.159 + i * 0.047, 2.917], [0.418, 0.025, 0.161], iron)
    handle(s * 0.639, 1.911, -1.684, 0.23, 0.064)
    hose(
      [
        [s * 1.21, 1.847, 2.138],
        [s * 1.44, 1.996, 2.011],
        [s * 1.61, 2.006, 1.348],
        [s * 1.61, 1.986, 0.847],
        [s * 1.68, 1.907, 0.443],
      ],
      0.024,
      strap,
      20
    )
    for (let i = 0; i < 3; i++) {
      const x = s * (0.136 + i * 0.165)
      box([x, 1.082, 2.847], [0.145, 0.225, 0.039], edge, 0.01)
      pin([x, 1.158, 2.874], 0.021, tilt)
    }
  }
  box([0, 0.925, 2.869], [0.362, 0.354, 0.211], black, 0.027)
  ring([0, 0.955, 3.022], 0.114, 0.041, iron, [0, pi * 0.5, 0])
  if (lod) return
  hose(
    [
      [-0.851, 1.088, -2.987],
      [-0.321, 0.82, -2.935],
      [0.67, 0.943, -2.942],
      [0.819, 1.199, -2.969],
      [0.876, 1.637, -2.483],
      [0.977, 1.823, -2.042],
    ],
    0.036,
    strap
  )
  hose(
    [
      [-0.707, 1.086, 2.977],
      [-0.568, 0.79, 2.947],
      [-0.048, 0.783, 2.93],
      [0.442, 0.794, 2.949],
      [0.733, 1.224, 2.985],
    ],
    0.034,
    iron
  )
  for (let i = 0; i < 19; i++) {
    const x = (i - 9) * 0.071
    ring([x, 0.855 + 0.273 * x * x, 2.991], 0.047, 0.011, iron, [i % 2 ? pi / 2 : 0, 0, 0], 9)
  }
  // A roll of canvas strapped down across the rear deck.
  cyl([0, 2.103, 2.289], 0.193, 1.787, canvas, side, 18)
  for (const s of [-1, 1]) {
    cyl([s * 0.824, 2.103, 2.289], 0.2, 0.061, strap, side, 18)
    ring([s * 0.897, 2.103, 2.289], 0.094, 0.028, canvas, [0, pi / 2, 0])
  }
  cyl([0, 2.103, 2.289], 0.199, 0.057, strap, side, 18)
}

function upper(heavy, light) {
  part = 'turret'
  const width = heavy ? 1.33 : light ? 0.978 : 1.151
  const back = heavy ? 1.493 : light ? 1.012 : 1.28
  const top = heavy ? 2.965 : light ? 2.719 : 2.882
  const base = light ? 2.235 : heavy ? 2.436 : 2.32
  cyl([0, 1.88, 0], 1.118, 0.171, iron, [], 40)
  cyl([0, 1.957, 0], 1.16, 0.095, edge, [], 40)
  if (heavy) {
    shell(
      [
        [1.984, 1.18, -1.18, 1.384, 0.39],
        [2.04, width, -1.278, back, 0.31],
        [2.85, width - 0.131, -1.084, back - 0.087, 0.393],
        [top, width - 0.194, -1.03, back - 0.12, 0.38],
      ],
      paint
    )
    box([0, 2.436, back + 0.06], [1.86, 0.698, 0.378], paint, 0.051)
    box([0, 2.788, back + 0.082], [1.888, 0.068, 0.42], edge, 0.025)
  } else {
    shell(
      [
        [1.951, width * 0.94, -1.063, back - 0.04, 0.54],
        [2.027, width, -1.173, back, 0.48],
        [2.239, width + 0.016, -1.203, back + 0.043, 0.48],
        [top - 0.233, width - 0.048, -1.061, back + 0.02, 0.5],
        [top - 0.08, width - 0.105, -0.992, back - 0.026, 0.57],
        [top - 0.026, width - 0.177, -0.898, back - 0.12, 0.61],
        [top, width - 0.282, -0.837, back - 0.22, 0.63],
      ],
      paint,
      true
    )
    duffel(0, 2.351, back + 0.091, 1.454, 0.476, 0.369, light ? sand : canvas)
    if (!lod) {
      for (const b of [-1, 1]) box([b * 0.76, 2.29, back + 0.09], [0.045, 0.42, 0.491], iron)
      box([0, 2.267, back + 0.297], [1.568, 0.065, 0.061], iron, 0.013)
      box([0, 2.105, back + 0.259], [1.553, 0.061, 0.131], iron, 0.012)
    }
  }
  box([0, base, -1.167], [1.13, 0.714, 0.555], paint, 0.162)
  cyl([0, base, -1.459], 0.304, 0.293, edge, tilt, 28, 0.36)
  for (const s of [-1, 1]) {
    // A small vertical plate carries a five-pointed unit marking.
    const tx = s * (width + (heavy ? -0.024 : 0.022))
    const ty = (top + 1.997) * 0.5
    const rot = heavy ? [0, 0, s * 0.148] : [0, 0, s * 0.053]
    box([tx, ty, -0.095], [0.039, light ? 0.49 : 0.625, 0.721], paint, 0.015, rot)
    const orient = new T.Quaternion().setFromEuler(new T.Euler(...rot))
    orient.multiply(new T.Quaternion().setFromAxisAngle(new V(0, 1, 0), s * pi * 0.5))
    starDecal([tx + s * 0.023, ty, -0.095], light ? 0.232 : 0.309, orient)
    if (heavy) {
      for (let j = 0; j < 4; j++) {
        const z = 0.52 + 0.17 * j
        box([s * (width - 0.005), 2.472, z], [0.108, 0.661, 0.148], iron, 0.011, [0, 0, s * 0.134])
        box([s * (width + 0.051), 2.49, z], [0.061, 0.39, 0.087], edge)
      }
    } else {
      duffel(s * (width - 0.055), 2.35, 0.781, 0.358, 0.554, 0.619, s > 0 ? canvas : sand)
    }
    if (lod) continue
    for (const k of [-1, 1]) {
      for (const j of [-1, 1])
        pin(
          [tx + s * (0.024 - k * (heavy ? 0.038 : 0.013)), ty + k * (light ? 0.196 : 0.262), -0.095 + j * 0.303],
          0.019,
          side
        )
      pin([s * 0.416, base + k * 0.244, -1.451], 0.041, tilt)
    }
    hose(
      [
        [s * (width - 0.164), 2.319, -0.663],
        [s * (width + 0.035), 2.429, -0.708],
        [s * (width + 0.034), 2.597, -0.735],
        [s * (width - 0.196), 2.628, -0.707],
      ],
      0.023,
      edge
    )
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * pi
      pin([s * Math.sin(a) * 1.113, 2.007, Math.cos(a) * 1.113], 0.026, [], iron)
    }
  }
  for (const s of [-1, 1]) {
    const x = s * 0.429,
      z = s > 0 ? 0.174 : -0.103
    const y = top + (s > 0 ? 0.165 : 0.054)
    const rad = s > 0 ? 0.383 : 0.312
    cyl([x, top + 0.018, z], rad + 0.04, 0.105, edge, [], 28)
    cyl([x, y - 0.012, z], rad, 0.192, paint, [], 32)
    cyl([x, y + 0.078, z], rad * 1.034, 0.027, iron, [], 32)
    cyl([x, y + 0.112, z], rad, 0.054, paint, [], 32)
    if (lod) continue
    ring([x, y + 0.132, z], rad * 0.868, 0.021, edge)
    handle(x, y + 0.134, z - 0.123, 0.174, 0.058)
    if (s > 0) {
      for (let j = 0; j < 9; j++) {
        const a = (tau * j) / 9
        box([x + Math.sin(a) * rad, y, z + Math.cos(a) * rad], [0.151, 0.091, 0.048], iron, 0.011, [0, a, 0])
        box([x + Math.sin(a) * (rad + 0.025), y, z + Math.cos(a) * (rad + 0.025)], [0.098, 0.05, 0.014], glass, 0, [
          0,
          a,
          0,
        ])
        pin([x + Math.sin(a) * rad * 0.68, y + 0.144, z + Math.cos(a) * rad * 0.68], 0.017)
      }
    }
    cyl([x, y + 0.14, z + rad * 0.869], 0.045, 0.196, iron, side)
    for (const k of [-1, 1]) box([x + k * 0.073, y + 0.13, z + rad * 0.777], [0.039, 0.067, 0.128], edge, 0.007)
  }
  cyl([-0.594, top + 0.078, 0.594], 0.104, 0.245, iron, [], 12, 0.051)
  line([-0.594, top + 0.17, 0.594], [-0.659, top + 2.259, 0.959], 0.015, black, 8, 0.007)
  cyl([0, top + 0.048, -0.597], 0.15, 0.137, paint, [], 16)
  cyl([0, top + 0.129, -0.597], 0.169, 0.047, edge, [], 16, 0.135)
  if (!lod) {
    handle(0.812, top - 0.045, 0.663, 0.283, 0.155, -0.835)
    handle(-0.756, top - 0.115, -0.623, 0.281, 0.161, -0.785)
    box([-0.368, top + 0.072, 0.559], [0.228, 0.169, 0.276], edge, 0.025)
    for (let i = 0; i < 4; i++) ring([-0.595, top + 0.159 + 0.023 * i, 0.602], 0.057, 0.012, chrome)
  }
  part = 'tube'
  const length = heavy ? 5.224 : light ? 4.109 : 4.877
  const r = heavy ? 0.149 : light ? 0.099 : 0.131
  const end = (l, rad, h, col = paint, top = rad) => cyl([0, base, -l], rad, h, col, tilt, 30, top)
  end(1.739, 0.23, 0.501, paint, 0.243)
  end(2.019, 0.204, 0.172, edge, 0.23)
  end((length + 2) * 0.5, r, length - 2, paint, r * 1.29)
  end(2.226, r * 1.465, 0.062, edge)
  end(length - 0.301, r * 1.194, 0.051, edge)
  end(length - 0.127, r * 1.296, 0.25, paint)
  end(length, r * 1.287, 0.044, iron)
  end(length + 0.023, r * 0.958, 0.012, black)
  ring([0, base, -length - 0.032], r * 0.98, 0.008, chrome, [], 28)
}

function bake(geo, bvh, samples) {
  const { position, color, normal } = geo.attributes
  const ray = new T.Ray(),
    n = new V(),
    c = new V(),
    d = new V()
  const axes = [new V(0, 1, 0), new V(1, 0, 0)]
  for (let i = 0; i < position.count; i++) {
    n.fromBufferAttribute(normal, i)
    c.crossVectors(n, axes[Math.abs(n.y) > 0.96 ? 1 : 0]).normalize()
    d.crossVectors(c, n)
    ray.origin.fromBufferAttribute(position, i).addScaledVector(n, 0.009)
    const start = rng() * tau
    let energy = 0
    for (let j = 0; j < samples; j++) {
      const t = j * 2.39996 + start,
        radius = Math.sqrt((j + 0.5) / samples)
      ray.direction
        .copy(n)
        .multiplyScalar(Math.sqrt(1 - radius * radius))
        .addScaledVector(c, Math.sin(t) * radius)
        .addScaledVector(d, Math.cos(t) * radius)
      const h = bvh.raycastFirst(ray, T.DoubleSide, 0.001, 1.35)
      if (h) energy += 1 - h.distance / 1.35
    }
    const ao = 1 - energy / samples
    color.setY(i, color.getY(i) * (0.26 + 0.74 * ao) * (0.75 + 0.25 * Math.min(1, position.getY(i) * 0.77)))
  }
}
async function build(name, low, samples) {
  const doc = new Document(),
    root = doc.createScene('Vehicle'),
    buf = doc.createBuffer()
  let seed = 37
  rng = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
  parts = {}
  lod = low
  undercarriage(name === 'bastion', name === 'kestrel')
  body(name === 'bastion', name === 'kestrel')
  upper(name === 'bastion', name === 'kestrel')
  const entries = Object.entries(parts).map(([part, group]) => [
    part,
    mergeVertices(mergeGeometries(group), 0.00005),
  ])
  const bvh = new MeshBVH(mergeGeometries(entries.map(([, g]) => g)))
  const mat = doc.createMaterial('Weathered')
  for (const [part, g] of entries) {
    console.log(
      name,
      low ? 'lod' : 'full',
      part,
      g.index.count / 3,
      'triangles',
      g.attributes.position.count,
      'vertices'
    )
    if (samples) bake(g, bvh, samples)
    const attr = (data, type) => doc.createAccessor().setType(type).setArray(data).setBuffer(buf)
    const { position, color, normal, uv } = g.attributes
    const primitive = doc
      .createPrimitive()
      .setMaterial(mat)
      .setAttribute(
        'POSITION',
        attr(
          position.array.map((x) => Math.round(x * 10000) / 10000),
          'VEC3'
        )
      )
      .setAttribute(
        'COLOR_0',
        attr(
          Uint8Array.from(color.array, (x) => Math.round(x * 255)),
          'VEC3'
        ).setNormalized(true)
      )
      .setAttribute(
        'NORMAL',
        attr(
          normal.array.map((x) => Math.round(x * 1000) / 1000),
          'VEC3'
        )
      )
      .setAttribute('TEXCOORD_0', attr(uv.array, 'VEC2'))
      .setIndices(attr(g.index.array, 'SCALAR'))
    root.addChild(doc.createNode(part).setMesh(doc.createMesh(part).addPrimitive(primitive)))
  }
  const io = new NodeIO()
    .registerExtensions([EXTMeshoptCompression])
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder })
  doc
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  const file = '../public/models/' + name + (low ? '-far' : '') + '.glb'
  await io.write(fileURLToPath(new URL(file, import.meta.url)), doc)
}

await MeshoptEncoder.ready
for (const type of process.argv[2] ? [process.argv[2]] : ['vanguard', 'kestrel', 'bastion']) {
  for (const low of [false, true]) {
    console.time(type + low)
    await build(type, low, +(process.env.SAMPLES ?? (low ? 8 : 24)))
    console.timeEnd(type + low)
  }
}
