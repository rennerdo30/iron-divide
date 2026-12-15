import * as T from 'three'
import type { Surface } from './assets.js'

export type XYZ = [number, number, number]
type Packed = { geo: T.BufferGeometry; mat: T.Material; matrices: T.Matrix4[]; colors: T.Color[]; shadow: boolean }
const unit = new T.Vector3(1, 1, 1)
const axis = new T.Vector3(0, 1, 0)
const up = new T.Vector3(0, 1, 0)
const black = new T.Color(0x080808)

export function stoneMaterial(s: Surface, meters: number, roughness = 0.94) {
  const mat = new T.MeshStandardMaterial({ ...s, roughness, normalScale: new T.Vector2(0.84, 0.84) })
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.tileSize = { value: meters }
    shader.vertexShader =
      'uniform float tileSize;\n' +
      shader.vertexShader.replace(
        '#include <uv_vertex>',
        `
      #include <uv_vertex>
      #ifdef USE_INSTANCING
        vec3 span=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
        vec2 repeatScale = abs(normal.y)>.8 ? span.xz : (abs(normal.x)>.8 ? span.zy : span.xy);
        vec2 tiles=max(vec2(.22),repeatScale/tileSize);
        vec2 offset=vec2(instanceMatrix[3].x+instanceMatrix[3].z,0.)*.19;
        vNormalMapUv=uv*tiles+offset;
        vMapUv=vNormalMapUv;
      #endif
    `
      )
  }
  return mat
}

// Static pieces share geometry, materials, and a draw call per spatial group.
export class Batch {
  private batches = new Map<string, Packed>()
  private cube = new T.BoxGeometry()
  private cyl = new T.CylinderGeometry(0.5, 0.5, 1, 10)
  private base = new T.Matrix4()
  private baseAngle = 0
  private place = new T.Matrix4()
  private q = new T.Quaternion()
  private rot = new T.Euler()
  private pos = new T.Vector3()
  private size = new T.Vector3()
  private origin = new T.Vector3()
  private tint = new T.Color()
  constructor(private sector = 175) {}
  frame(x = 0, y = 0, z = 0, angle = 0) {
    this.baseAngle = angle
    this.origin.set(x, y, z)
    this.base.compose(this.origin, this.q.setFromAxisAngle(up, -angle), unit)
    return this
  }
  offset(x: number, y: number, z: number, angle = 0) {
    const saved = { base: this.base, origin: this.origin, angle: this.baseAngle }
    this.origin = new T.Vector3(x, y, z).applyMatrix4(this.base)
    this.base = new T.Matrix4()
    this.frame(this.origin.x, this.origin.y, this.origin.z, this.baseAngle + angle)
    return () => {
      this.base = saved.base
      this.origin = saved.origin
      this.baseAngle = saved.angle
    }
  }
  put(
    geo: T.BufferGeometry,
    mat: T.Material,
    p: XYZ,
    dims: XYZ,
    col: T.ColorRepresentation = 0xffffff,
    rotation: XYZ | T.Quaternion = [0, 0, 0],
    shadow = true
  ) {
    if (rotation instanceof T.Quaternion) this.q.copy(rotation)
    else this.q.setFromEuler(this.rot.set(...rotation))
    this.place.compose(this.pos.set(...p), this.q, this.size.set(...dims)).premultiply(this.base)
    const e = this.place.elements
    const grid = Math.floor(e[12] / this.sector + 0.5) * 100 + Math.floor(e[14] / this.sector + 0.5)
    const k = [geo.id, mat.id, grid, shadow].join('/')
    let g = this.batches.get(k)
    if (!g) {
      g = { geo, mat, matrices: [], colors: [], shadow }
      this.batches.set(k, g)
    }
    g.matrices.push(this.place.clone())
    g.colors.push(this.tint.set(col).clone())
  }
  box(mat: T.Material, p: XYZ, dims: XYZ, col?: T.ColorRepresentation, rot?: XYZ, shadow = true) {
    this.put(this.cube, mat, p, dims, col, rot, shadow)
  }
  rod(mat: T.Material, a: XYZ, b: XYZ, radius: number, col?: T.ColorRepresentation, shadow = true, geo = this.cyl) {
    const v = new T.Vector3(...b).sub(new T.Vector3(...a))
    const len = v.length()
    const p: XYZ = [(b[0] + a[0]) / 2, (b[1] + a[1]) / 2, (b[2] + a[2]) / 2]
    this.put(
      geo,
      mat,
      p,
      [radius * 2, len, radius * 2],
      col,
      this.q.setFromUnitVectors(axis, v.normalize()),
      shadow
    )
  }
  finish(root: T.Object3D) {
    for (const { geo, mat, matrices, colors, shadow } of this.batches.values()) {
      const inst = new T.InstancedMesh(geo, mat, matrices.length)
      for (let i = 0; i < matrices.length; i++) {
        inst.setMatrixAt(i, matrices[i])
        inst.setColorAt(i, colors[i] || black)
      }
      inst.receiveShadow = true
      inst.castShadow = shadow
      inst.computeBoundingSphere()
      root.add(inst)
    }
    this.batches.clear()
  }
}
