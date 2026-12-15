import * as T from 'three'
import type { Block, Field } from '../../shared/maps.js'
import { random } from '../../shared/math.js'
import { canvasTexture } from './assets.js'
import type { Batch } from './geometry.js'

// Hand-painted signs on the four shops facing the nearest lane.
const shops = [
  ['CAFÉ DU MOULIN', '#5e3022', '#d6b976', 0x8b4533],
  ['BOULANGERIE', '#2e4546', '#e1c791', 0x3b5d5d],
  ['ÉPICERIE', '#686044', '#ead0a0', 0x807749],
  ['HÔTEL DU NORD', '#252d36', '#ceb888', 0x576475],
] as const
export function frontages(field: Field, batch: Batch, wood: T.Material, trim: T.Material) {
  const rnd = random(field.seed + 7382)
  const face = new T.PlaneGeometry()
  const boards = shops.map(([title, ink, gold]) => {
    const tex = canvasTexture(1024, 128, (g) => {
      g.fillStyle = ink
      g.fillRect(0, 0, 1024, 128)
      g.strokeStyle = gold
      g.lineWidth = 3
      g.strokeRect(9, 8, 1006, 112)
      g.lineWidth = 1.5
      g.strokeRect(15, 14, 994, 100)
      for (const x of [62, 962]) {
        g.beginPath()
        g.moveTo(x - 28, 64)
        g.lineTo(x, 49)
        g.lineTo(x + 28, 64)
        g.lineTo(x, 79)
        g.closePath()
        g.stroke()
      }
      g.font = 'bold 78px Georgia, serif'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillStyle = '#211c17'
      g.fillText(title, 515, 72, 791)
      g.fillStyle = gold
      g.fillText(title, 512, 68, 791)
      for (let i = 0; i < 8100; i++) {
        g.fillStyle = rnd() > 0.34 ? '#1d180f' : '#e0cdaf'
        g.globalAlpha = 0.07 + rnd() ** 3 * 0.43
        g.fillRect(rnd() * 1024, rnd() * 128, 1 + rnd() ** 4 * 8, 1 + 3 * rnd())
      }
      for (let i = 0; i < 128; i++) {
        g.fillStyle = '#130d08'
        g.globalAlpha = rnd() * 0.18
        g.fillRect(rnd() * 1024, 0, rnd() * 14, rnd() ** 3 * 91)
      }
    })
    tex.anisotropy = 8
    return new T.MeshStandardMaterial({ map: tex, roughness: 0.75 })
  })
  let index = 0
  return (o: Block) => {
    let front = -1,
      best = 10
    if (o.kind === 'house' && Math.hypot(o.x, o.z) < (field.id === 'winter' ? 36 : 45)) {
      for (let i = 0; i < 4; i++) {
        const angle = o.angle + Math.PI * 0.5 * i,
          d = (i % 2 ? o.w : o.d) / 2 + 1.64
        const road = field.roadDistance(o.x - d * Math.sin(angle), o.z + d * Math.cos(angle))
        if (road < best) {
          front = i
          best = road
        }
      }
    }
    const id = index % shops.length
    if (front !== -1) index++
    return {
      front,
      paint(width: number) {
        const span = Math.min(8.46, width - 1.24)
        batch.box(wood, [0, 3.55, 0.217], [span + 0.19, 1.083, 0.203], 0x58493b)
        batch.put(face, boards[id], [0, 3.55, 0.321], [span, 0.956, 1], 0xffffff, undefined, false)
        if (id === 2 || field.id === 'winter') return
        const n = 19,
          dx = span / n,
          rot = -0.352
        for (let k = 0; k < n; k++) {
          const x = -span / 2 + dx * (k + 0.5)
          const c = k % 2 ? 0xd1b885 : shops[id][3]
          batch.box(trim, [x, 2.84, 0.778], [dx + 0.002, 0.056, 1.38], c, [0.352, 0, 0])
          batch.box(trim, [x, 2.51, 1.412], [dx + 0.002, 0.225, 0.058], c, [rot * 0.12, 0, 0])
        }
        for (const k of [-1, 1]) {
          const x = k * span * 0.476
          batch.rod(trim, [x, 2.14, 0.06], [x, 2.567, 1.41], 0.038, 0x40382e)
        }
      },
    }
  }
}
