import * as T from 'three'
import { clearance, type Field } from '../../shared/maps.js'
import { smooth } from '../../shared/math.js'
import { surface } from './assets.js'

const ground = /* glsl */ `
  vec2 p=vMapUv;
  vec2 a=p*.1931, b=p*.267, c=p*.296;
  vec3 turf=texture2D(map,a).rgb;
  vec3 lane=texture2D(road,b).rgb;
  vec3 earth=texture2D(mud,c).rgb;
  vec3 fine=texture2D(mud,p*.69).rgb;
  float region=texture2D(mud,p*.0128).g*7.3-.59;
  float wet=texture2D(mud,p*.0428).r*7.8-.76;
  float breakup=(fine.r-.10)*4.2+wet*.29+region*.28;
  float path=smoothstep(.1,.86,vColor.r+breakup*.56);
  float paved=min(path,smoothstep(.19,.77,vColor.g+breakup*.34));
  float scrub=clamp(.09+region*.19+breakup*.28,0.,.75);
  vec3 under=earth*(.72+fine.r*2.06);
  float puddle=smoothstep(.34,.42,wet+.21*region-.24*breakup)*path;
  #ifdef SNOW
    turf*=1.35;
    path*=.74;
    paved*=.54;
    scrub*=.26;
    puddle*=.34;
  #else
    turf*=vec3(.87,1.17,.73);
    path=max(path,.19*scrub);
  #endif
  vec3 field=mix(turf,earth,scrub);
  vec3 base=mix(field,under,path);
  base=mix(base,lane*vec3(.73,.78,.79),paved*.89);
  base=mix(base,vec3(.04,.033,.026),puddle*.84);
  diffuseColor.rgb=base*clamp(.96+region*.64,.52,1.32)*vColor.b;
  float roughnessFactor=mix(.91-.27*path,.15,puddle);
  float metalnessFactor=.026+path*.059+puddle*.18;
`
const normals = /* glsl */ `
  vec3 normalTurf=texture2D(normalMap,a).xyz;
  vec3 normalEarth=texture2D(mudNormal,c).xyz;
  vec3 normalPath=texture2D(roadNormal,b).xyz;
  vec3 groundNormal=mix(mix(normalTurf,normalEarth,max(scrub,path)),normalPath,paved*.85)*2.-1.;
  groundNormal.xy*=mix(.88,.066,puddle);
  normal=normalize(tbn*groundNormal);
`

export async function terrain(field: Field) {
  const snow = field.id === 'winter'
  const [grass, mud, road] = await Promise.all([
    surface(snow ? 'snow_02' : 'grass_ground'),
    surface('brown_mud'),
    surface('cobblestone_05'),
  ])
  const m = new T.MeshStandardMaterial({ ...grass, vertexColors: true })
  if (snow) m.defines = { ...m.defines, SNOW: 1 }
  m.onBeforeCompile = (gl) => {
    Object.assign(gl.uniforms, {
      road: { value: road.map },
      mud: { value: mud.map },
      mudNormal: { value: mud.normalMap },
      roadNormal: { value: road.normalMap },
    })
    gl.fragmentShader = gl.fragmentShader
      .replace(
        'void main() {',
        `
      uniform sampler2D road, mud, mudNormal, roadNormal;
      void main() {
    `
      )
      .replace('#include <map_fragment>', ground)
      .replace('#include <color_fragment>', '')
      .replace('#include <roughnessmap_fragment>', '')
      .replace('#include <metalnessmap_fragment>', '')
      .replace('#include <normal_fragment_maps>', normals)
  }
  const g = new T.PlaneGeometry(340, 340, 340, 340).rotateX(-Math.PI / 2)
  const { position, uv } = g.attributes
  const color = new Float32Array(position.count * 3)
  const extend = (x: number) => x + Math.sign(x) * 0.25 * Math.max(0, Math.abs(x) - 141) ** 2
  for (let i = 0; i < position.count; i++) {
    const x = extend(position.getX(i)),
      z = extend(position.getZ(i))
    position.setXYZ(i, x, field.y(x, z), z)
    uv.setXY(i, x, -z)
    let lane = field.roadDistance(x, z)
    let paving = field.roadDistance(x, z, true)
    const square = Math.max(Math.abs(x), Math.abs(z)) - 11
    lane = Math.min(lane, square)
    if (!snow) paving = Math.min(paving, square, Math.hypot(x, z) - 13)
    let shade = 1
    for (const obj of field.near(x, z)) {
      const d = clearance(x, z, obj)
      const tree = obj.kind === 'oak' || obj.kind === 'pine' || obj.kind === 'dead'
      const dark = tree ? 0.4 + 0.6 * smooth(-0.16, 4.8, d) : 0.39 + 0.61 * smooth(-0.14, 2.42, d)
      shade = Math.min(shade, dark)
      if (!tree && obj.kind !== 'rock') lane = Math.min(lane, d - 1.23)
    }
    color[i * 3] = 1 - smooth(-1.75, 2.64, lane)
    color[i * 3 + 1] = 1 - smooth(-0.85, 1.62, paving)
    color[i * 3 + 2] = shade
  }
  g.setAttribute('color', new T.BufferAttribute(color, 3))
  g.computeVertexNormals()
  const mesh = new T.Mesh(g, m)
  mesh.receiveShadow = true
  mesh.name = 'Ground'
  return mesh
}
