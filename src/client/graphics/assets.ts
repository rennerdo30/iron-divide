import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import type { VehicleId } from '../../shared/rules.js'

const loader = new T.TextureLoader()
const models = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const cache = new Map<string, Promise<T.Texture>>()
const bodies = new Map<string, Promise<T.Group>>()
export const skyName = (snow: boolean) => (snow ? 'snow_field_2_puresky' : 'scythian_tombs_puresky')
export function texture(name: string): Promise<T.Texture> {
  if (!cache.has(name)) {
    const sky = name.includes('puresky')
    const job = loader
      .loadAsync('/world/' + name + '.webp')
      .then((t) => {
        if (name !== 'rusty_metal_03' && !name.endsWith('_n')) t.colorSpace = T.SRGBColorSpace
        if (sky) {
          t.mapping = T.EquirectangularReflectionMapping
          t.wrapS = T.RepeatWrapping
        } else {
          t.wrapS = t.wrapT = T.RepeatWrapping
          t.anisotropy = name.endsWith('_n') ? 2 : 6
        }
        t.name = name
        return t
      })
      .catch((err) => {
        cache.delete(name)
        throw err
      })
    cache.set(name, job)
  }
  return cache.get(name)!
}

export type Surface = { map: T.Texture; normalMap: T.Texture }
export async function surface(name: string): Promise<Surface> {
  const [map, normalMap] = await Promise.all([texture(name), texture(name + '_n')])
  return { map, normalMap }
}
export async function loadVehicle(id: VehicleId, far: boolean) {
  const name = id + (far ? '-far' : '')
  if (!bodies.has(name)) {
    const job = models
      .loadAsync('/models/' + name + '.glb')
      .then((f) => {
        f.scene.traverse((obj) => {
          if (obj instanceof T.Mesh) {
            obj.geometry.userData.shared = true
            obj.castShadow = obj.receiveShadow = true
          }
        })
        return f.scene
      })
      .catch((err) => {
        bodies.delete(name)
        throw err
      })
    bodies.set(name, job)
  }
  return bodies.get(name)!
}

export function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  t.userData.generated = true
  return t
}

export function disposeTree(root: T.Object3D) {
  const materials = new Set<T.Material>()
  const geometries = new Set<T.BufferGeometry>()
  root.traverse((o) => {
    if (o instanceof T.InstancedMesh) o.dispose()
    if (o instanceof T.DirectionalLight) o.shadow.dispose()
    if (o instanceof T.Mesh || o instanceof T.Points || o instanceof T.Sprite || o instanceof T.Line) {
      if (!(o instanceof T.Sprite) && !o.geometry.userData.shared) geometries.add(o.geometry)
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) materials.add(m)
      if (o.customDepthMaterial) materials.add(o.customDepthMaterial)
    }
  })
  for (const g of geometries) g.dispose()
  for (const m of materials) {
    for (const prop of Object.values(m)) {
      if (prop instanceof T.Texture && prop.userData.generated) prop.dispose()
    }
    m.dispose()
  }
  root.clear()
}
