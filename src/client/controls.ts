import { clamp, wrap } from '../shared/math.js'
import { idle } from '../shared/rules.js'
import { prefs, touchDevice } from './prefs.js'

export const DEFAULT_PITCH = 0.078
export class Controls {
  private keys = new Set<string>()
  private fire = false
  private pressed = false
  private right = false
  private pointerZoom = false
  private lockOwned = false
  private movingStick = false
  private stickX = 0
  private stickY = 0
  private pointers = new Map<number, { x: number; y: number; kind: string }>()
  private lastAim = -10
  private bindings = new AbortController()
  private center = false
  private lookX = 0
  private lookY = 0
  private lastDrag = false
  yaw = 0
  pitch = DEFAULT_PITCH
  zoom = false
  board = false
  bigMap = false
  enabled = false
  get locked() {
    return document.pointerLockElement === this.canvas
  }
  constructor(
    private canvas: HTMLCanvasElement,
    private hud: HTMLElement,
    private pause: () => void
  ) {
    const options = { signal: this.bindings.signal }
    document.addEventListener(
      'keydown',
      (e) => {
        if (!this.enabled || e.altKey || e.metaKey || e.ctrlKey) return
        if (['Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault()
        this.keys.add(e.code)
        if (e.repeat) return
        if (e.code === 'KeyM') this.bigMap = !this.bigMap
        if (e.code === 'Tab') this.board = true
        if (e.code === 'KeyC') this.center = true
        if (e.code === 'Space') this.pressed = true
        if (e.code === 'Escape') {
          e.preventDefault()
          this.pause()
        }
      },
      options
    )
    document.addEventListener(
      'keyup',
      (e) => {
        this.keys.delete(e.code)
        if (e.code === 'Tab') this.board = false
      },
      options
    )
    document.addEventListener(
      'pointerlockchange',
      () => {
        if (this.lockOwned && !this.locked && this.enabled) this.pause()
        this.lockOwned = this.locked
      },
      options
    )
    window.addEventListener(
      'blur',
      () => {
        if (this.enabled) this.pause()
      },
      options
    )
    document.addEventListener(
      'visibilitychange',
      () => {
        if (this.enabled && document.hidden) this.pause()
      },
      options
    )
    document.addEventListener(
      'contextmenu',
      (e) => {
        if (this.enabled) e.preventDefault()
      },
      options
    )
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (!this.enabled) return
        const target = e.target as HTMLElement
        const button = target.closest<HTMLElement>('[data-control]')?.dataset.control
        if (target !== canvas && !button) return
        if (button === 'pause') return this.pause()
        if (button === 'map') {
          this.bigMap = !this.bigMap
          return
        }
        if (button === 'board') {
          this.board = !this.board
          return
        }
        e.preventDefault()
        if (e.pointerType === 'mouse') {
          if (e.button === 0) {
            this.pressed = true
            this.fire = true
          }
          if (e.button === 2) this.right = true
          this.lock()
          this.lastDrag = true
        } else {
          let kind = button || 'look'
          if (kind === 'fire') {
            this.pressed = true
            this.fire = true
          }
          if (kind === 'zoom') this.pointerZoom = !this.pointerZoom
          if (!button && !this.movingStick && e.clientX < innerWidth * 0.4 && e.clientY > innerHeight * 0.43)
            kind = 'stick'
          const p = { x: e.clientX, y: e.clientY, kind }
          if (kind === 'stick') {
            this.movingStick = true
            const stick = hud.querySelector<HTMLElement>('.stick')!
            stick.style.left = p.x + 'px'
            stick.style.top = p.y + 'px'
            stick.classList.add('held')
          }
          this.pointers.set(e.pointerId, p)
        }
      },
      options
    )
    document.addEventListener(
      'pointermove',
      (e) => {
        if (!this.enabled) return
        if (e.pointerType === 'mouse') {
          if (this.locked || this.lastDrag) this.look(e.movementX, e.movementY)
          return
        }
        const pointer = this.pointers.get(e.pointerId)
        if (!pointer) return
        const dx = e.clientX - pointer.x,
          dy = e.clientY - pointer.y
        if (pointer.kind === 'stick') {
          const r = Math.min(52, innerHeight * 0.105)
          this.stickX = clamp(dx / r, -1, 1)
          this.stickY = clamp(-dy / r, -1, 1)
          const gain = Math.min(1, r / Math.max(1, Math.hypot(dx, dy)))
          this.hud.querySelector<HTMLElement>('.stick i')!.style.transform =
            `translate(${dx * gain}px,${dy * gain}px)`
        } else if (pointer.kind === 'look' || pointer.kind === 'fire') {
          this.look(dx * 2.36, dy * 2)
          pointer.x = e.clientX
          pointer.y = e.clientY
        }
      },
      options
    )
    const up = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') {
        if (e.button === 0) this.fire = false
        if (e.button === 2) this.right = false
        this.lastDrag = this.fire || this.right
      }
      const pointer = this.pointers.get(e.pointerId)
      if (pointer?.kind === 'fire') this.fire = false
      if (pointer?.kind === 'stick') this.resetStick()
      this.pointers.delete(e.pointerId)
    }
    document.addEventListener('pointerup', up, options)
    document.addEventListener('pointercancel', up, options)
  }

  private resetStick() {
    this.movingStick = false
    this.stickX = this.stickY = 0
    const s = this.hud.querySelector<HTMLElement>('.stick')
    if (s) {
      s.classList.remove('held')
      s.style.left = s.style.top = ''
      s.querySelector('i')!.style.transform = ''
    }
  }
  lock() {
    if (!this.enabled || touchDevice || this.locked || !this.canvas.requestPointerLock) return
    try {
      this.canvas.requestPointerLock()?.catch(() => {})
    } catch {
      /* drag and arrow keys remain available */
    }
  }
  private look(dx: number, dy: number) {
    if (Math.abs(dx) > innerWidth * 0.46 || Math.abs(dy) > innerHeight * 0.62) return
    const gain = 0.00284 * prefs.sensitivity * (this.zoom ? 0.42 : 1)
    this.lookX += dx * gain
    this.lookY += dy * gain * 0.78 * (prefs.invert ? -1 : 1)
    this.lastAim = performance.now()
  }
  reset(yaw: number) {
    this.yaw = yaw
    this.pitch = DEFAULT_PITCH
    this.lookX = this.lookY = 0
    this.lastAim = -10
    this.pointerZoom = false
  }
  sample(dt: number, yaw: number) {
    const key = (id: string) => +this.keys.has(id)
    if (!this.enabled) return idle(this.yaw)
    const input = idle(this.yaw)
    input.move = clamp(key('KeyW') - key('KeyS') + this.stickY, -1, 1)
    input.steer = clamp(key('KeyD') - key('KeyA') + this.stickX, -1, 1)
    input.brake = !!key('KeyX')
    this.zoom = this.right || this.pointerZoom || !!(key('ShiftLeft') || key('ShiftRight'))
    const horizontal = key('ArrowRight') - key('ArrowLeft'),
      vertical = key('ArrowDown') - key('ArrowUp')
    if (horizontal || vertical) this.lastAim = performance.now()
    const gain = dt * prefs.sensitivity * (this.zoom ? 0.62 : 1)
    const follow = performance.now() - this.lastAim > 1400 && !this.zoom && (input.move || input.steer)
    if (follow) {
      this.yaw += wrap(yaw - this.yaw) * (1 - Math.exp(-dt * 6.9))
      this.pitch += (DEFAULT_PITCH - this.pitch) * (1 - Math.exp(-dt * 2.3))
    }
    if (this.center) {
      this.reset(yaw)
      this.center = false
    }
    this.yaw = wrap(this.yaw + this.lookX + horizontal * gain * 1.76)
    this.pitch = clamp(this.pitch + this.lookY + vertical * gain * 0.56, -0.22, 0.53)
    this.lookX = this.lookY = 0
    input.fire = this.fire || this.pressed || !!key('Space')
    input.aim = this.yaw
    return input
  }
  consume() {
    this.pressed = false
  }
  suspend() {
    this.enabled = false
    if (this.locked) document.exitPointerLock()
    this.fire =
      this.pressed =
      this.lastDrag =
      this.right =
      this.zoom =
      this.pointerZoom =
      this.board =
      this.bigMap =
        false
    this.pointers.clear()
    this.keys.clear()
    this.resetStick()
  }
  dispose() {
    this.suspend()
    this.bindings.abort()
  }
}
