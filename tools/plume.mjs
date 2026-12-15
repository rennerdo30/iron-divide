// Offline projection of a sunlit turbulent volume. Channels encode scattered
// light, core heat, density variation and integrated opacity respectively.
import { PNG } from 'pngjs'
import { writeFileSync } from 'node:fs'
const n = 192,
  image = new PNG({ width: n, height: n })
let seed = 46323
const cells = Float32Array.from({ length: 64 ** 3 }, () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296)
const cell = (x, y, z) => cells[(x & 63) + 64 * ((y & 63) + 64 * (z & 63))]
const lerp = (a, b, t) => a + t * (b - a)
const smooth = (t) => t * t * (3 - 2 * t)
const clamp = (t) => Math.max(0, Math.min(1, t))
function noise(x, y, z) {
  const i = Math.floor(x),
    j = Math.floor(y),
    k = Math.floor(z)
  const a = smooth(x - i),
    b = smooth(y - j),
    c = smooth(z - k)
  const u = lerp(lerp(cell(i, j, k), cell(i + 1, j, k), a), lerp(cell(i, j + 1, k), cell(i + 1, j + 1, k), a), b)
  const v = lerp(
    lerp(cell(i, j, k + 1), cell(i + 1, j, k + 1), a),
    lerp(cell(i, j + 1, k + 1), cell(i + 1, j + 1, k + 1), a),
    b
  )
  return lerp(u, v, c)
}
const rad = (t) => (2 * (t + 0.5)) / n - 1
const shadows = new Float32Array(n * n).fill(1)
for (let y = 0; y < n; y++) {
  for (let x = n - 1; x >= 0; x--) {
    let trans = 1,
      light = 0,
      heat = 0
    for (let z = 0; z < n; z++) {
      const a = rad(x),
        b = rad(y),
        c = rad(z)
      const r = Math.sqrt(a * a + b * b + c * c)
      let density = 0.71 - r
      if (r < 1) {
        let amp = 0.547
        for (let f = 3; f < 140; f *= 2.074) {
          density += amp * (noise(a * f + f, b * f + 2, c * f + 8) - 0.5)
          amp *= 0.61
        }
      }
      const extinction = Math.exp(-Math.max(density, 0) * 0.46 * clamp((1 - r) * 6))
      const w = trans * (1 - extinction)
      const lit = shadows[x * n + z]
      light += w * (0.153 + 0.754 * lit + 0.093 * (1 - r))
      heat += w * (0.69 - 0.57 * r + density * 1.43)
      trans *= extinction
      shadows[x * n + z] = lit * extinction
    }
    const i = (x + y * n) * 4
    image.data[i] = 255 * clamp(light / (1.0001 - trans))
    image.data[i + 1] = 255 * clamp(heat)
    image.data[i + 2] = 255 * noise(x * 0.071, y * 0.071, 0)
    image.data[i + 3] = 255 * clamp(1 - trans)
  }
}
writeFileSync(new URL('../public/world/plume.png', import.meta.url), PNG.sync.write(image))
