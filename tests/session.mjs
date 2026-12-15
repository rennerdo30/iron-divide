// Run after npm run build. Uses real WebSocket clients in isolated browser
// contexts and compares UI actions with the authoritative Node match.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync, mkdirSync } from 'node:fs'
import { chromium, webkit } from 'playwright'
import { gameServer } from '../dist/server/http.js'

const dest = 'test-results'
mkdirSync(dest, { recursive: true })
const verbose = !!process.env.CAPTURE
export const useWebKit = process.argv.includes('--webkit')
export const delay = (ms) => new Promise((r) => setTimeout(r, ms))
export const waitFor = async (f, label, timeout = 5000) => {
  const start = Date.now()
  while (!f()) {
    if (Date.now() - start > timeout) throw Error('Timed out waiting for ' + label)
    await delay(25)
  }
}
const launch = async () => {
  if (useWebKit) return webkit.launch()
  const executablePath = process.env.CHROME_PATH
  if (executablePath) return chromium.launch({ executablePath })
  if (existsSync(chromium.executablePath())) return chromium.launch({ channel: 'chromium' })
  return chromium.launch({ channel: 'chrome' })
}
export async function setup(t, basePath = '') {
  const game = await gameServer(false, { basePath })
  game.http.listen(0, '127.0.0.1')
  await once(game.http, 'listening')
  const url = 'http://127.0.0.1:' + game.http.address().port + basePath
  const browser = await launch().catch(async (e) => {
    await game.close()
    throw e
  })
  const problems = []
  t.after(async () => {
    try {
      await browser.close()
    } finally {
      await game.close()
    }
    assert.deepEqual(problems, [])
  })
  async function client(name, opts = {}, path = '') {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, ...opts })
    const p = await context.newPage()
    p.setDefaultTimeout(16000)
    let expectedDrop = false
    const expectDrop = (value) => {
      expectedDrop = value
    }
    p.on('console', (m) => {
      if (m.type() !== 'error') return
      if (
        useWebKit &&
        expectedDrop &&
        m.text() ===
          "WebSocket connection to '" +
            url.replace('http:', 'ws:') +
            "/live' failed: The network connection was lost."
      ) {
        expectedDrop = false
        return
      }
      problems.push(m.text().slice(0, 512))
    })
    p.on('pageerror', (e) => problems.push(e.message))
    p.on('request', (request) => {
      const target = new URL(request.url())
      if (
        basePath &&
        target.protocol.startsWith('http') &&
        target.pathname !== basePath &&
        !target.pathname.startsWith(basePath + '/')
      )
        problems.push('Outside the game path: ' + target.pathname)
    })
    p.on('websocket', (socket) => {
      if (new URL(socket.url()).pathname !== basePath + '/live') problems.push('Incorrect WebSocket path')
    })
    p.on('response', (r) => {
      if (r.status() >= 400) problems.push(r.status() + ' ' + r.url())
    })
    await p.goto(url + path)
    await p.locator('[data-live="true"]').waitFor({ state: 'attached' })
    await p.evaluate(() => document.fonts.ready)
    const click = (id) =>
      p
        .locator('[data-action="' + id + '"]')
        .first()
        .click()
    const select = (name, value) => p.locator('select[data-option="' + name + '"]').selectOption(value)
    const capture = async (stage, hold = 330) => {
      if (!verbose) return
      await delay(hold)
      await p.screenshot({ path: dest + '/' + name + '-' + stage + '.png' })
    }
    const rename = async () => {
      await click('profile')
      await p.locator('#callsign').fill(name)
      await p.keyboard.press('Enter')
      await p.getByText(name, { exact: true }).first().waitFor()
    }
    const playing = () => p.waitForSelector('body.playing .hud', { timeout: 35000 })
    return { p, click, select, capture, rename, playing, expectDrop }
  }
  return { game, client }
}
