export type Point = { x: number; z: number }
export type Vec3 = Point & { y: number }
export const TAU = Math.PI * 2
export const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x))
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export function smooth(a: number, b: number, x: number) {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export function wrap(x: number) {
  return x - TAU * Math.floor((x + Math.PI) / TAU)
}
export const turnTo = (angle: number, target: number, step: number) =>
  wrap(angle + clamp(wrap(target - angle), -step, step))
export const dist2 = (a: Point, b: Point) => (b.x - a.x) ** 2 + (b.z - a.z) ** 2
export const dist = (a: Point, b: Point) => Math.sqrt(dist2(a, b))
export const bearing = (a: Point, b: Point) => Math.atan2(b.x - a.x, a.z - b.z)
export function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}
export function segmentDist(x: number, z: number, a: Point, b: Point) {
  const dx = b.x - a.x,
    dz = b.z - a.z
  const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1))
  return Math.sqrt((a.x + dx * t - x) ** 2 + (a.z + dz * t - z) ** 2)
}
