import * as T from 'three'
import { clearance, type Field } from '../../shared/maps.js'
import { clamp, dist2, random, TAU, type Vec3 } from '../../shared/math.js'
import type { GameEvent } from '../../shared/rules.js'
import { canvasTexture } from './assets.js'

const UP = new T.Vector3(0, 1, 0)
const material = new T.Color()
type Chip = { p: T.Vector3; v: T.Vector3; dims: T.Vector3; spin: number; age: number; tint: number }

/** A bounded visual layer for splinters, kicked-up stones and soot. Marks are
 * projected only where the simulation surface corresponds to visible geometry. */
export class Debris {
  private chips: Chip[] = []
  private bits: T.InstancedMesh
  private decals: T.InstancedMesh
  private stamp = 0
  private rnd = random(88013)
  private pose = new T.Object3D()
  constructor(
    scene: T.Scene,
    private field: Field,
    private low: boolean
  ) {
    const randomize = random(246)
    const mark = canvasTexture(192, 192, (g) => {
      const fade = g.createRadialGradient(96, 96, 0, 96, 96, 95)
      fade.addColorStop(0, '#110e0b')
      fade.addColorStop(0.26, 'rgba(28,21,15,.81)')
      fade.addColorStop(0.61, 'rgba(52,39,28,.47)')
      fade.addColorStop(1, 'rgba(59,49,37,0)')
      g.fillStyle = fade
      g.fillRect(0, 0, 192, 192)
      for (let i = 0; i < 3400; i++) {
        const a = randomize() * TAU,
          r = randomize() * 89
        const x = 96 + r * Math.cos(a),
          y = 96 + r * Math.sin(a)
        g.globalCompositeOperation = randomize() < 0.51 ? 'destination-out' : 'source-over'
        g.globalAlpha = (1 - r * 0.011) * randomize()
        g.fillStyle = '#22160c'
        g.fillRect(x, y, randomize() * 8, randomize() * 6)
      }
    })
    this.decals = new T.InstancedMesh(
      new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new T.MeshBasicMaterial({
        map: mark,
        transparent: true,
        opacity: 0.83,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        depthWrite: false,
      }),
      low ? 56 : 142
    )
    this.bits = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshLambertMaterial(), low ? 75 : 248)
    this.bits.instanceMatrix.setUsage(T.DynamicDrawUsage)
    this.bits.setColorAt(0, material)
    this.bits.receiveShadow = true
    for (const m of [this.decals, this.bits]) {
      m.count = 0
      m.frustumCulled = false
      scene.add(m)
    }
  }
  private scorch(p: Vec3, large: boolean) {
    const { pose: o, field: f } = this
    const ground = f.y(p.x, p.z)
    const extent = (large ? 4.5 : 1.79) * (0.85 + this.rnd() * 0.37)
    if (large || Math.abs(p.y - ground) < 0.53) {
      const n = new T.Vector3(
        f.y(p.x - 0.5, p.z) - f.y(p.x + 0.5, p.z),
        1,
        f.y(p.x, p.z - 0.5) - f.y(p.x, p.z + 0.5)
      ).normalize()
      o.position.set(p.x, ground + 0.046, p.z)
      o.quaternion.setFromUnitVectors(UP, n)
    } else {
      const wall = f
        .near(p.x, p.z)
        .find((b) => !b.round && b.kind !== 'ruin' && Math.abs(clearance(p.x, p.z, b)) < 0.06)
      if (!wall || p.y > wall.y + wall.h - 0.33) return
      const a = p.x - wall.x,
        b = p.z - wall.z
      const u = wall.c * a + wall.s * b,
        w = -wall.s * a + wall.c * b
      const onX = Math.abs(u) - wall.w / 2 > Math.abs(w) - wall.d / 2
      if ((onX ? wall.d / 2 - Math.abs(w) : wall.w / 2 - Math.abs(u)) < extent * 0.43) return
      const n = onX
        ? new T.Vector3(wall.c, 0, wall.s).multiplyScalar(Math.sign(u))
        : new T.Vector3(-wall.s, 0, wall.c).multiplyScalar(Math.sign(w))
      o.position.set(p.x, p.y, p.z).addScaledVector(n, 0.042)
      o.quaternion.setFromUnitVectors(UP, n)
    }
    o.rotateY(this.rnd() * TAU)
    o.scale.set(extent, 1, extent * (0.71 + this.rnd() * 0.42))
    o.updateMatrix()
    const marks = this.decals
    marks.setMatrixAt(this.stamp, o.matrix)
    this.stamp = (this.stamp + 1) % marks.instanceMatrix.count
    marks.count = Math.min(marks.count + 1, marks.instanceMatrix.count)
    marks.instanceMatrix.needsUpdate = true
  }
  event(e: GameEvent, cam: T.Camera) {
    if (e.k !== 'hit' && e.k !== 'crush') return
    const wood = e.k === 'crush'
    const p = e.p,
      large = wood ? e.large : e.kill
    if (!wood && (e.target === 0 || e.kill)) this.scorch(p, large)
    if (dist2(p, cam.position) > (this.low ? 42 : 87) ** 2) return
    const rng = this.rnd,
      n = (large ? 21 : wood ? 8 : 12) * (this.low ? 0.47 : 1)
    const snow = this.field.id === 'winter' && !wood && p.y - this.field.y(p.x, p.z) < 0.5
    for (let i = 0; i < n && this.chips.length < this.bits.instanceMatrix.count; i++) {
      const a = rng() * TAU,
        speed = (2.5 + rng() * 5.8) * (large ? 1.4 : 1)
      const r = (0.042 + rng() * 0.128) * (large ? 1.65 : 1)
      this.chips.push({
        p: new T.Vector3(p.x, p.y + 0.17, p.z),
        v: new T.Vector3(Math.sin(a) * speed, (0.51 + rng() * 0.91) * speed, Math.cos(a) * speed),
        dims: new T.Vector3(r, wood ? r * 0.56 : r * 0.78, wood ? r * 3.52 : r * 1.37),
        spin: 7 + rng() * 16,
        age: 0,
        tint: wood ? (rng() > 0.44 ? 0x9b7654 : 0x5e4731) : snow ? 0xa5a19a : rng() > 0.38 ? 0x584635 : 0x322d28,
      })
    }
  }
  update(dt: number) {
    const { chips, bits, pose: o } = this
    if (!chips.length && !bits.count) return
    let live = 0
    for (const chip of chips) {
      chip.age += dt
      if (chip.age >= 2.4) continue
      const { p, v, age, dims } = chip
      v.y -= 17.6 * dt
      p.addScaledVector(v, dt)
      const floor = this.field.y(p.x, p.z) + dims.y * 0.43
      if (p.y < floor) {
        p.y = floor
        v.y *= -0.293
        v.x *= 0.67
        v.z *= 0.67
        if (Math.abs(v.y) < 0.56) chip.spin = 0
      }
      o.position.copy(p)
      o.rotation.set(age * chip.spin, (chip.tint % 21) + (chip.spin ? age * 2.9 : 0), age * chip.spin * 0.73)
      o.scale.copy(dims).multiplyScalar(clamp((2.4 - age) * 1.94))
      o.updateMatrix()
      bits.setMatrixAt(live, o.matrix)
      bits.setColorAt(live, material.setHex(chip.tint))
      chips[live++] = chip
    }
    bits.count = chips.length = live
    bits.instanceMatrix.needsUpdate = true
    if (bits.instanceColor) bits.instanceColor.needsUpdate = true
  }
}
