import * as T from 'three'
import { getField, CAPTURE, type Field } from '../../shared/maps.js'
import { pilotHeight } from '../../shared/game.js'
import { TAU, bearing, clamp, dist, lerp, smooth, wrap } from '../../shared/math.js'
import {
  VEHICLE_IDS,
  type GameEvent,
  type Input,
  type Player,
  type Rules,
  type State,
  type VehicleId,
  type Zone,
} from '../../shared/rules.js'
import { prefs } from '../prefs.js'
import { DEFAULT_PITCH, type Controls } from '../controls.js'
import { lighting, setSize } from './atmosphere.js'
import { disposeTree } from './assets.js'
import { terrain } from './terrain.js'
import { forest } from './forest.js'
import { village } from './village.js'
import { prepareModel, Vehicle, type ModelSet } from './vehicle.js'
import { Film } from './film.js'
import { Effects } from './effects.js'

const UP = new T.Vector3(0, 1, 0)
const COLOR = [0x72cffe, 0xff6d48, 0xe7d9a9]
class Beacon {
  private zone: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>
  private flag: T.Mesh<T.PlaneGeometry, T.MeshStandardMaterial>
  constructor(scene: T.Scene, field: Field, x: number, z: number) {
    const points = [],
      indices = []
    const outer = CAPTURE,
      inner = CAPTURE - 0.26
    for (let i = 0; i <= 96; i++) {
      const a = (i * TAU) / 96
      for (const r of [inner, outer]) {
        const px = x + Math.sin(a) * r,
          pz = z + Math.cos(a) * r
        points.push(px, field.y(px, pz) + 0.089, pz)
      }
      const j = i * 2
      if (i) indices.push(j - 2, j - 1, j, j, j - 1, j + 1)
    }
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
    g.setIndex(indices)
    this.zone = new T.Mesh(
      g,
      new T.MeshBasicMaterial({
        color: COLOR[2],
        side: T.DoubleSide,
        transparent: true,
        opacity: 0.61,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      })
    )
    scene.add(this.zone)
    const y = field.y(x, z)
    const pole = new T.Mesh(
      new T.CylinderGeometry(0.049, 0.096, 8.8, 10),
      new T.MeshStandardMaterial({ color: 0x6f6860 })
    )
    pole.position.set(x, y + 4.4, z)
    pole.castShadow = true
    this.flag = new T.Mesh(
      new T.PlaneGeometry(3.2, 1.94, 20, 4),
      new T.MeshStandardMaterial({
        side: T.DoubleSide,
        color: COLOR[2],
        roughness: 0.86,
      })
    )
    this.flag.castShadow = true
    this.flag.position.set(x + 1.59, y + 7.66, z)
    scene.add(pole, this.flag)
  }
  draw(z: Zone, t: number, me: Player) {
    const c = COLOR[z.owner === -1 ? 2 : z.owner === me.team ? 0 : 1]
    this.zone.material.color.setHex(c)
    this.flag.material.color.setHex(c)
    const p = this.flag.geometry.attributes.position
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + 1.6
      p.setZ(i, x * (0.17 * Math.sin(x * 3 - t * 4.1 + p.getY(i) * 0.4) + 0.076 * Math.sin(x * 5.4 - t * 7)))
    }
    p.needsUpdate = true
    this.flag.geometry.computeVertexNormals()
  }
}
type Actor = { model: Vehicle; yaw: number; bob: number; speed: number; paint: number }
export type Target = { p: Player; distance: number; yaw: number; slope: number }
const temp = new T.Vector3()

export class World {
  readonly field: Field
  readonly scene = new T.Scene()
  readonly camera = new T.PerspectiveCamera(54, 1, 0.11, 540)
  readonly time = { value: 0 }
  readonly seen = new Set<number>()
  private actors = new Map<number, Actor>()
  private models = new Map<VehicleId, ModelSet>()
  private trees!: Awaited<ReturnType<typeof forest>>
  private light!: Awaited<ReturnType<typeof lighting>>
  private city!: Awaited<ReturnType<typeof village>>
  private effects!: Effects
  private film: Film
  private beacons: Beacon[] = []
  private arm = 11.3
  private zoom = 0
  private eyePitch = DEFAULT_PITCH
  private zoomRise = 0
  private inScope = false
  private focus = { range: 64, slope: 0 }
  private cameraY?: number
  private kick = 0
  private hurt = 0
  private flare = 0
  private tilt = new T.Quaternion()
  private zoomChanges = false
  private minResTime = 0
  private elapsed = 0
  private frames = 0
  private scale = 1
  private snow: boolean
  aimPoint = new T.Vector3()
  target?: Target

  constructor(
    readonly gl: T.WebGLRenderer,
    readonly rules: Rules
  ) {
    this.field = getField(rules.map)
    this.snow = rules.map === 'winter'
    this.film = new Film(gl, prefs.quality, this.snow)
    this.gl.shadowMap.enabled = prefs.quality !== 'low'
    this.resize()
  }

  async prepare() {
    const low = prefs.quality === 'low'
    const [lights, trees, town, ground, vehicles] = await Promise.all([
      lighting(this.scene, this.snow, prefs.quality),
      forest(this.field, this.time, low),
      village(this.field),
      terrain(this.field),
      Promise.all(VEHICLE_IDS.map(prepareModel)),
    ])
    this.light = lights
    this.trees = trees
    this.city = town
    this.scene.add(trees.group, town.root, ground)
    vehicles.forEach((m) => this.models.set(m.id, m))
    if (this.rules.mode === 'conquest')
      for (const { x, z } of this.field.centers) this.beacons.push(new Beacon(this.scene, this.field, x, z))
    this.effects = new Effects(this.scene, this.field, town.fires, low)
    await this.gl.compileAsync(this.scene, this.camera)
  }
  resize() {
    setSize(this.gl, this.camera, prefs.quality, this.scale)
  }
  reset() {
    this.arm = 11.3
    this.zoom = 0
    this.cameraY = undefined
    this.hurt = 0
    this.kick = 0
    this.inScope = false
    this.target = undefined
  }
  event(e: GameEvent, me: number) {
    this.effects.event(e, this.camera)
    if (e.k === 'fire') {
      this.actors.get(e.id)?.model.fire()
      if (e.id === me) {
        this.kick = 0.128
        this.flare = 0.55
      }
    }
    if (e.k === 'hit' && e.target === me && e.damage > 0) {
      this.hurt = 1
      this.kick = 0.24
    }
    if (e.k === 'spawn' && e.id === me) this.reset()
  }

  private steerCamera(dt: number, p: Player, ctl: Controls) {
    const { field: f, camera: cam } = this
    const y = f.y(p.x, p.z)
    this.cameraY = lerp(this.cameraY ?? y, y, 1 - Math.exp(-dt * 12))
    const pitch = ctl.pitch
    const targetScope = ctl.zoom && !p.dead
    // Account for the change of eye height. Hold the previous focal point
    // on the crosshair, or open near the horizon from the default chase view.
    if (targetScope && !this.inScope) {
      const t = prefs.assist && this.target
      const d = t ? t.distance : this.focus.range
      const slope = t ? t.slope : this.focus.slope
      this.zoomRise =
        !t && Math.abs(pitch - DEFAULT_PITCH) < 0.007
          ? DEFAULT_PITCH - 0.013
          : clamp(pitch - Math.atan2(0.18 - d * slope, d), -0.057, 0.191)
    }
    this.inScope = targetScope
    this.zoom = lerp(this.zoom, targetScope ? 1 : 0, 1 - Math.exp(-dt * 17))
    const zoomed = smooth(0, 1, this.zoom)
    this.eyePitch = pitch - this.zoomRise * zoomed
    const forward = Math.sin(ctl.yaw),
      north = -Math.cos(ctl.yaw)
    const hx = p.x,
      hz = p.z
    const v = this.cameraY
    const away = 11.3 + clamp(Math.abs(p.speed) * 0.082)
    const armLength = away * Math.cos(pitch)
    const rawY = v + 4.081 + away * Math.sin(pitch) + (p.dead ? 2.12 : 0)
    const anchor = { x: hx, z: hz, y: v + 3.097 }
    const desired = { x: hx - forward * armLength, z: hz - north * armLength, y: Math.max(y + 3.33, rawY) }
    const vis = f.trace(anchor, desired, 0.47)
    const wanted = vis * armLength
    this.arm = wanted < this.arm ? wanted : lerp(this.arm, wanted, 1 - Math.exp(-dt * 6.75))
    const offset = lerp(this.arm, 0.04, zoomed)
    const height = lerp(lerp(anchor.y, desired.y, this.arm / armLength), v + pilotHeight(p) + 0.18, zoomed)
    cam.position.set(hx - forward * offset, height, hz - north * offset)
    cam.position.y = Math.max(cam.position.y, f.y(cam.position.x, cam.position.z) + 0.43)
    const shake = prefs.shake ? this.kick * 0.047 : 0
    const roll = prefs.shake ? 0.0034 * Math.sin(this.time.value * 6.36) * Math.min(1, Math.abs(p.speed) / 10) : 0
    cam.rotation.set(
      -this.eyePitch + shake * Math.sin(this.time.value * 47) - roll,
      -ctl.yaw + shake * Math.cos(this.time.value * 81),
      roll,
      'YXZ'
    )
    const fov = lerp(54 + clamp(Math.abs(p.speed) * 0.188, 0, 3.25), 21, zoomed)
    if (Math.abs(cam.fov - fov) > 0.015) {
      cam.fov = fov
      cam.updateProjectionMatrix()
    }
    cam.updateMatrixWorld()
    this.zoomChanges = offset < 3.96
    this.light.follow(hx + forward * 16, hz + north * 16)
    this.trees.cull(cam, p.x, p.z)
  }
  private markTargets(p: Player, state: State, ctl: Controls, input: Input) {
    const { field: f, camera: cam } = this
    const start = { x: p.x, z: p.z, y: f.y(p.x, p.z) + pilotHeight(p) }
    const view = cam.position
    const pitch = this.eyePitch,
      yaw = ctl.yaw
    const end = {
      x: view.x + Math.sin(yaw) * 218,
      z: view.z - Math.cos(yaw) * 218,
      y: view.y - Math.tan(pitch) * 218,
    }
    const t = f.trace(view, end)
    const range = Math.max(4, 218 * t - Math.hypot(view.x - p.x, view.z - p.z))
    input.slope = clamp((lerp(view.y, end.y, t) - start.y) / range, -0.45, 0.38)
    if (this.zoom < 0.05) {
      this.focus.range = range
      this.focus.slope = input.slope
    }
    this.seen.clear()
    this.target = undefined
    let best = Infinity
    for (const q of state.players) {
      if (q.id === p.id || q.dead) continue
      if (q.team === p.team) {
        this.seen.add(q.id)
        continue
      }
      const d = dist(p, q)
      if (d > 146) continue
      const point = { x: q.x, z: q.z, y: f.y(q.x, q.z) + 1.57 }
      const ang = bearing(p, q)
      const dy = Math.abs(wrap(ang - yaw))
      if (dy > 1.48 || f.trace(start, point) < 0.997) continue
      this.seen.add(q.id)
      const elevation = Math.atan2(view.y - point.y, dist(view, point))
      const delta = Math.abs(elevation - pitch)
      if (dy > 0.028 + Math.atan2(1.5, d) || delta > 0.063 + Math.atan2(0.87, d)) continue
      const score = dy + delta * 0.423
      if (score < best) {
        best = score
        this.target = { p: q, distance: d, yaw: ang, slope: (point.y - start.y) / Math.max(1, d) }
      }
    }
    if (this.target && prefs.assist) {
      const assist = this.target
      input.aim = assist.yaw
      input.slope = clamp(assist.slope, -0.45, 0.38)
    }
    const d = this.target?.distance ?? range
    this.aimPoint.set(p.x + Math.sin(p.aim) * d, start.y + p.slope * d, p.z - Math.cos(p.aim) * d)
  }

  private actor(p: Player, me: number, dt: number) {
    let actor = this.actors.get(p.id)
    if (!actor || actor.model.model.id !== p.vehicle) {
      if (actor) this.remove(p.id)
      const model = new Vehicle(this.models.get(p.vehicle)!, p.paint, this.snow)
      actor = { model, yaw: p.yaw, bob: 0, speed: 0, paint: p.paint }
      this.actors.set(p.id, actor)
      this.scene.add(model.object)
    }
    const { model: m } = actor,
      f = this.field
    const d = dist(p, this.camera.position)
    if (actor.paint !== p.paint) {
      m.setPaint(p.paint)
      actor.paint = p.paint
    }
    m.distance(d)
    const turn = wrap(p.yaw - actor.yaw) / Math.max(dt, 0.001)
    actor.yaw = p.yaw
    m.object.visible = !(p.id === me && this.zoomChanges)
    const slopeX = f.y(p.x - 1, p.z) - f.y(p.x + 1, p.z)
    const slopeZ = f.y(p.x, p.z - 1) - f.y(p.x, p.z + 1)
    const up = temp.set(slopeX, 2, slopeZ).normalize()
    const y = f.y(p.x, p.z)
    m.object.position.set(p.x, y - 0.043, p.z)
    m.object.quaternion.setFromUnitVectors(UP, up)
    m.object.rotateY(-p.yaw)
    m.animate(dt, p.speed, turn, wrap(p.aim - p.yaw), p.slope, !!p.dead)
    // Keep the visible sight level with the world as the chassis rides a slope.
    this.tilt.copy(m.object.quaternion).invert()
    m.turret.quaternion.copy(this.tilt)
    m.turret.rotateY(-p.aim)
    if (p.dead) m.turret.rotateZ(-0.095)
    actor.bob += Math.abs(p.speed) * dt * 2.134
    const rate = clamp((p.speed - actor.speed) / Math.max(0.015, dt), -15, 15)
    actor.speed = p.speed
    m.body.rotation.x += 0.00065 * rate + 0.00051 * Math.sin(actor.bob) * Math.abs(p.speed)
    m.body.rotation.z = -clamp(turn, -2, 2) * p.speed * 0.00083
  }

  private remove(id: number) {
    const a = this.actors.get(id)
    if (a) {
      this.scene.remove(a.model.object)
      disposeTree(a.model.object)
      this.actors.delete(id)
    }
  }

  draw(dt: number, p: Player, state: State, ctl: Controls, input: Input) {
    this.time.value += dt
    this.steerCamera(dt, p, ctl)
    this.markTargets(p, state, ctl, input)
    for (const a of this.actors.keys()) if (!state.players.some((q) => q.id === a)) this.remove(a)
    for (const q of state.players) this.actor(q, p.id, dt)
    this.beacons.forEach((b, i) => b.draw(state.zones[i], this.time.value, p))
    this.city.updateTimber(state.fallen, dt)
    this.city.mills.forEach((m) => (m.rotation.z += dt * 0.122))
    this.effects.update(this.time.value, dt, this.camera, state.players, state.shots)
    this.hurt = Math.max(0, this.hurt - dt * 1.53)
    this.kick = Math.max(0, this.kick - dt * 0.69)
    this.flare = Math.max(0, this.flare - dt * 4.14)
    this.film.draw(this.scene, this.camera, this.time.value, this.hurt, this.flare)
    this.autoScale(dt)
  }

  private autoScale(dt: number) {
    if (this.time.value < 3 || prefs.quality === 'ultra' || document.hidden) return
    this.elapsed += dt
    this.frames++
    if (this.elapsed < 3.6) return
    const fps = this.frames / this.elapsed
    this.frames = this.elapsed = 0
    const s = this.scale
    if (fps < 41 && this.scale > 0.69) {
      this.scale = Math.max(0.68, this.scale - 0.13)
      this.minResTime = this.time.value
    }
    if (fps > 57 && this.scale < 1 && this.time.value - this.minResTime > 14)
      this.scale = Math.min(1, this.scale + 0.08)
    if (Math.abs(s - this.scale) > 0.01) this.resize()
  }
  dispose() {
    this.effects?.dispose()
    this.film.dispose()
    disposeTree(this.scene)
    this.actors.clear()
  }
}
