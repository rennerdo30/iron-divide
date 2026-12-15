import { random } from '../shared/math.js'

function grain() {
  const c = document.createElement('canvas')
  c.width = c.height = 640
  const rnd = random(34855),
    g = c.getContext('2d')!
  g.fillStyle = '#fff'
  g.fillRect(0, 0, c.width, c.height)
  g.fillStyle = '#3a2a12'
  for (let i = 0; i < 55000; i++) {
    g.globalAlpha = rnd() ** 3 * 0.61
    g.fillRect(rnd() * 640, rnd() * 640, 1 + rnd(), 1 + rnd())
  }
  document.documentElement.style.setProperty('--grit', 'url(' + c.toDataURL() + ')')
  g.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < 4600; i++) {
    const x = rnd() * 640,
      y = rnd() * 640
    const count = 1 + Math.pow(rnd(), 5) * 9
    for (let k = 0; k < count; k++) {
      g.globalAlpha = 0.042 + Math.pow(rnd(), 2) * 0.8
      g.fillRect(x + rnd() * 8, y + rnd() * 9, 1 + rnd() ** 3 * 3, 1 + rnd() ** 3 * 3)
    }
  }
  for (let i = 0; i < 120; i++) {
    const x = rnd() * 640,
      y = rnd() * 640
    g.globalAlpha = 0.33 * rnd()
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x + rnd() * 28 - 14, y + rnd() * 55)
    g.stroke()
  }
  document.documentElement.style.setProperty('--wear', 'url(' + c.toDataURL() + ')')
}
export function backdrop() {
  grain()
  const canvas = document.querySelector<HTMLCanvasElement>('#embers')!
  const g = canvas.getContext('2d')!
  const rnd = random(7751)
  const ash = Array.from({ length: 87 }, () => ({
    x: rnd(),
    y: rnd(),
    r: 0.5 + rnd() ** 4 * 2.13,
    s: rnd() + 0.12,
    p: rnd() * 10,
  }))
  let last = 0
  function draw(t: number) {
    requestAnimationFrame(draw)
    if (!canvas.offsetWidth || t - last < 33 || document.hidden) return
    const dt = Math.min(t - last, 100) * 0.001
    last = t
    if (canvas.width !== innerWidth || canvas.height !== innerHeight) {
      canvas.width = innerWidth
      canvas.height = innerHeight
    }
    g.clearRect(0, 0, innerWidth, innerHeight)
    g.globalCompositeOperation = 'lighter'
    for (const p of ash) {
      p.y -= dt * p.s * 0.049
      p.x += dt * (Math.sin(t * 0.0013 + p.p) * 0.013 - 0.01) * p.s
      if (p.y < 0.14 || p.x < 0) {
        p.x = rnd() + 0.039
        p.y = 1.02
      }
      const x = p.x * innerWidth,
        y = p.y * innerHeight
      g.globalAlpha = Math.max(0, Math.sin(p.p + 0.002 * t) * 0.52 + 0.49) * Math.min(1, (p.y - 0.14) * 3) * 0.87
      g.fillStyle = '#f78132'
      g.shadowColor = '#ff5708'
      g.shadowBlur = p.r * 3.71
      g.beginPath()
      g.ellipse(x, y, p.r * 0.54, p.r * 1.54, -0.62 + 0.31 * Math.cos(p.p + t * 0.001), 0, 2 * Math.PI)
      g.fill()
    }
  }
  if (!matchMedia('(prefers-reduced-motion:reduce)').matches) requestAnimationFrame(draw)
}
