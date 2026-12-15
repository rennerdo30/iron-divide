import * as T from 'three'
import { TAU, random } from '../../shared/math.js'
import type { Field } from '../../shared/maps.js'

/** Blades closest to the camera are geometry. Low, wide clumps fill the gaps
 * between the taller flowering grasses in the foliage atlas. */
export function meadow(field: Field, time: { value: number }, body: { value: T.Vector3 }, parent: T.Group) {
  const snow = field.id === 'winter',
    rnd = random(field.seed + 71)
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = [],
    normals: number[] = []
  for (let blade = 0; blade < 29; blade++) {
    const a = TAU * rnd(),
      radius = Math.sqrt(rnd()) * 0.614
    const dx = Math.cos(a),
      dz = Math.sin(a)
    const x = radius * dx,
      z = radius * dz
    const h = (0.173 + rnd() ** 1.6 * 0.281) * (1.31 - radius * 0.76)
    const lean = 0.055 + rnd() * 0.227,
      w = 0.016 + rnd() * 0.023
    const i = positions.length / 3
    const light = 0.63 + rnd() * 0.64
    for (const [width, t] of [
      [-w, 0],
      [w, 0],
      [-w * 0.62, 0.57],
      [w * 0.62, 0.57],
      [0, 1],
    ]) {
      const d = lean * t * t
      positions.push(x + dx * d + dz * width, h * t - 0.069, z + dz * d - dx * width)
      normals.push(dx * 0.27, 1, dz * 0.27)
      const f = light * (0.15 + t * 1.22)
      colors.push(f, f, 0.98 * f)
    }
    indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3, i + 2, i + 3, i + 4)
  }
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  geo.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geo.setIndex(indices)
  const mat = new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })
  mat.customProgramCacheKey = () => 'meadow'
  mat.onBeforeCompile = (gl) => {
    gl.uniforms.time = time
    gl.uniforms.hull = body
    gl.vertexShader =
      'uniform float time; uniform vec3 hull;\n' +
      gl.vertexShader.replace(
        '#include <begin_vertex>',
        `
      vec3 base=instanceMatrix[3].xyz;
      vec3 transformed=position;
      float fade=1.-smoothstep(20.,35.,length(base.xz-cameraPosition.xz));
      float bend=smoothstep(1.6,3.85,length(base.xz-hull.xz));
      float tip=max(0.,position.y);
      transformed.x+=tip*tip*(sin(time*2.1+base.x*.68+base.z)+.61*sin(time*1.53+position.z*4.));
      transformed.y=mix(-.19,position.y,fade*mix(.17,1.,bend));
    `
      )
    gl.fragmentShader = gl.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      `
      #include <normal_fragment_begin>
      normal=normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz+normal*.27);
    `
    )
  }
  const tiles = new Map<number, { matrix: T.Matrix4; color: T.Color }[]>()
  const obj = new T.Object3D()
  for (let i = 0; i < (snow ? 7800 : 97200); i++) {
    const x = (rnd() - 0.5) * 278,
      z = (rnd() - 0.5) * 278
    if (Math.max(Math.abs(x), Math.abs(z)) < 13) continue
    const road = field.roadDistance(x, z)
    if (road < -0.28 || field.blocked(x, z, 0.35)) continue
    const waves = Math.sin(x * 0.34 + z * 0.07) * Math.sin(z * 0.371) + 0.55 * Math.cos(x * 0.114 + z * 0.137)
    if (road > 3 && waves < -0.41 && rnd() > 0.35) continue
    const id = Math.floor(x / 22) * 32 + Math.floor(z / 22)
    if (!tiles.has(id)) tiles.set(id, [])
    const w = 0.73 + rnd() * 0.93
    const height = (0.61 + rnd() * 0.71 + waves * 0.26) * (snow ? 0.63 : 1.08)
    obj.position.set(x, field.y(x, z), z)
    obj.rotation.y = rnd() * TAU
    obj.scale.set(w, height, w)
    obj.updateMatrix()
    const color = new T.Color(snow ? 0xb7ab8f : waves < -0.28 ? 0x90804a : rnd() > 0.46 ? 0x79773b : 0x616735)
    color.multiplyScalar(0.76 + rnd() * 0.68)
    tiles.get(id)!.push({ matrix: obj.matrix.clone(), color })
  }
  const patches = Array.from(tiles.values(), (tile) => {
    const mesh = new T.InstancedMesh(geo, mat, tile.length)
    tile.forEach((b, i) => {
      mesh.setMatrixAt(i, b.matrix)
      mesh.setColorAt(i, b.color)
    })
    mesh.receiveShadow = true
    mesh.computeBoundingSphere()
    parent.add(mesh)
    return mesh
  })
  return (camera: T.Camera) => {
    for (const m of patches) m.visible = camera.position.distanceToSquared(m.boundingSphere!.center) < 52 ** 2
  }
}
