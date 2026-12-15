import * as T from 'three'
import { clamp } from '../shared/math.js'
import { VEHICLES, VEHICLE_IDS, PAINTS, type VehicleId } from '../shared/rules.js'
import { prefs, save } from './prefs.js'
import { action, small } from './views.js'
import { icon } from './icons.js'
import { lighting, setSize } from './graphics/atmosphere.js'
import { surface, disposeTree } from './graphics/assets.js'
import { Film } from './graphics/film.js'
import { PAINT_COLORS, prepareModel, Vehicle } from './graphics/vehicle.js'
import { Batch } from './graphics/geometry.js'

function garageHTML(id: VehicleId, paint: number) {
  const v = VEHICLES[id]
  const stat = (name: string, value: string, max: number) => `<div class="stat"><span>${name}</span><b>${value}</b>
    <div><i style="width:${max * 100}%"></i></div></div>`
  return `<div class="page garage">
    ${action('home', 'Main menu', 'back', 'back')}
    <aside>
      ${small('Garage / ' + v.role + ' tank')}
      <h2>${v.name}</h2>
      <div class="tabs">${VEHICLE_IDS.map((k) => `<button data-action="pick-${k}" aria-pressed="${k === id}">${VEHICLES[k].role}</button>`).join('')}</div>
      <div class="stats">
        ${stat('Durability', v.hp + ' HP', v.hp / 165)}
        ${stat('Mobility', Math.round(v.speed * 3.6) + ' km/h', v.speed / 17)}
        ${stat('Damage', String(v.power), v.power / 51)}
        ${stat('Reload', v.delay.toFixed(2) + ' s', 1.35 / v.delay)}
      </div>
      <div class="paint"><label>Paint <b>${PAINTS[paint]}</b></label>
      <div>${PAINTS.map(
        (
          name,
          i
        ) => `<button data-action="paint-${i}" title="${name}" aria-label="${name}" aria-pressed="${paint === i}"
        style="--paint:${PAINT_COLORS[i]}">${paint === i ? icon('check', 18) : ''}</button>`
      ).join('')}</div></div>
      ${action('equip', 'Select vehicle', 'check', 'gold block')}
    </aside>
    <span class="drag-help">${icon('cursor', 19)} Drag to rotate</span>
  </div>`
}

export class Garage {
  private scene = new T.Scene()
  private camera = new T.PerspectiveCamera(35, 1, 0.1, 170)
  private film: Film
  private fleet = new Map<VehicleId, Vehicle>()
  private frame = 0
  private stamp = 0
  private theta = -0.738
  private phi = 0.247
  private zoom = 1
  private drag?: { x: number; y: number }
  private interacted = false
  private disposed = false
  private ctl = new AbortController()
  private current = prefs.profile.vehicle
  private paint = prefs.profile.paint
  constructor(
    private gl: T.WebGLRenderer,
    private host: HTMLElement
  ) {
    this.film = new Film(gl, prefs.quality, false)
    this.gl.shadowMap.enabled = true
    this.resize()
  }
  async init() {
    const [light, ground, models] = await Promise.all([
      lighting(this.scene, false, prefs.quality, true),
      surface('brown_mud'),
      Promise.all(VEHICLE_IDS.map(prepareModel)),
    ])
    if (this.disposed) {
      disposeTree(this.scene)
      return
    }
    const s = this.scene
    s.background = new T.Color(0x1c2428)
    s.fog = new T.FogExp2(0x202932, 0.048)
    s.environmentIntensity = 0.62
    light.sun.position.set(-5.4, 8.84, -5.65)
    light.sun.intensity = 4.7
    light.env.intensity = 1.27
    const rim = new T.DirectionalLight(0xd5e5ff, 2.76)
    rim.position.set(2.86, 1.45, 2.67)
    s.add(rim)
    const light2 = new T.PointLight(0xffb861, 137, 18, 1.93)
    light2.position.set(4.72, 3.91, -3.87)
    s.add(light2)
    const tiles = ground.map.clone(),
      bumps = ground.normalMap.clone()
    tiles.repeat.set(12, 12)
    bumps.repeat.set(12, 12)
    tiles.userData = { generated: true }
    bumps.userData = { generated: true }
    const floor = new T.Mesh(
      new T.PlaneGeometry(80, 80),
      new T.MeshStandardMaterial({
        map: tiles,
        normalMap: bumps,
        normalScale: new T.Vector2(0.274, 0.274),
        roughness: 0.394,
        metalness: 0.11,
        color: 0x8e8d89,
      })
    )
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    s.add(floor)
    const set = new Batch()
    const steel = new T.MeshStandardMaterial({ color: 0x212426, roughness: 0.67, metalness: 0.34 })
    const lightGlass = new T.MeshBasicMaterial({ color: new T.Color(0.38, 0.478, 0.51) })
    const paint = new T.MeshStandardMaterial({ color: 0x8f7949, roughness: 0.74 })
    for (let i = 0; i < 4; i++) {
      set.frame(0, 0, 0, (Math.PI / 2) * i)
      set.box(steel, [0, 6.82, 17], [36, 14, 0.41], 0x888888)
      for (let j = -4; j <= 4; j++) {
        const x = j * 3.802
        set.box(steel, [x, 6.6, 16.24], [0.358, 13.2, 0.55])
        for (let k = 0; k < 4; k++)
          for (let q = 0; q < 3; q++) {
            set.box(lightGlass, [x + 1.01 * (k - 1.5), 4.5 + q * 1.26, 16.58], [0.944, 1.141, 0.04], 0x9ca7b5)
          }
        set.rod(steel, [x, 7.7, 16.23], [x, 12.95, 10.26], 0.144)
      }
      for (let j = -1; j <= 1; j++) set.box(steel, [0, 4.3 + j * 0.169, 16.43], [35, 0.137, 0.218])
      for (let j = -6; j <= 6; j++)
        set.box(paint, [j * 0.697, 0.001, 5.4], [0.348, 0.004, 0.052], 0x9c9382, undefined, false)
    }
    set.finish(s)
    for (const model of models) {
      const tank = new Vehicle(model, this.paint, false)
      tank.object.visible = false
      tank.animate(0, 0, 0, -0.104, 0.029, false)
      tank.object.position.set(0, -0.012, 0)
      this.fleet.set(model.id, tank)
      s.add(tank.object)
    }
    const signal = this.ctl.signal
    const c = this.gl.domElement
    c.addEventListener(
      'pointerdown',
      (e) => {
        this.drag = { x: e.clientX, y: e.clientY }
        this.interacted = true
        c.setPointerCapture(e.pointerId)
      },
      { signal }
    )
    c.addEventListener(
      'pointermove',
      (e) => {
        if (!this.drag) return
        this.theta -= (e.clientX - this.drag.x) * 0.009
        this.phi = clamp(this.phi + (e.clientY - this.drag.y) * 0.005, 0.071, 0.991)
        this.drag = { x: e.clientX, y: e.clientY }
      },
      { signal }
    )
    const up = () => {
      this.drag = undefined
    }
    c.addEventListener('pointerup', up, { signal })
    c.addEventListener('pointercancel', up, { signal })
    c.addEventListener(
      'wheel',
      (e) => {
        this.zoom = clamp(this.zoom + e.deltaY * 0.001, 0.66, 1.33)
      },
      { signal }
    )
    this.show()
    this.tick(performance.now())
  }
  select(id: string) {
    if (id.startsWith('paint-')) this.paint = Number(id.slice(6))
    if (id.startsWith('pick-')) this.current = id.slice(5) as VehicleId
    this.show()
  }
  private show() {
    this.host.innerHTML = garageHTML(this.current, this.paint)
    for (const [name, tank] of this.fleet) {
      tank.setPaint(this.paint)
      tank.object.visible = name === this.current
    }
    this.resize()
  }
  equip() {
    Object.assign(prefs.profile, { vehicle: this.current, paint: this.paint })
    save()
  }
  resize() {
    const w = window.innerWidth,
      h = window.innerHeight
    this.camera.clearViewOffset()
    setSize(this.gl, this.camera, prefs.quality)
    const vertical = w / h < 1
    this.camera.setViewOffset(w, h, vertical ? 0 : -0.139 * w, vertical ? 0.18 * h : 0, w, h)
  }
  private tick = (n: number) => {
    const elapsed = clamp((n - this.stamp) / 1000, 0, 0.07)
    this.stamp = n
    if (!this.interacted) this.theta += elapsed * 0.072
    const a = this.camera.aspect
    const virtualArm = (a < 1 ? Math.max(12, 14.7 / a) : Math.max(11.6, 19.2 / a)) * this.zoom
    // A narrow display needs a wider lens, not a camera behind a hangar wall.
    const arm = Math.min(14.6, virtualArm)
    const fov = T.MathUtils.radToDeg(2 * Math.atan((Math.tan(T.MathUtils.degToRad(17.5)) * virtualArm) / arm))
    if (Math.abs(fov - this.camera.fov) > 0.001) {
      this.camera.fov = fov
      this.camera.updateProjectionMatrix()
    }
    const xz = arm * Math.cos(this.phi)
    const offset = this.current === 'bastion' ? 1.036 : 1
    this.camera.position.set(
      Math.sin(this.theta) * xz * offset,
      1.56 + arm * Math.sin(this.phi) * offset,
      -Math.cos(this.theta) * xz * offset
    )
    this.camera.lookAt(0, 1.58, -1.02)
    this.film.draw(this.scene, this.camera, n * 0.001)
    this.frame = requestAnimationFrame(this.tick)
  }
  dispose() {
    this.disposed = true
    cancelAnimationFrame(this.frame)
    this.ctl.abort()
    this.film.dispose()
    disposeTree(this.scene)
  }
}
