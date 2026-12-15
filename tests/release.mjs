import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { execFileSync, spawn } from 'node:child_process'
import { mkdtemp, rm, readFile, readdir } from 'node:fs/promises'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright'
import { existsSync } from 'node:fs'

test(
  'extracted game runs in isolation, opens a room and reuses a running instance',
  { timeout: 60000 },
  async (t) => {
    const tmp = await mkdtemp(join(tmpdir(), 'iron-divide-check-'))
    const root = join(tmp, 'Iron Divide')
    const processes = new Set()
    t.after(async () => {
      for (const child of processes)
        if (child.exitCode === null) {
          child.kill('SIGTERM')
          await once(child, 'exit')
        }
      await rm(tmp, { recursive: true, force: true })
    })
    execFileSync('unzip', ['-oq', resolve('release/Iron Divide.zip'), '-d', tmp])
    assert.deepEqual(await readdir(join(root, 'node_modules')), ['ws'])
    const boot = (name, port = '0') => {
      const script = process.platform === 'darwin' ? join(root, name) : process.execPath
      const args = process.platform === 'darwin' ? [] : ['dist/server/index.js', '--open']
      const proc = spawn(script, args, {
        cwd: root,
        env: { ...process.env, PORT: port, HOST: '127.0.0.1', IRON_DIVIDE_NO_OPEN: '1' },
      })
      processes.add(proc)
      proc.once('exit', () => processes.delete(proc))
      return proc
    }
    const launcher = 'Play Iron Divide.command'
    const server = boot(launcher)
    let logs = ''
    const base = await new Promise((resolve, reject) => {
      server.on('error', reject)
      server.stderr.on('data', (chunk) => {
        logs += chunk.toString()
      })
      server.stdout.on('data', (chunk) => {
        logs += chunk.toString()
        const url = logs.match(/http:\/\/127\.0\.0\.1:\d+\//)
        if (url) resolve(url[0])
      })
      server.once('exit', (code) => reject(Error('Unexpected server exit ' + code + ' ' + logs)))
    })
    const health = async () => await (await fetch(base + 'health')).json()
    assert.deepEqual(await health(), { game: 'iron-divide', ok: true, lan: false, online: 0, rooms: 0 })
    const second = boot(launcher, new URL(base).port)
    let reuse = ''
    second.stdout.on('data', (data) => {
      reuse += data.toString()
    })
    assert.equal((await once(second, 'exit'))[0], 0)
    assert.match(reuse, /already running/)
    for (const p of ['models/vanguard.glb', 'world/foliage.webp', 'audio/last-light.mp3', 'licenses/three.txt']) {
      const response = await fetch(base + p)
      assert.ok(response.ok)
      const data = await response.arrayBuffer()
      assert.deepEqual(Buffer.from(data), await readFile(join(root, 'dist/play', p)))
    }
    const browser = await chromium.launch(
      process.env.CHROME_PATH
        ? { executablePath: process.env.CHROME_PATH }
        : { channel: existsSync(chromium.executablePath()) ? 'chromium' : 'chrome' }
    )
    try {
      const page = await browser.newPage({ viewport: { width: 1366, height: 768 } })
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.on('response', (r) => {
        if (r.status() >= 400) errors.push(r.url())
      })
      await page.goto(base)
      await page.locator('[data-live=true]').waitFor({ state: 'attached' })
      const click = (id) =>
        page
          .locator('[data-action="' + id + '"]')
          .first()
          .click()
      await click('multiplayer')
      await click('create')
      const code = await page.locator('.invite strong').innerText()
      assert.equal((await health()).rooms, 1)
      const b = await browser.newPage()
      await b.goto(base + '?room=' + code)
      await b.locator('[data-live=true]').first().waitFor({ state: 'attached' })
      assert.equal(await b.locator('#invite').inputValue(), code)
      await b.locator('[data-action=join]').click()
      await b.locator('.invite strong').waitFor()
      await click('start')
      await Promise.all([page, b].map((p) => p.waitForSelector('body.playing .hud')))
      assert.equal((await health()).online, 2)
      assert.deepEqual(errors, [])
    } finally {
      await browser.close()
    }
  }
)
