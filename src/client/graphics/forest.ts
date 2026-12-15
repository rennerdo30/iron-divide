import * as T from 'three'
import type { Field } from '../../shared/maps.js'
import { random, TAU } from '../../shared/math.js'
import { surface, texture } from './assets.js'
import { Batch, type XYZ } from './geometry.js'
import { meadow } from './meadow.js'

class Foliage {
  pos: number[] = []
  uv: number[] = []
  colors: number[] = []
  indices: number[] = []
  card(
    id: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    yaw: number,
    slope: number,
    tint: T.Color
  ) {
    const i = this.pos.length / 3
    const dx = Math.cos(yaw) * w * 0.5,
      dz = Math.sin(yaw) * w * 0.5
    const lx = Math.sin(yaw) * h * Math.sin(slope),
      lz = -Math.cos(yaw) * h * Math.sin(slope)
    const top = y + h * Math.cos(slope)
    this.pos.push(
      x - dx,
      y,
      z - dz,
      x + dx,
      y,
      z + dz,
      x + dx + lx,
      top,
      z + dz + lz,
      x - dx + lx,
      top,
      z - dz + lz
    )
    const u = id % 2 === 0 ? 0.004 : 0.507,
      v = id >= 2 ? 0.032 : 0.506
    this.uv.push(u, v, u + 0.484, v, u + 0.484, v + 0.472, u, v + 0.472)
    for (const c of [0.43, 0.45, 1.2, 1.08]) this.colors.push(tint.r * c, tint.g * c, tint.b * c)
    this.indices.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  mesh(mat: T.Material, shadow: boolean) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    g.setIndex(this.indices)
    g.computeVertexNormals()
    const mesh = new T.Mesh(g, mat)
    mesh.castShadow = shadow
    mesh.receiveShadow = true
    return mesh
  }
}

// Cut a tapered opening in branches between the camera and the vehicle.
// Beyond the vehicle the foliage stays opaque, even when zoomed.
const clearView = /* glsl */ `
  if(vViewPosition.z<chase+2.8){
    float z=max(.01,vViewPosition.z);
    float radius=length(vViewPosition.xy/z-vec2(0.,.14));
    float edge=smoothstep(.26,.66,radius);
    float behind=smoothstep(chase-.7,chase+2.8,z);
    float alpha=smoothstep(.46,2.43,z)*max(behind,edge);
    float threshold=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));
    if(alpha<=threshold)discard;
  }
`
function leafMat(map: T.Texture, time: { value: number }, snow: boolean, grass: boolean, chase: { value: number }) {
  const mat = new T.MeshLambertMaterial({ map, alphaTest: 0.405, side: T.DoubleSide, vertexColors: true })
  mat.customProgramCacheKey = () => 'leaf' + snow + grass
  mat.onBeforeCompile = (gl) => {
    gl.uniforms.time = time
    gl.uniforms.chase = chase
    gl.fragmentShader = 'uniform float chase;\n' + gl.fragmentShader
    gl.vertexShader =
      'uniform float time;\n' +
      gl.vertexShader.replace(
        '#include <begin_vertex>',
        `
      vec3 transformed=position;
      float gust=sin(position.x*.93+position.z*.83+time*1.54)+.49*cos(time*2.61+position.z*3.);
      transformed.x+=gust*${grass ? '.069' : '.086'}*fract(uv.y*2.);
      ${grass ? 'transformed.y-=smoothstep(35.,62.,distance(position,cameraPosition))*1.31;' : ''}
    `
      )
    gl.fragmentShader = gl.fragmentShader
      .replace(
        '#include <alphatest_fragment>',
        `
      ${grass ? 'vec2 tile=fract(vMapUv*2.); float edge=abs(tile.x-.5); diffuseColor.a*=smoothstep(.025,.21,tile.y)*(1.-smoothstep(.14,.476,edge+.13*tile.y));' : ''}
      #include <alphatest_fragment>
      ${grass ? '' : clearView}
    `
      )
      .replace(
        '#include <normal_fragment_begin>',
        `
      #include <normal_fragment_begin>
      vec3 worldUp=(viewMatrix*vec4(0.,1.,0.,0.)).xyz;
      normal=normalize(worldUp+normal*.64);
    `
      )
      .replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      ${snow ? 'diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.52,.56,.59),smoothstep(.055,.221,diffuseColor.g)*.86);' : ''}
      diffuseColor.rgb *= ${grass ? '.94' : '1.09'};
    `
      )
  }
  return mat
}

export async function forest(field: Field, time: { value: number }, low: boolean) {
  const snow = field.id === 'winter',
    rnd = random(field.seed + 6)
  const group = new T.Group()
  const chase = { value: 0 }
  const [bark, atlas] = await Promise.all([surface('bark_willow'), texture('foliage')])
  const branches = new Batch(106)
  const wood = new T.MeshLambertMaterial({ map: bark.map })
  wood.onBeforeCompile = (gl) => {
    gl.uniforms.chase = chase
    gl.fragmentShader =
      'uniform float chase;\n' +
      gl.fragmentShader.replace('#include <map_fragment>', clearView + '\n#include <map_fragment>')
  }
  const trunk = new T.CylinderGeometry(0.29, 0.57, 1, 7)
  const twig = new T.CylinderGeometry(0.051, 0.54, 1, 5)
  const leaves = new Foliage()
  const tint = new T.Color()
  const branch = (a: XYZ, b: XYZ, r: number, taper = true, shade = 0xb5a795) =>
    branches.rod(wood, a, b, r, shade, r > 0.076, taper ? twig : trunk)
  const leafColor = (scale: number) => tint.set(0xebe1ba).multiplyScalar(scale)
  function oak(x: number, y: number, z: number, h: number, bare: boolean, distant: boolean) {
    const lean = (rnd() - 0.5) * h * 0.16
    const mid: XYZ = [x + lean * 0.5, y + 0.36 * h, z]
    const top: XYZ = [x + lean, y + 0.8 * h, z + lean]
    branch([x, y - 0.4, z], mid, h * 0.043, false)
    branch(mid, top, h * 0.032, true)
    if (!distant)
      for (let k = 0; k < 4; k++) {
        const a = TAU * k * 0.25 + lean
        branch([x, y + 0.78, z], [x + Math.cos(a) * 1.16, y - 0.28, z + Math.sin(a) * 1.16], 0.216)
      }
    const count = distant ? 5 : bare ? 10 : 11
    for (let k = 0; k < count; k++) {
      const t = k / count
      const a = k * 2.4 + lean * 4,
        reach = (0.3 + rnd() * 0.11) * (1 - 0.62 * t)
      const dx = Math.cos(a) * reach * h,
        dz = Math.sin(a) * reach * h
      const base: XYZ = [x + (t + 1) * lean * 0.45, y + (0.23 + 0.43 * t) * h, z + lean * t]
      const elbow: XYZ = [base[0] + dx * 0.48, base[1] + 0.083 * h, base[2] + dz * 0.42]
      const tip: XYZ = [base[0] + dx, base[1] + (0.16 + rnd() * 0.18) * h, base[2] + dz]
      const r = h * 0.018 * (1 - 0.55 * t)
      branch(base, elbow, r, false)
      branch(elbow, tip, r * 0.68)
      if (!distant)
        for (let j = 0; j < (bare ? 4 : 2); j++) {
          const th = a + (rnd() - 0.5) * 2.65
          const first: XYZ = [
            elbow[0] + 0.31 * (tip[0] - elbow[0]),
            elbow[1] + 0.38 * (tip[1] - elbow[1]),
            elbow[2] + 0.35 * (tip[2] - elbow[2]),
          ]
          const end: XYZ = [
            first[0] + h * 0.16 * Math.cos(th),
            first[1] + h * (0.11 + 0.108 * rnd()),
            first[2] + h * 0.16 * Math.sin(th),
          ]
          branch(first, end, r * 0.42)
          if (bare) branch(end, [end[0] + (rnd() - 0.5) * 1.8, end[1] + rnd() * 1.64, end[2] + rnd() - 0.5], 0.027)
        }
      if (!bare) {
        const w = h * (distant ? 0.73 : 0.37 + 0.21 * rnd())
        for (let j = 0; j < (distant ? 2 : 4); j++) {
          const offset = (rnd() - 0.5) * h * 0.12
          const tint = leafColor(0.58 + 0.29 * rnd() + t * 0.45)
          leaves.card(
            0,
            tip[0] + offset,
            tip[1] - w * 0.43,
            tip[2] + offset,
            w * 1.21,
            w,
            a + j * 1.52,
            (rnd() - 0.5) * 1.24,
            tint
          )
        }
      }
    }
  }
  function pine(x: number, y: number, z: number, h: number, distant: boolean) {
    branch([x, y - 0.4, z], [x + 0.17, y + h, z], 0.029 * h)
    const n = distant ? 6 : 12
    for (let j = 0; j < n; j++) {
      const t = j / n
      const w = (0.047 + 0.41 * (1 - t)) * h
      const a = rnd() * TAU
      const base = y + (t * 0.77 + 0.085) * h
      const boughs = distant ? 3 : 5
      for (let k = 0; k < boughs; k++) {
        const angle = a + (k * TAU) / boughs
        const rx = -Math.sin(angle),
          rz = Math.cos(angle)
        const depth = w * (distant ? 0.14 : 0.35)
        const height = 0.148 * h + depth * 0.61
        const px = x + rx * depth,
          pz = z + rz * depth
        leaves.card(
          1,
          px,
          base,
          pz,
          w * (distant ? 1.03 : 0.77),
          height,
          angle,
          0.36 + 0.27 * rnd(),
          tint.set(snow ? 0xd9e4ed : 0xdbd2a7).multiplyScalar(0.86 + 0.5 * t + 0.66 * rnd())
        )
        if (k % 2 === 0 && !distant)
          branch([x + 0.17 * t, base + height * 0.6, z], [px, base + height * 0.28, pz], 0.038)
      }
    }
  }
  for (const b of field.blocks) {
    const distant = Math.max(Math.abs(b.x), Math.abs(b.z)) > 145
    if (b.kind === 'pine') pine(b.x, b.y, b.z, b.h, distant)
    if (b.kind === 'oak' || b.kind === 'dead') oak(b.x, b.y, b.z, b.h, b.kind === 'dead', distant)
  }
  for (let i = 0; i < 330; i++) {
    const a = rnd() * TAU,
      r = (148 + rnd() * 45) / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)))
    const x = Math.sin(a) * r,
      z = Math.cos(a) * r,
      y = field.y(x, z),
      h = 6 + rnd() * 14
    if (snow || rnd() < 0.29) pine(x, y, z, h, true)
    else oak(x, y, z, h, false, true)
  }
  // Irregular hedgerows grow along the farm paths, with breaks near intersections.
  for (let i = 0; i < 125; i++) {
    const x = (rnd() - 0.5) * 266,
      z = (rnd() - 0.5) * 266
    const angle = rnd() * TAU
    for (let j = 0; j < 2 + rnd() * 11; j++) {
      const px = x + j * Math.cos(angle) * 1.31,
        pz = z + j * Math.sin(angle) * 1.31
      if (field.roadDistance(px, pz) < 2 || field.blocked(px, pz, 0.5)) continue
      const y = field.y(px, pz),
        w = 1.3 + rnd() * 2,
        h = 0.86 + rnd() * 1.29
      for (let k = 0; k < 4; k++) {
        leaves.card(
          3,
          px,
          y - 0.14,
          pz,
          w,
          h * (0.84 + rnd() * 0.32),
          angle + k * 0.85,
          0.44 * (rnd() - 0.5),
          leafColor(0.92 + rnd() * 0.6)
        )
      }
    }
  }
  branches.finish(group)
  group.add(leaves.mesh(leafMat(atlas, time, snow, false, chase), !low))
  const patches = new Map<number, Foliage>()
  const grass = leafMat(atlas, time, snow, true, chase)
  const hull = { value: new T.Vector3() }
  const updateMeadow = low ? undefined : meadow(field, time, hull, group)
  const count = (low ? 24500 : 63500) * (snow ? 0.19 : 1)
  for (let i = 0; i < count; i++) {
    const x = (rnd() - 0.5) * 280,
      z = (rnd() - 0.5) * 280
    const d = field.roadDistance(x, z)
    if (d < -0.11 || Math.max(Math.abs(x), Math.abs(z)) < 13) continue
    const density = Math.sin(0.151 * x + 0.084 * z) * Math.cos(z * 0.23 - x * 0.13)
    if (d > 3 && density < -0.08 && rnd() < 0.62) continue
    const y = field.y(x, z)
    const key = Math.floor(x / 38) + 100 * Math.floor(z / 38)
    if (!patches.has(key)) patches.set(key, new Foliage())
    const w = 0.53 + rnd() * 0.91,
      h = (0.287 + 0.57 * rnd() + density * 0.27) * (snow ? 0.72 : 1)
    const a = rnd() * TAU
    const color = tint.set(rnd() > 0.4 ? 0xb1c69b : 0xd4ceaf).multiplyScalar(0.87 + rnd() * 0.68)
    for (let k = 0; k < 2; k++) {
      const dx = (rnd() - 0.5) * 0.866,
        dz = (rnd() - 0.5) * 0.866
      patches
        .get(key)!
        .card(
          2,
          x + dx,
          y - 0.16,
          z + dz,
          w,
          h * (0.72 + rnd() * 0.47) + 0.105,
          a + k * 1.745,
          (rnd() - 0.5) * 0.81,
          color
        )
    }
  }
  const meadows = Array.from(patches.values(), (p) => p.mesh(grass, false))
  for (const mesh of meadows) {
    mesh.geometry.computeBoundingSphere()
    group.add(mesh)
  }
  return {
    group,
    cull(camera: T.Camera, x = 0, z = 0) {
      chase.value = Math.hypot(camera.position.x - x, camera.position.z - z)
      hull.value.set(x, 0, z)
      updateMeadow?.(camera)
      for (const mesh of meadows)
        mesh.visible = camera.position.distanceToSquared(mesh.geometry.boundingSphere!.center) < 87 ** 2
    },
  }
}
