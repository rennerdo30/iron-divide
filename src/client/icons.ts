const paths = {
  quick:
    '<path d="M3 3.5 12.5 12 3 20.5v-5L7 12 3 8.5zm9 0 9.5 8.5-9.5 8.5v-5l4-3.5-4-3.5z" fill="currentColor" stroke="none"/>',
  arrow: '<path d="m9 5 7 7-7 7"/>',
  left: '<path d="m15 5-7 7 7 7"/>',
  back: '<path d="M20 12H4m0 0 7-7m-7 7 7 7"/>',
  users:
    '<circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1.6c0-3 3-4.7 7-4.7s7 1.7 7 4.7V20M16 4.9a3.4 3.4 0 0 1 0 6.4m2.2 3.1c2.2.7 3.8 1.8 3.8 4.5V20"/>',
  tank: '<path d="M3.7 13h13.8l3.4 1.7 1 2.2-1.5 2.1H4.2L2 17.5v-2zm.3-2V9.7L6.7 7h6.7l1.6 2h2.1v2zm13-2.6h5M9 7V5h3"/> <path d="M5.8 16h.2m3.1 0h.2m3.1 0h.2m3.1 0h.2m2.7 0h.2"/>',
  manual:
    '<path d="M3 5c3.8-1.4 6.4-.9 9 1.1C14.6 4.1 17.2 3.6 21 5v14c-3.6-1.3-6.2-.9-9 1.1C9.2 18.1 6.6 17.7 3 19zM12 6v14"/>',
  settings:
    '<circle cx="12" cy="12" r="3.1"/><path d="m10 2-.7 2.5-2.1 1.2-2.5-.6-2.1 3.6 1.8 1.9V13l-1.8 2.2 2.1 3.6 2.5-.6 2.1 1.2L10 22h4l.7-2.6 2.1-1.2 2.5.6 2.1-3.6-1.8-2.2v-2.4l1.8-1.9-2.1-3.6-2.5.6-2.1-1.2L14 2z"/>',
  profile:
    '<path d="M3 10.5 12 15l9-4.5v3L12 18l-9-4.5zm0 5.4 9 4.5 9-4.5v2.9l-9 4.5-9-4.5zM12 1l1.62 3.3 3.65.52-2.63 2.59.62 3.64L12 9.33l-3.26 1.72.62-3.64-2.63-2.59 3.65-.52z" stroke="none" fill="currentColor"/>',
  edit: '<path d="m16 4 4 4m-17 13 5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L4 16z"/>',
  sound: '<path d="M3 9v6h4l6 4V5L7 9zM16.5 9a4.5 4.5 0 0 1 0 6M19 5.7a9 9 0 0 1 0 12.6"/>',
  mute: '<path d="M3 9v6h4l6 4V5L7 9zM16.5 9.5l5 5m0-5-5 5"/>',
  full: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
  exitFull: '<path d="M9 4v5H4m16 0h-5V4m0 16v-5h5M4 15h5v5"/>',
  map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zm6-3v15m6-12v15"/>',
  pin: '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0z"/><circle cx="12" cy="10" r="2.6"/>',
  tune: '<path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="17" r="2"/>',
  star: '<path d="m12 1 3.2 7.3 7.8.7-6 5.2 1.9 7.8-6.9-4.3L5.1 22 7 14.2 1 9l7.8-.7z" fill="currentColor" stroke="none"/>',
  close: '<path d="M5 5l14 14M19 5 5 19"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  copy: '<rect x="8" y="8" width="12" height="13" rx="1"/><path d="M15 5V3H4v12h1"/>',
  plus: '<path d="M4 12h16M12 4v16"/>',
  link: '<path d="m10 14 4-4m-6-1 4-4a5 5 0 1 1 7 7l-4 4m1-1-4 4a5 5 0 1 1-7-7l4-4"/>',
  crosshair: '<circle cx="12" cy="12" r="7.5"/><path d="M12 2v5m0 10v5M2 12h5m10 0h5"/>',
  pause: '<path d="M8 5v14m8-14v14" stroke-width="3"/>',
  expand: '<path d="M3 12h17m-6-6 6 6-6 6"/>',
  flag: '<path d="M5 22V3m0 1c6-4 9 4 15 0v10c-6 4-9-4-15 0"/>',
  signal: '<path d="M4 20v-2m5 2v-6m5 6V9m5 11V4" stroke-width="2.7"/>',
  cursor: '<path d="M12 2v20m-6-5 6 5 6-5M6 7l6-5 6 5"/>',
}
export type Icon = keyof typeof paths
export function icon(id: Icon, size = 22) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round">${paths[id]}</svg>`
}
