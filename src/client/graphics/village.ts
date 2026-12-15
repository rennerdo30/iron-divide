import * as T from 'three'
import type { Block, Field } from '../../shared/maps.js'
import { random, TAU, type Vec3 } from '../../shared/math.js'
import { boulders } from './stone.js'
import { frontages } from './frontages.js'
import { timber } from './timber.js'
import { surface } from './assets.js'
import { Batch, stoneMaterial, type XYZ } from './geometry.js'

const pi = Math.PI
const grey = 0x706963
const grain = 0x554335
const soot = 0x342e2b
const chalk = 0xbeb5a8
const quarter = pi / 2

function gableGeometry() {
  const shape = new T.Shape()
  shape.moveTo(-0.5, 0)
  shape.lineTo(0, 1)
  shape.lineTo(0.5, 0)
  shape.lineTo(-0.5, 0)
  const g = new T.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5)
  const { position, uv } = g.attributes
  for (let i = 0; i < uv.count; i++) uv.setXY(i, position.getX(i) + 0.5, position.getY(i))
  return g
}

export async function village(field: Field) {
  const cold = field.id === 'winter'
  const root = new T.Group(),
    rng = random(field.seed + 16)
  const batch = new Batch(420)
  const [stone, plaster, brick, slate, wood, rocks, debris] = await Promise.all([
    surface('old_stone_wall'),
    surface('rough_plaster_brick_04'),
    surface('damaged_plaster'),
    surface('roof_slates_02'),
    surface('weathered_brown_planks'),
    surface('rock_face_03'),
    surface('rubble'),
  ]).then((data) => data.map((s, i) => stoneMaterial(s, [3.7, 5.8, 4.81, 4.4, 2.7, 5.1, 2.86][i])))
  const trim = new T.MeshLambertMaterial()
  const windowMat = new T.MeshStandardMaterial({ roughness: 0.22, metalness: 0.54, color: 0x211f1d })
  const cap = new T.CylinderGeometry(0.37, 0.52, 1, 22)
  const spire = new T.ConeGeometry(0.65, 1, 8)
  const gable = gableGeometry()
  const rock = new T.DodecahedronGeometry(0.55, 0)
  const fieldStone = boulders(rocks, cold)
  const shard = new T.DodecahedronGeometry(0.5, 0)
  const roofTone = cold ? 0xd3d6da : 0x8c969c
  const snow = new T.MeshLambertMaterial({ color: 0xdbdcdd })
  const b = batch.box.bind(batch)
  const fires: Vec3[] = []
  const mills: T.Group[] = []
  const pebbles = new Batch(130)
  const shop = frontages(field, batch, wood, trim)

  // Windows are built in the local space of each facade. The same assembly
  // fits both end walls and the two long sides of a house.
  function opening(x: number, y: number, w: number, h: number, style: number, broken: boolean, shutters: number) {
    const door = style === 1
    b(trim, [x, y, 0.045], [w + 0.16, h + 0.14, 0.113], broken ? soot : grey, undefined, false)
    b(door ? wood : windowMat, [x, y, 0.11], [w, h, 0.08], door ? 0x6c5543 : 0x806e61, undefined, false)
    b(trim, [x, y + h * 0.5 + 0.14, 0.11], [w + 0.4, 0.219, 0.22], broken ? grey : chalk)
    if (!door) {
      b(trim, [x, y - h * 0.5 - 0.08, 0.131], [w + 0.31, 0.128, 0.31], broken ? grey : 0xbfb6a5)
      if (!broken) {
        b(trim, [x, y, 0.163], [w, 0.049, 0.07], 0x908679, undefined, false)
        b(trim, [x, y, 0.163], [0.055, h, 0.068], 0x948673, undefined, false)
      } else {
        b(wood, [x, y + 0.06, 0.173], [w + 0.277, 0.137, 0.071], grain, [0, 0, -0.352])
      }
      if (shutters)
        for (const s of [-1, 1]) {
          const dx = x + s * (w * 0.74 + 0.09)
          b(wood, [dx, y, 0.105], [w * 0.453, h + 0.067, 0.113], shutters)
          for (const k of [-1, 1])
            b(trim, [dx, y + h * k * 0.35, 0.181], [w * 0.43, 0.084, 0.041], soot, undefined, false)
        }
    } else {
      for (const side of [-1, 1]) b(trim, [x + side * (w * 0.5 + 0.06), y, 0.114], [0.13, h, 0.17], grain)
      for (const j of [-1, 1]) b(trim, [x, y + j * h * 0.33, 0.17], [w, 0.082, 0.049], 0x40372d)
    }
  }

  function roof(
    w: number,
    d: number,
    h: number,
    rise: number,
    wall: T.Material,
    tint: number,
    roofColor = roofTone
  ) {
    batch.put(gable, wall, [0, h, 0], [w, rise, d], tint)
    const slope = Math.atan2(2 * rise, w)
    const across = Math.hypot(w / 2, rise) + 0.685
    for (const sign of [-1, 1]) {
      const rot: XYZ = [0, 0, -sign * slope]
      const x = (w * 0.25 + 0.15) * sign,
        y = h + rise * 0.5 - 0.04
      b(slate, [x, y, 0], [across, 0.183, d + 0.73], roofColor, rot)
      if (cold) b(snow, [x, y + 0.123, 0], [across, 0.086, d + 0.74], 0xeeefff, rot)
      b(trim, [(w * 0.5 + 0.407) * sign, h - 0.25, 0], [0.19, 0.229, d + 0.89], soot)
      for (const k of [-1, 1]) b(wood, [x, y - 0.104, k * (d * 0.5 + 0.357)], [across, 0.302, 0.116], 0x967b61, rot)
    }
    b(trim, [0, h + rise + 0.115, 0], [0.35, 0.224, d + 0.89], cold ? chalk : grey)
  }
  function chimney(x: number, y: number, z: number) {
    b(brick, [x, y, z], [1.02, 3.6, 0.796], 0xbf9980)
    b(trim, [x, y + 1.736, z], [1.235, 0.227, 1.04], grey)
    for (const k of [-1, 1])
      batch.rod(trim, [x + 0.224 * k, y + 1.8, z], [x + 0.224 * k, y + 2.26, z], 0.15, 0x79513e)
  }

  function house(o: Block) {
    const { w, d, h } = o,
      barn = o.kind === 'barn'
    const rnd = random(o.seed)
    const wall = barn ? wood : rnd() > 0.55 ? plaster : brick
    const tint = barn ? 0xb39a83 : [0xeee6d1, 0xe6d1ad, 0xb5b9b7, 0xc4b4a0][Math.floor(rnd() * 4)]
    const rise = barn ? 2.77 : 3.08 + rnd() * 0.978
    const store = shop(o)
    b(wall, [0, h * 0.5 - 0.59, 0], [w, h + 1.18, d], tint)
    b(stone, [0, -0.287, 0], [w + 0.2, 2.15, d + 0.2], 0xaeaaa4)
    roof(w, d, h, rise, wall, tint, cold ? roofTone : [0x808a92, 0xb08e7d, 0x999487, 0x9e6a5a][o.seed % 4])
    if (!barn) chimney(w * 0.206, h + rise, -d * 0.271)
    const paint = [0x7a8482, 0x847266, 0x658180, 0x897260][Math.floor(rnd() * 4)]
    for (let f = 0; f < 4; f++) {
      const width = f % 2 ? d : w,
        depth = f % 2 ? w : d
      const angle = quarter * f
      const restore = batch.offset(-Math.sin(angle) * depth * 0.5, 0, Math.cos(angle) * depth * 0.5, angle)
      const n = Math.max(2, Math.floor(width / 3.28))
      if (barn) {
        if (f % 2 === 0) {
          opening(0, 1.874, 4.36, 4.19, 1, false, 0)
          for (const s of [-1, 1]) {
            b(trim, [s * 1.06, 1.96, 0.215], [0.14, 5.02, 0.146], 0x5c5043, [0, 0, s * 0.473])
            b(trim, [s * 0.135, 1.878, 0.225], [0.113, 4.17, 0.121], grain)
          }
          opening(0, h + 0.63, 1.33, 1.18, 0, true, 0)
        } else {
          for (let j = 0; j < n; j++) opening(((j + 0.5) * width) / n - width * 0.5, 2.67, 1.14, 1.07, 0, true, 0)
          for (let row = 0; row < 4; row++)
            for (let i = 0; i < 3 - (row % 2); i++) {
              const z = 0.342 + i * 0.34 + (row % 2) * 0.17,
                y = 0.147 + row * 0.296
              batch.rod(wood, [-width * 0.36, y, z], [0.83 + rnd() * 0.39, y, z], 0.172, 0xa7875d)
            }
        }
      } else {
        for (let j = 0; j < n; j++) {
          const x = ((j + 0.5) * width) / n - width * 0.5
          const door = j === Math.floor(n * 0.5) && (f % 2 === 0 || f === store.front)
          if (door) {
            opening(x, 1.31, 1.64, 3.14, 1, false, 0)
            b(stone, [x, 0.12, 0.51], [2.49, 0.4, 1.24], 0xc1b3a1)
          } else opening(x, 1.962, 1.27, 1.83, 0, rnd() < 0.23, rnd() < 0.67 ? paint : 0)
          opening(x, 5.18, 1.19, 1.812, 0, rnd() < 0.24, rnd() < 0.73 ? paint : 0)
        }
        if (f % 2 === 0) opening(0, h + 1.147, 0.91, 1.29, 0, false, 0)
        b(trim, [0, 3.648, 0.051], [width, 0.105, 0.168], 0x8e8479)
        if (f === store.front) store.paint(width)
      }
      for (const k of [-1, 1]) {
        const x = k * (width * 0.5 - 0.16)
        b(barn ? trim : stone, [x, h * 0.46, 0.05], [0.341, h * 1.092, 0.19], barn ? grain : 0xb8ab95)
        if (!barn && k === 1) batch.rod(trim, [x - 0.15, 0, 0.229], [x - 0.15, h, 0.229], 0.074, 0x565452)
      }
      restore()
    }
  }

  function church(o: Block) {
    const { w, d } = o
    const h = 8.27
    b(stone, [0, h * 0.5 - 0.76, 0], [w, h + 1.52, d], 0xd6cfc0)
    roof(w, d, h, 4.6, stone, 0xd6cfc0)
    for (const s of [-1, 1]) {
      const restore = batch.offset(w * 0.5 * s, 0, 0, -s * quarter)
      for (let i = -2; i <= 2; i++) {
        const x = i * 3.43
        opening(x, 4.62, 1.18, 4.77, 0, false, 0)
        b(trim, [x, 5.88, 0.159], [1.18, 0.065, 0.061], 0xcfc9bb)
        b(trim, [x, 3.52, 0.159], [1.18, 0.044, 0.066], 0xcfc9bb)
        b(stone, [x + 1.72, 3.12, 0.271], [0.818, 8.412, 0.927], 0xa79b8b)
        b(trim, [x + 1.72, 7.32, 0.23], [0.914, 0.17, 1.07], grey, [-0.39, 0, 0])
      }
      restore()
    }
    const z = d * 0.5 - 2.31
    b(stone, [0, 8.24, z], [5.643, 18.7, 5.617], 0xc4bfb1)
    for (const y of [8.1, 13.5, 17.638]) b(trim, [0, y, z], [6.128, 0.347, 6.086], 0x877d6e)
    for (let i = 0; i < 4; i++) {
      const a = i * quarter
      const restore = batch.offset(-Math.sin(a) * 2.821, 0, z + Math.cos(a) * 2.821, a)
      for (const k of [-1, 1]) {
        opening(k * 0.925, 15.56, 1.12, 2.841, 0, false, 0)
        b(stone, [k * 2.486, 7.41, 0.057], [0.61, 16, 0.431], 0xada18d)
      }
      batch.rod(trim, [0, 10.821, 0.012], [0, 10.821, 0.168], 1.31, soot)
      batch.rod(trim, [0, 10.821, 0.169], [0, 10.821, 0.218], 1.139, 0xb7ac98)
      b(trim, [0.346, 10.993, 0.249], [0.09, 0.95, 0.07], soot, [0, 0, -1.119])
      b(trim, [-0.161, 11.049, 0.249], [0.09, 0.782, 0.07], soot, [0, 0, 0.678])
      if (i === 0) opening(0, 2.42, 3.36, 5.648, 1, false, 0)
      restore()
    }
    batch.put(spire, slate, [0, 22.46, z], [5.774, 9.27, 5.774], roofTone, [0, pi / 8, 0])
    b(trim, [0, 27.69, z], [0.145, 2.1, 0.145], soot)
    b(trim, [0, 28.17, z], [1.297, 0.149, 0.149], soot)
  }

  function mill(o: Block) {
    batch.put(cap, plaster, [0, 4.64, 0], [o.w, 10.98, o.d], 0xfff4e2)
    batch.put(spire, slate, [0, 11.86, 0], [5.82, 4.03, 5.82], roofTone)
    for (const z of [-1, 1]) {
      const restore = batch.offset(0, 0, z * 3.456, z < 0 ? pi : 0)
      opening(0, 1.616, 1.558, 3.866, 1, false, 0)
      restore()
    }
    const blades = new T.Group(),
      tmp = new Batch()
    for (let i = 0; i < 4; i++) {
      const a = pi * 0.5 * i
      tmp.rod(trim, [0, 0, 0], [Math.cos(a) * 7.4, Math.sin(a) * 7.4, 0], 0.114, grain)
      for (let j = 0; j < 7; j++) {
        const t = 2.08 + j * 0.782
        tmp.box(
          wood,
          [Math.cos(a) * t + Math.sin(a) * 0.52, Math.sin(a) * t - Math.cos(a) * 0.52, 0],
          [0.699, 1.34, 0.081],
          chalk,
          [0, 0, a]
        )
      }
    }
    tmp.rod(trim, [0, 0, -1.222], [0, 0, 0.447], 0.414, grain)
    tmp.finish(blades)
    blades.position.set(o.x, o.y + 9.5, o.z - 3.886)
    blades.rotation.z = 0.69
    mills.push(blades)
    root.add(blades)
  }

  function ruin(o: Block) {
    const { w, d } = o
    const rnd = random(o.seed)
    const tint = new T.Color(0xa59787).multiplyScalar(0.57 + rnd() * 0.49)
    b(debris, [0, 0.19, 0], [w, 3.18, d], 0xa99783)
    for (let i = 0; i < 4; i++) {
      const a = i * quarter,
        depth = i % 2 ? w : d,
        width = i % 2 ? d : w
      const restore = batch.offset(-Math.sin(a) * (depth / 2 - 0.317), 0, Math.cos(a) * (depth / 2 - 0.317), a)
      const n = Math.floor(width / 2.946)
      for (let j = 0; j < n; j++) {
        const cell = width / n,
          x = cell * j - width / 2
        const height = 3.34 + rnd() * 4.2
        b(brick, [x + cell * 0.264, height * 0.5, 0], [cell * 0.54, height, 0.65], tint)
        b(brick, [x + cell * 0.769, 0.64, 0], [cell * 0.47, 2, 0.65], tint)
        if (height > 5.3) b(brick, [x + cell * 0.77, 4.171, 0], [cell * 0.47, 1.022, 0.65], tint)
        for (let k = 0; k < 6; k++) {
          b(
            stone,
            [x + cell * 0.45 * rnd(), height + 0.08, 0.182 * (rnd() - 0.5)],
            [0.321 + rnd() * 0.33, 0.21 + rnd() * 0.51, 0.61],
            0x928b7e,
            [rnd() * 0.245, 0, rnd() * 0.65 - 0.38]
          )
        }
        b(
          wood,
          [x + cell * 0.26, height - 0.212, 0.253],
          [0.103 + rnd() * 0.22, 0.25 + rnd() * 3, 0.191],
          0x594439,
          [0, 0.411, rnd() * 0.8 - 0.45]
        )
        for (let k = 0; k < 5; k++) {
          const r = 0.62 + rnd() * 0.891
          batch.put(
            rock,
            debris,
            [x + cell * rnd(), 0.16, 0.57 + rnd() * 1.13],
            [r, r * 0.719, r * 0.766],
            0xa59d95,
            [rnd(), rnd() * 2, rnd()],
            false
          )
        }
      }
      b(stone, [0, -0.227, 0], [width, 2.13, 0.751], 0x978a7e)
      restore()
    }
    for (let i = 0; i < 7; i++) {
      b(wood, [(rnd() - 0.5) * w * 0.71, 2.962, (rnd() - 0.5) * d * 0.54], [0.217, 0.26, d * 0.66], 0x554233, [
        rnd() * 1.126,
        rnd() - 0.5,
        rnd() - 0.5,
      ])
    }
    fires.push({ x: o.x, y: o.y + 1.64, z: o.z })
  }

  for (const o of field.blocks) {
    batch.frame(o.x, o.y, o.z, o.angle)
    if (o.kind === 'church') church(o)
    if (o.kind === 'house' || o.kind === 'barn') house(o)
    if (o.kind === 'mill') mill(o)
    if (o.kind === 'ruin') ruin(o)
    if (o.kind === 'wall') {
      const count = Math.ceil(Math.max(o.w, o.d) / 2.3)
      for (let i = 0; i < count; i++) {
        const size = Math.max(o.w, o.d) / count
        const k = size * (i + 0.5) - Math.max(o.w, o.d) / 2
        const x = o.w > o.d ? k : 0,
          z = o.w > o.d ? 0 : k
        const y = field.y(o.x + x * o.c - z * o.s, o.z + x * o.s + z * o.c) - o.y
        const w = x || o.w > o.d ? size + 0.046 : o.w,
          d = z || o.d > o.w ? size + 0.046 : o.d
        b(stone, [x, y + 0.16, z], [w, 1.88, d], 0xbeb5a0)
        b(cold ? snow : stone, [x, y + 1.137, z], [w + 0.082, 0.259, d + 0.082], 0xb9b19e)
      }
    }
    if (o.kind === 'rock') {
      batch.put(fieldStone, rocks, [0, -0.08, 0], [o.w, o.h * 1.799, o.d], 0xcccac8, [
        0.067,
        (o.seed % 140) * 0.14,
        0.081,
      ])
      for (let j = 0; j < 9; j++) {
        const a = TAU * rng(),
          scale = o.w * (0.06 + rng() * 0.26)
        batch.put(
          rock,
          rocks,
          [Math.cos(a) * o.w * 0.428, -0.037, Math.sin(a) * o.w * 0.46],
          [scale, scale * 0.78, scale * 0.95],
          0x978f82,
          [rng(), rng(), rng()]
        )
      }
    }
  }
  batch.frame()
  const updateTimber = timber(root, field, wood)
  for (let i = 0; i < 6800; i++) {
    const x = (rng() - 0.5) * 278,
      z = (rng() - 0.5) * 278
    if (field.roadDistance(x, z) < -1 && rng() < 0.734) continue
    const r = 0.058 + rng() ** 3 * 0.401
    const y = field.y(x, z)
    pebbles.put(
      shard,
      trim,
      [x, y + 0.016, z],
      [r, r * (0.28 + rng() * 0.47), r * 0.71],
      rng() < 0.5 ? 0x675848 : 0x877967,
      [rng(), rng(), rng()],
      false
    )
  }
  // Background farms at the base of the hills frame the playable valley.
  for (let i = 0; i < 31; i++) {
    const a = rng() * TAU,
      r = (138 + rng() * 17) / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)))
    const x = r * Math.sin(a),
      z = r * Math.cos(a)
    batch.frame(x, field.y(x, z), z, rng() * pi)
    const w = 8 + rng() * 6,
      d = 8 + rng() * 6,
      h = 4 + rng() * 4
    b(plaster, [0, h / 2 - 3.5, 0], [w, h + 7, d], 0xb8a490)
    roof(w, d, h, 3.6, brick, 0xa38e7d)
  }
  batch.finish(root)
  pebbles.finish(root)
  return { root, fires, mills, updateTimber }
}
