import { clamp } from '../shared/math.js'
import { DEFAULT_RULES, profileOf, rulesOf, type Profile, type Rules } from '../shared/rules.js'
import type { Quality } from './graphics/atmosphere.js'

type Prefs = {
  quality: Quality
  volume: number
  muted: boolean
  music: boolean
  sensitivity: number
  shake: boolean
  invert: boolean
  assist: boolean
  profile: Profile
  solo: Rules
  trials: number
}
export const touchDevice = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 1
const defaults: Prefs = {
  quality: touchDevice ? 'low' : 'high',
  muted: false,
  music: true,
  volume: 0.62,
  sensitivity: 1,
  invert: false,
  shake: !matchMedia('(prefers-reduced-motion:reduce)').matches,
  assist: true,
  profile: profileOf(),
  solo: { ...DEFAULT_RULES },
  trials: 0,
}
const key = 'iron-divide.preferences.1'
function read(): Prefs {
  let p: Partial<Prefs>
  try {
    p = JSON.parse(localStorage.getItem(key) || '{}') || {}
  } catch {
    return defaults
  }
  const boolean = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback)
  return {
    quality: p.quality === 'low' || p.quality === 'ultra' || p.quality === 'high' ? p.quality : defaults.quality,
    volume: typeof p.volume === 'number' ? clamp(p.volume) : defaults.volume,
    muted: boolean(p.muted, false),
    music: boolean(p.music, true),
    sensitivity: typeof p.sensitivity === 'number' ? clamp(p.sensitivity, 0.25, 3) : defaults.sensitivity,
    invert: boolean(p.invert, false),
    assist: boolean(p.assist, true),
    shake: boolean(p.shake, defaults.shake),
    profile: profileOf(p.profile),
    solo: { ...rulesOf(p.solo), fill: true },
    trials: typeof p.trials === 'number' ? p.trials : 0,
  }
}
export const prefs = read()
export function save() {
  try {
    localStorage.setItem(key, JSON.stringify(prefs))
  } catch {
    /* In private mode, keep preferences until reload. */
  }
}
