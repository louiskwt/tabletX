import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig, type Plugin } from 'vite'

const workerRoot = dirname(fileURLToPath(import.meta.url))
const frontendDist = resolve(workerRoot, '../../dist')
const assetsDir = resolve(workerRoot, '.cloudflare/output/v1/workers/default/assets')

function frontendAssets(): Plugin {
  return {
    name: 'tabletx-frontend-assets',
    apply: 'build',
    buildApp: {
      order: 'post',
      handler() {
        if (!existsSync(resolve(frontendDist, 'index.html'))) {
          throw new Error('Run npm run build at the repo root before building the worker.')
        }
        mkdirSync(assetsDir, { recursive: true })
        cpSync(frontendDist, assetsDir, { recursive: true })
      },
    },
  }
}

export default defineConfig({
  plugins: [cloudflare(), frontendAssets()],
})
