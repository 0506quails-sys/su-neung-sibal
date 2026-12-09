import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { Plugin, ResolvedConfig } from 'vite'

const workerSource = new URL('./service-worker.js', import.meta.url)
const fileTypes: Record<string, string> = {
  html: 'text/html',
  js: 'javascript',
  css: 'text/css',
  webmanifest: 'json',
  png: 'image/png',
}

export function buildPwa(): Plugin {
  let config: ResolvedConfig

  return {
    name: 'suneung-timer-pwa',
    apply: 'build',
    configResolved(resolved) {
      config = resolved
    },
    async writeBundle(_options, bundle) {
      const outDir = resolve(config.root, config.build.outDir)
      const manifestPath = join(outDir, 'manifest.webmanifest')
      const manifest: { icons: { src: string }[] } = JSON.parse(await readFile(manifestPath, 'utf8'))
      await writeFile(manifestPath, JSON.stringify({
        ...manifest, id: config.base, start_url: config.base, scope: config.base,
      }, null, 2) + '\n')
      const paths = [
        'index.html', 'manifest.webmanifest', 'icons/favicon.png',
        ...manifest.icons.map(({ src }) => src),
        ...Object.keys(bundle).filter((path) => /\.(js|css)$/.test(path)),
      ].sort()
      const files = []

      for (const path of paths) {
        const extension = path.split('.').pop() ?? ''
        const contentType = fileTypes[extension]
        if (!contentType) throw new Error(`Missing Content-Type for ${path}`)
        const contents = await readFile(join(outDir, path))
        files.push({
          path: path === 'index.html' ? './' : path.replaceAll('\\', '/'),
          contentType,
          integrity: createHash('sha256').update(contents).digest('hex'),
        })
      }

      const source = await readFile(workerSource, 'utf8')
      const version = createHash('sha256')
        .update(JSON.stringify(files))
        .update(source)
        .digest('hex')
        .slice(0, 20)

      await writeFile(join(outDir, 'sw.js'), `const APP = ${JSON.stringify({ version, files })}\n${source}`)
    },
  }
}
