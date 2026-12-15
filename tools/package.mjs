import { execFileSync } from 'node:child_process'
import { chmod, cp, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// The native Node server has one runtime dependency. Keep release builds
// relocatable and independent of npm, Vite and the asset-creation pipeline.
const root = fileURLToPath(new URL('../', import.meta.url))
const release = join(root, 'release')
await mkdir(release, { recursive: true })
const temp = await mkdtemp(join(release, '.package-'))
const title = 'Iron Divide'
const dest = join(temp, title)
const archive = title + '.zip'
try {
  await mkdir(dest)
  for (const entry of ['dist/play', 'dist/shared', 'dist/server', 'node_modules/ws']) {
    await cp(join(root, entry), join(dest, entry), {
      recursive: true,
      filter: (file) => !file.endsWith('.DS_Store'),
    })
  }
  const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  const { name, version, engines, type, scripts } = pkg
  await writeFile(
    join(dest, 'package.json'),
    JSON.stringify(
      {
        name,
        version,
        private: true,
        type,
        engines,
        scripts: { start: scripts.start, lan: scripts.lan },
        dependencies: { ws: pkg.dependencies.ws },
      },
      null,
      2
    ) + '\n'
  )
  for (const launcher of ['Play Iron Divide.command', 'Host Iron Divide on LAN.command']) {
    await cp(join(root, launcher), join(dest, launcher))
    await chmod(join(dest, launcher), 0o755)
  }
  const play = await readFile(join(root, 'docs', 'Play.md'), 'utf8')
  await writeFile(
    join(dest, 'README.md'),
    play.replace('(art.md)', '(docs/art.md)').replace('../public/', 'dist/play/')
  )
  const art = await readFile(join(root, 'docs', 'art.md'), 'utf8')
  await mkdir(join(dest, 'docs'))
  await writeFile(join(dest, 'docs', 'art.md'), art.replaceAll('../public/', '../dist/play/'))
  execFileSync('zip', ['-X', '-q', '-r', archive, title], { cwd: temp })
  await rename(join(temp, archive), join(release, archive))
  const size = (await stat(join(release, archive))).size
  console.log('Packaged ' + join(release, archive) + ' (' + (size / 1024 / 1024).toFixed(1) + ' MiB)')
} finally {
  await rm(temp, { recursive: true, force: true })
}
