import * as T from 'three'
import { VEHICLES, type VehicleId } from '../../shared/rules.js'
import { clamp } from '../../shared/math.js'
import { canvasTexture, loadVehicle, surface, type Surface } from './assets.js'

export const PAINT_COLORS = ['#686946', '#987c52', '#545f62', '#b7b6a9', '#625e3e']
const vert = /* glsl */ `
uniform vec2 travel;
varying vec3 vLocal;
varying vec3 vAxis;
#ifdef TRACKS
  // A capsule path shared with tools/armor.mjs. The sign of each
  // belt's displacement is independent when pivoting in place.
  vec3 arc(float u) {
    const float a=2.28, r=.568, y=.672;
    float s = mod(u,4.*a+2.*PI*r);
    if (s<2.*a) return vec3(y-r,s-a,0.);
    if (s<2.*a+PI*r) {
      float t = (s-2.*a)/r;
      return vec3(y-r*cos(t),a+r*sin(t),t);
    }
    if(s<4.*a+PI*r) return vec3(y+r,3.*a+PI*r-s,PI);
    float t = PI+(s-4.*a-PI*r)/r;
    return vec3(y-r*cos(t),-a+r*sin(t),t);
  }
#endif
`
const move = /* glsl */ `
  vLocal=position;
  vAxis=normal;
  vec3 moved=position;
  #if defined(TRACKS) || defined(WHEELS)
    float u = position.x<0. ? travel.x : travel.y;
    #ifdef TRACKS
      vec3 a=arc(uv.x), b=arc(uv.x+u);
      float angle=b.z-a.z;
      vec2 from=a.xy, to=b.xy;
    #else
      float angle=u/max(uv.x-.167,.22);
      vec2 from=uv, to=uv;
    #endif
    float c=cos(angle), s=sin(angle);
    mat2 spin=mat2(c,-s,s,c);
    moved.yz=spin*(position.yz-from)+to;
    objectNormal.yz=spin*objectNormal.yz;
  #endif
`

const frag = /* glsl */ `
uniform sampler2D wornTex;
uniform sampler2D metalBump;
uniform vec3 enamel;
uniform float camo;
uniform float burned;
uniform float winter;
varying vec3 vLocal;
varying vec3 vAxis;
vec3 sample3(sampler2D tex, vec3 p, vec3 blend) {
  return texture2D(tex,p.zy).rgb*blend.x
       + texture2D(tex,p.xz).rgb*blend.y
       + texture2D(tex,p.xy).rgb*blend.z;
}
vec3 palette(float i) {
  if (i<1.5) return enamel;
  if (i<2.5) return enamel*1.08+vec3(.031,.026,.021);
  if (i<3.5) return vec3(.011,.01,.009);
  if (i<4.5) return vec3(.034,.032,.031);
  if (i<5.5) return vec3(.075,.068,.057);
  if (i<6.5) return vec3(.215,.207,.186);
  if (i<7.5) return vec3(.024,.083,.09);
  if (i<8.5) return vec3(.86,.68,.36);
  if (i<9.5) return vec3(.67,.64,.539);
  if (i<10.5) return vec3(.175,.133,.079);
  if (i<11.5) return vec3(.064,.047,.033);
  if (i<12.5) return vec3(.215,.129,.056);
  if (i<13.5) return vec3(.39,.02,.007);
  if (i<14.5) return vec3(.276,.208,.116);
  return vec3(.262,.163,.083);
}
`
const finish = /* glsl */ `
  float idx = floor(vColor.r*255.+.5);
  float cavity = vColor.g;
  float rim = vColor.b;
  vec3 base = palette(idx);
  float metalnessFactor = (idx < 2.5 || idx == 5.) ? .39 : (idx==6. ? .8 : .05);
  float roughnessFactor = (idx<2.5 || idx==5.) ? .52 : (idx==6. || idx==7. ? .25 : .8);
  vec3 blend = pow(abs(vAxis),vec3(5.));
  blend /= max(.001,blend.x+blend.y+blend.z);
  vec3 q=vLocal + vec3(1.9,2.2,-.9);
  vec3 p=q*vec3(.54,.46,.54);
  #ifdef SMALL
    vec3 grunge=vec3(.5,.35,.07);
    float noiseVal=.5;
  #else
    vec3 grunge=sample3(wornTex, p,blend);
    float noiseVal=sample3(wornTex, q*1.83,blend).r;
  #endif
  float rust=1.-smoothstep(.22,.42,grunge.r);
  float dirt=clamp((1.42-vLocal.y)*.54+(noiseVal-.5)*3.6+(.44-grunge.r)*1.75,0.,1.);
  float scuff=smoothstep(.46,.62,noiseVal+.19*grunge.g-.09)*rim;
  if(idx<2.5) {
    float moss=sin(q.x*4.+q.z*2.8+sin(q.z*5.5+q.y*2.5)*1.6+grunge.r+.5*q.y);
    base=mix(base,vec3(.041,.064,.04),camo*smoothstep(.01,.14,moss));
    base=mix(base,vec3(.102,.061,.038),camo*smoothstep(.78,.89,-moss));
  }
  if(idx==9.) base=mix(base,enamel,smoothstep(.44,.55,1.-noiseVal+rust*.37)*.75);
  base *= clamp(.26+grunge.r*.9+grunge.g*.58+(noiseVal-.48)*1.36,.35,1.64);
  if(idx<6.5) {
    base=mix(base,vec3(.155,.070,.03),rust*.76);
    base=mix(base,vec3(.32,.29,.245),scuff*.74);
    roughnessFactor=clamp(roughnessFactor+(.46-grunge.r)*1.31-.24*scuff,.23,.94);
  }
  vec3 mud=mix(vec3(.065,.042,.023),vec3(.159,.118,.069),smoothstep(.33,.65,noiseVal));
  base=mix(base,mud,dirt*.91);
  base=mix(base,vec3(.59,.628,.653),winter*smoothstep(.74,1.06,vAxis.y+(noiseVal-.5)*2.)*.59);
  base=mix(base,vec3(.027,.023,.022)*(.38+grunge.r),burned);
  metalnessFactor*=1.-.87*dirt;
  diffuseColor.rgb = base*cavity*mix(1.,cavity,.71);
  if(idx==8.) totalEmissiveRadiance+=vec3(3.2,1.56,.54)*(1.-burned);
  if(idx==13.) totalEmissiveRadiance+=vec3(.74,.051,.008)*(1.-burned);
`

function paintMaterial(part: string, far: boolean, maps: Surface, params: Vehicle['params']) {
  const m = new T.MeshStandardMaterial({ vertexColors: true })
  m.defines = { ...m.defines }
  if (far) m.defines.SMALL = 1
  if (part === 'tracks') m.defines.TRACKS = 1
  if (part === 'wheels') m.defines.WHEELS = 1
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, params, { wornTex: { value: maps.map }, metalBump: { value: maps.normalMap } })
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', vert + '\nvoid main() {')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + move)
      .replace('#include <begin_vertex>', 'vec3 transformed=moved;')
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', frag + '\nvoid main() {')
      .replace('#include <color_fragment>', finish)
      .replace('#include <roughnessmap_fragment>', '')
      .replace('#include <metalnessmap_fragment>', '')
      .replace(
        '#include <normal_fragment_maps>',
        `
        #ifndef SMALL
          vec2 d=(sample3(metalBump,p*1.5,blend).xy-.5)*3.8;
          vec3 grain=vec3(d.x,d.y,-d.y*.6+d.x*.57);
          normal=normalize(normal+grain*(1.12+dirt));
        #endif
      `
      )
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectSpecular *= cavity*cavity;')
  }
  return m
}

export type ModelSet = Awaited<ReturnType<typeof prepareModel>>
export async function prepareModel(id: VehicleId) {
  const [main, far, maps] = await Promise.all([
    loadVehicle(id, false),
    loadVehicle(id, true),
    surface('rusty_metal_03'),
  ])
  return { id, main, far, maps }
}

export class Vehicle {
  readonly object = new T.Group()
  readonly body = new T.Group()
  readonly turret = new T.Group()
  readonly tube = new T.Group()
  readonly shadow: T.Mesh
  readonly params = {
    travel: { value: new T.Vector2() },
    enamel: { value: new T.Color() },
    burned: { value: 0 },
    camo: { value: 0 },
    winter: { value: 0 },
  }
  private meshes: T.Mesh[] = []
  private far = false
  private kick = 0
  constructor(
    readonly model: ModelSet,
    paint: number,
    snow: boolean
  ) {
    this.object.add(this.body)
    this.body.add(this.turret)
    this.turret.add(this.tube)
    const y = model.id === 'vanguard' ? 2.32 : model.id === 'kestrel' ? 2.235 : 2.436
    this.tube.position.y = y
    for (const distant of [false, true]) {
      const src = distant ? model.far : model.main
      for (const node of src.children) {
        if (!(node instanceof T.Mesh)) continue
        const mesh = new T.Mesh(node.geometry, paintMaterial(node.name, distant, model.maps, this.params))
        mesh.name = node.name
        mesh.userData.far = distant
        mesh.visible = !distant
        mesh.castShadow = mesh.receiveShadow = true
        if (mesh.name === 'tube') {
          mesh.position.y = -y
          this.tube.add(mesh)
        } else if (mesh.name === 'turret') this.turret.add(mesh)
        else this.body.add(mesh)
        this.meshes.push(mesh)
      }
    }
    const ao = canvasTexture(128, 128, (c) => {
      c.filter = 'blur(9px)'
      c.fillStyle = 'black'
      c.fillRect(19, 18, 90, 92)
    })
    this.shadow = new T.Mesh(
      new T.PlaneGeometry(5, 7.7),
      new T.MeshBasicMaterial({
        map: ao,
        transparent: true,
        opacity: 0.79,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    )
    this.shadow.rotation.x = -Math.PI / 2
    this.shadow.position.y = 0.065
    this.object.add(this.shadow)
    this.object.scale.setScalar(VEHICLES[model.id].scale)
    this.setPaint(paint)
    this.params.winter.value = snow ? 1 : 0
  }

  setPaint(value: number) {
    this.params.enamel.value.set(PAINT_COLORS[value] ?? PAINT_COLORS[0])
    this.params.camo.value = value === 4 ? 1 : 0
  }

  distance(d: number) {
    const far = d > (this.far ? 31 : 37)
    if (far === this.far) return
    for (const m of this.meshes) m.visible = m.userData.far === far
    this.far = far
  }
  fire() {
    this.kick = 1
  }
  animate(dt: number, speed: number, steer: number, aim: number, slope: number, wreck: boolean) {
    this.params.burned.value = wreck ? 1 : 0
    this.params.travel.value.x += ((speed + steer * 1.39) * dt) / this.object.scale.x
    this.params.travel.value.y += ((speed - steer * 1.39) * dt) / this.object.scale.x
    this.turret.rotation.y = -aim
    this.tube.rotation.x = wreck ? -0.18 : Math.atan(slope)
    this.tube.position.z = this.kick * 0.33
    this.body.rotation.x = -0.026 * this.kick
    this.turret.rotation.z = wreck ? -0.076 : 0
    this.turret.position.y = wreck ? 0.085 : 0
    this.kick = clamp(this.kick - dt * 3.4)
  }
}
