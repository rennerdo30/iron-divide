import * as T from 'three'
import { clamp, dist2, random, TAU, type Vec3 } from '../../shared/math.js'
import { type Field } from '../../shared/maps.js'
import { VEHICLES, type GameEvent, type Player, type Shot } from '../../shared/rules.js'
import { canvasTexture } from './assets.js'
import { Debris } from './debris.js'

const vertex = /* glsl */ `
attribute vec4 sizeKind;
attribute vec3 origin;
attribute vec4 tint;
varying vec2 vUv;
varying vec4 vTint;
varying float kind;
uniform vec3 fogColor;
uniform float density;
void main(){
  float a=sizeKind.z;
  mat2 spin=mat2(cos(a),sin(a),-sin(a),cos(a));
  vec4 p=viewMatrix*vec4(origin,1.);
  p.xy+=spin*(position.xy*sizeKind.xy);
  vUv=uv;
  kind=sizeKind.w;
  vTint=tint;
  float haze=exp(-p.z*p.z*density*density*.77);
  vTint.rgb=mix(fogColor,tint.rgb,haze);
  if(kind>0.5) vTint.a*=haze;
  if(kind<.5) vTint.a*=smoothstep(.39,3.,-p.z);
  gl_Position=projectionMatrix*p;
}`
const fragment = /* glsl */ `
varying vec2 vUv;
varying vec4 vTint;
varying float kind;
uniform sampler2D plume;
void main(){
  vec4 density=texture2D(plume,vUv);
  vec4 c=vTint;
  vec2 q=vUv-.5;
  if(kind<.5) {
    c.rgb*=.29+density.r*1.68;
    c.a*=density.a;
  } else if(kind<1.5) {
    float temperature=density.g*(.57+1.16*density.b);
    c.rgb=mix(vec3(2.19,.21,.009),vec3(4.42,2.15,.27),smoothstep(.18,.82,temperature))*c.rgb;
    c.a*=density.a*min(1.,temperature*1.81);
  } else {
    float center=clamp(1.-length(q)*2.,0.,1.);
    c.a*=kind>2.5 ? smoothstep(.09,.6,center) : pow(center,3.5);
  }
  if(c.a<.005)discard;
  gl_FragColor=c;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

class Billboards {
  readonly object: T.Mesh<T.InstancedBufferGeometry, T.ShaderMaterial>
  private centers: T.InstancedBufferAttribute
  private tints: T.InstancedBufferAttribute
  private sizes: T.InstancedBufferAttribute
  private count = 0
  constructor(
    private capacity: number,
    smoke: T.Texture,
    additive: boolean,
    scene: T.Scene
  ) {
    const g = new T.InstancedBufferGeometry(),
      p = new T.PlaneGeometry()
    g.setIndex(p.index)
    g.setAttribute('position', p.attributes.position)
    g.setAttribute('uv', p.attributes.uv)
    const make = (name: string, n: number) => {
      const attribute = new T.InstancedBufferAttribute(new Float32Array(n * capacity), n)
      g.setAttribute(name, attribute)
      return attribute.setUsage(T.DynamicDrawUsage)
    }
    this.centers = make('origin', 3)
    this.tints = make('tint', 4)
    this.sizes = make('sizeKind', 4)
    const fog = scene.fog as T.FogExp2
    const m = new T.ShaderMaterial({
      vertexShader: vertex,
      fragmentShader: fragment,
      transparent: true,
      depthWrite: false,
      blending: additive ? T.AdditiveBlending : T.NormalBlending,
      uniforms: { plume: { value: smoke }, fogColor: { value: fog.color }, density: { value: fog.density } },
    })
    this.object = new T.Mesh(g, m)
    this.object.frustumCulled = false
    this.object.renderOrder = additive ? 9 : 8
    scene.add(this.object)
    g.instanceCount = 0
  }
  add(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    angle: number,
    kind: number,
    r: number,
    g: number,
    b: number,
    opacity: number
  ) {
    if (this.count >= this.capacity || opacity < 0.003) return
    const i = this.count++
    this.centers.setXYZ(i, x, y, z)
    this.sizes.setXYZW(i, w, h, angle, kind)
    this.tints.setXYZW(i, r, g, b, opacity)
  }
  finish() {
    this.object.geometry.instanceCount = this.count
    this.centers.needsUpdate = this.sizes.needsUpdate = this.tints.needsUpdate = true
    this.count = 0
  }
}

class Marks {
  private cursor = 0
  private marks: T.InstancedMesh
  private obj = new T.Object3D()
  constructor(
    scene: T.Scene,
    private field: Field
  ) {
    const map = canvasTexture(128, 128, (ctx) => {
      ctx.fillStyle = 'rgba(26,21,17,.44)'
      ctx.fillRect(7, 0, 114, 128)
      for (let i = 0; i < 5; i++) {
        ctx.fillStyle = 'rgba(25,21,19,.75)'
        ctx.fillRect(5, i * 25.6 + 3, 118, 10)
      }
      ctx.globalCompositeOperation = 'destination-out'
      const rnd = random(83959)
      for (let i = 0; i < 1700; i++) {
        ctx.globalAlpha = rnd()
        ctx.fillRect(rnd() * 128, rnd() * 128, rnd() * 5, rnd() * 4)
      }
    })
    const material = new T.MeshBasicMaterial({
      map,
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })
    this.marks = new T.InstancedMesh(new T.PlaneGeometry(0.762, 1.1).rotateX(-Math.PI / 2), material, 1640)
    this.marks.frustumCulled = false
    this.marks.count = 0
    this.marks.renderOrder = 1
    scene.add(this.marks)
  }
  stamp(x: number, z: number, yaw: number, scale: number) {
    const { obj, field: f } = this
    const y = f.y(x, z)
    const up = new T.Vector3(f.y(x - 0.5, z) - f.y(x + 0.5, z), 1, f.y(x, z - 0.5) - f.y(x, z + 0.5)).normalize()
    obj.position.set(x, y + 0.043, z)
    obj.quaternion.setFromUnitVectors(T.Object3D.DEFAULT_UP, up)
    obj.rotateY(-yaw)
    obj.scale.setScalar(scale)
    obj.updateMatrix()
    this.marks.setMatrixAt(this.cursor, obj.matrix)
    this.cursor = (this.cursor + 1) % 1640
    this.marks.count = Math.min(this.marks.count + 1, 1640)
    this.marks.instanceMatrix.needsUpdate = true
  }
}

type Mote = Vec3 & {
  vx: number
  vy: number
  vz: number
  age: number
  life: number
  size: number
  angle: number
  kind: number
}
type Flash = { light: T.PointLight; t: number; peak: number }
export class Effects {
  private clouds: Billboards
  private glow: Billboards
  private lights: Flash[] = []
  private snow?: T.Points
  private atlas: T.Texture
  private terrainMarks: Marks
  private debris: Debris
  private last = new Map<number, { distance: number; dust: number }>()
  private motes: Mote[] = []
  private rnd = random(28412)
  private distant: Vec3[] = []
  private autumn: boolean

  constructor(
    scene: T.Scene,
    private field: Field,
    private fires: Vec3[],
    private low: boolean
  ) {
    this.atlas = new T.TextureLoader().load('/world/plume.png')
    this.atlas.userData.generated = true
    this.clouds = new Billboards(1450, this.atlas, false, scene)
    this.glow = new Billboards(1900, this.atlas, true, scene)
    this.terrainMarks = new Marks(scene, field)
    this.debris = new Debris(scene, field, low)
    this.autumn = field.id === 'bocage'
    for (let i = 0; i < 12; i++) {
      const a = (TAU * i) / 12 + this.rnd() * 0.38,
        x = 157 * Math.sin(a),
        z = 157 * Math.cos(a)
      this.distant.push({ x, z, y: field.y(x, z) })
    }
    if (!this.autumn) {
      const points = new Float32Array((low ? 770 : 2550) * 3)
      for (let i = 0; i < points.length; i++) points[i] = this.rnd() * 58 - 29
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.BufferAttribute(points, 3))
      const snowTex = canvasTexture(32, 32, (c) => {
        const fill = c.createRadialGradient(16, 16, 0, 16, 16, 16)
        fill.addColorStop(0, 'white')
        fill.addColorStop(1, '#ffffff00')
        c.fillStyle = fill
        c.fillRect(0, 0, 32, 32)
      })
      this.snow = new T.Points(
        g,
        new T.PointsMaterial({ map: snowTex, depthWrite: false, size: 0.105, transparent: true, opacity: 0.754 })
      )
      this.snow.frustumCulled = false
      this.snow.renderOrder = 10
      scene.add(this.snow)
    }
    if (!low)
      for (let i = 0; i < 2; i++) {
        const light = new T.PointLight(0xffa556, 0, 17, 1.59)
        this.lights.push({ light, t: 0, peak: 0 })
        scene.add(light)
      }
  }
  dispose() {
    this.atlas.dispose()
  }

  private add(p: Vec3, kind: number, size: number, life: number, push: number, bias = 0) {
    const rnd = this.rnd
    if (this.motes.length > 1330) return
    this.motes.push({
      x: p.x,
      y: p.y,
      z: p.z,
      kind,
      size,
      life,
      age: 0,
      angle: rnd() * TAU,
      vx: (rnd() - 0.5) * push,
      vy: rnd() * 0.66 * push + bias,
      vz: (rnd() - 0.5) * push,
    })
  }

  event(e: GameEvent, cam: T.Camera) {
    this.debris.event(e, cam)
    if (e.k === 'crush' && dist2(e.p, cam.position) < 62 ** 2) {
      for (let i = 0; i < (e.large ? 8 : 4); i++)
        this.add(e.p, 4, 1.25 + this.rnd(), 0.68 + this.rnd() * 0.62, 4, 0.35)
    }
    if (e.k !== 'fire' && e.k !== 'hit') return
    const { p } = e,
      huge = e.k === 'hit' && e.kill,
      muzzle = e.k === 'fire'
    const rnd = this.rnd
    const size = huge ? 2.64 : muzzle ? 1.41 : 1
    const far = dist2(p, cam.position) > 90 * 90
    for (let i = 0; i < (far || this.low ? 4 : 9); i++) {
      this.add(p, 1, (1.6 + rnd() * 2.76) * size, (0.117 + rnd() * 0.275) * size, 8.5 * size)
      this.add(p, 0, (2.23 + rnd() * 1.81) * size, (0.78 + rnd() * 1.37) * size, 5 * size, 0.6)
    }
    for (let i = 0; i < (far || this.low ? 6 : 31); i++)
      this.add(p, 3, 0.047 + rnd() * 0.119, 0.364 + rnd() * 0.667, 25 * size, 2)
    this.add(p, 2, 13 * size, 0.213 * size, 1)
    if (!far && this.lights.length) {
      const flash = this.lights[0].t < this.lights[1].t ? this.lights[0] : this.lights[1]
      flash.light.position.set(p.x, p.y + 1, p.z)
      flash.peak = 183 * size
      flash.t = 0.285 * size
    }
  }

  private column(p: Vec3, t: number, seed: number, scale: number, far = false) {
    const smoke = this.clouds,
      glow = this.glow,
      n = far || this.low ? 18 : 38
    const offset = seed * 8.13
    for (let i = n - 1; i >= 0; i--) {
      const u = (i / n + t * (far ? 0.047 : 0.072) + offset) % 1
      const angle = i * 1.392 + offset
      const side = Math.sin(angle * 4.1) * 1.91 + Math.sin(u * 9 + offset)
      const height = (far ? 41 : 26) * u
      const x = p.x + (side * (u + 0.45) + u * u * 16.7) * scale
      const y = p.y + (1 + height) * scale
      const z = p.z + (Math.sin(u * 11 + angle) * (2 + u * 5) + u * 6) * scale
      const w = (4.35 + u * 15 + 1.6 * Math.sin(3 * angle)) * scale
      const lit = 0.042 + u * 0.085
      const opacity = (1 - u * u) * 0.563
      smoke.add(x, y, z, w, w, angle * 0.84 + u * 1.84, 0, lit * 1.06, lit, lit * 0.94, opacity)
    }
    if (far) return
    for (let i = 0; i < (this.low ? 9 : 26); i++) {
      const a = i * 3.783 + offset
      const u = (i * 0.469 + t * (0.93 + 0.38 * Math.sin(a))) % 1
      const x = p.x + scale * (Math.sin(a) * 1.95 + u * 0.69)
      const z = p.z + scale * (Math.cos(a) * 1.76)
      const y = p.y + scale * (0.37 + u * 4.86)
      const w = (2.111 + Math.sin(a * 7)) * scale
      glow.add(x, y, z, w, w * (1.43 + u), 0.27 * Math.sin(a + u * 5), 1, 1, 0.731, 0.386, Math.pow(1 - u, 1.74))
      glow.add(x + 0.78, y + u * 5, z, 0.053, 0.132, 0.18, 3, 3, 0.69, 0.149, (1 - u) * 0.83)
    }
    glow.add(
      p.x,
      p.y + 1.74 * scale,
      p.z,
      12 * scale,
      10 * scale,
      0,
      2,
      2,
      0.57,
      0.095,
      0.59 + 0.08 * Math.sin(17 * t + seed)
    )
  }

  private vehicle(p: Player, dt: number, t: number, cam: T.Camera) {
    if (dist2(p, cam.position) > 132 ** 2) return
    const scale = VEHICLES[p.vehicle].scale
    const y = this.field.y(p.x, p.z)
    if (p.dead) {
      this.column({ x: p.x, y: y + 1.84, z: p.z }, t, p.id, 0.72)
      return
    }
    if (!this.last.has(p.id)) this.last.set(p.id, { distance: 1, dust: 0 })
    const last = this.last.get(p.id)!
    last.distance += Math.abs(p.speed) * dt
    last.dust -= dt
    const co = Math.cos(p.yaw),
      si = Math.sin(p.yaw)
    const d = dist2(p, cam.position)
    if (d < 65 * 65 && last.distance > 0.793 * scale) {
      last.distance = 0
      for (const s of [-1, 1])
        this.terrainMarks.stamp(
          p.x + scale * (s * 1.39 * co - si * 2.21),
          p.z + scale * (s * 1.39 * si + co * 2.21),
          p.yaw,
          scale
        )
    }
    if (last.dust <= 0) {
      last.dust = 0.059 + this.rnd() * 0.033
      const backward = Math.sign(p.speed) * 2.55
      if (Math.abs(p.speed) > 2 && d < 82 ** 2) {
        for (const s of [-1, 1]) {
          const x = p.x + scale * (s * 1.39 * co - si * backward),
            z = p.z + scale * (s * 1.39 * si + co * backward)
          this.add({ x, z, y: y + 0.22 }, 4, 1.11 + this.rnd() * 0.612, 0.645 + this.rnd() * 0.47, 2.2)
        }
      }
      if (p.hp < VEHICLES[p.vehicle].hp * 0.4 || this.rnd() < 0.29) {
        const damaged = p.hp < VEHICLES[p.vehicle].hp * 0.4
        const point = { x: p.x - 2.51 * scale * si, y: y + (damaged ? 2.12 : 1.28), z: p.z + 2.51 * scale * co }
        this.add(point, 0, damaged ? 2.08 : 0.68, damaged ? 2.106 : 0.83, 1, damaged ? 2.77 : 0.647)
      }
    }
  }

  private tracer(s: Shot) {
    for (let k = 0; k < 6; k++) {
      const r = 0.339 - k * 0.048
      this.glow.add(
        s.x - s.vx * k * 0.0042,
        s.y - s.vy * k * 0.0042,
        s.z - s.vz * k * 0.0042,
        r,
        r,
        0,
        3,
        6,
        2.52,
        0.678,
        1 - k * 0.125
      )
    }
    this.glow.add(s.x, s.y, s.z, 2.92, 2.92, 0, 2, 2.48, 0.947, 0.25, 0.71)
  }

  update(t: number, dt: number, cam: T.Camera, players: Player[], shots: Shot[]) {
    this.debris.update(dt)
    this.distant.forEach((p, i) => this.column(p, t, i + 1, 1.22, true))
    this.fires.forEach((p, i) => this.column(p, t, i + 1, 0.95 + Math.sin(i) * 0.16))
    for (const p of players) this.vehicle(p, dt, t, cam)
    for (const s of shots) this.tracer(s)
    for (const f of this.lights) {
      f.t = Math.max(0, f.t - dt)
      f.light.intensity = f.peak * clamp(f.t / 0.26) ** 1.72
    }
    for (let i = this.motes.length - 1; i >= 0; i--) {
      const p = this.motes[i]
      p.age += dt
      if (p.age >= p.life) {
        this.motes[i] = this.motes[this.motes.length - 1]
        this.motes.pop()
        continue
      }
      const u = p.age / p.life
      const fade = 1 - u
      p.x += p.vx * dt
      p.y += p.vy * dt
      p.z += p.vz * dt
      if (p.kind === 3) {
        p.vy -= 23 * dt
        this.glow.add(p.x, p.y, p.z, p.size * 0.59, p.size * 2.78, p.angle, 3, 3.84, 1.271, 0.165, fade)
      } else {
        const drag = Math.exp(-dt * 1.686)
        p.vx *= drag
        p.vz *= drag
        p.vy = p.vy * drag + dt * 1.49
        const w = p.size * (0.42 + 1.626 * u)
        if (p.kind === 0)
          this.clouds.add(p.x, p.y, p.z, w, w, p.angle + u, 0, 0.194, 0.173, 0.144, 0.639 * fade * fade)
        if (p.kind === 1) this.glow.add(p.x, p.y, p.z, w, w, p.angle + u, 1, 1, 0.748, 0.512, fade)
        if (p.kind === 2) this.glow.add(p.x, p.y, p.z, p.size, p.size, 0, 2, 3.67, 1.28, 0.36, fade * fade)
        if (p.kind === 4) {
          const r = this.autumn ? 0.397 : 0.69
          this.clouds.add(p.x, p.y, p.z, w * 1.29, w, p.angle + u, 0, r, r * 0.867, r * 0.734, 0.314 * fade ** 2)
        }
      }
    }
    this.glow.finish()
    this.clouds.finish()
    if (this.snow) {
      this.snow.position.copy(cam.position)
      const a = this.snow.geometry.attributes.position as T.BufferAttribute
      for (let i = 0; i < a.count; i++) {
        a.setX(i, ((a.getX(i) + 29 + dt * 1.46) % 58) - 29)
        a.setY(i, ((a.getY(i) + 87 - dt * (1.65 + (i % 4) * 0.536)) % 58) - 29)
      }
      a.needsUpdate = true
    }
  }
}
