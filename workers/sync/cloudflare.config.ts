import { bindings, defineConfig, exports } from 'cf/config'
import * as entrypoint from './index.ts' with { type: 'cf-worker' }

export default defineConfig({
  worker: {
    name: 'tabletx-sync',
    compatibilityDate: '2026-12-18',
    compatibilityFlags: ['nodejs_compat'],
    entrypoint,
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: true,
    },
    exports: {
      Room: exports.durableObject({ storage: 'sqlite' }),
    },
    env: {
      ROOM: bindings.durableObject({ worker: 'tabletx-sync', exportName: 'Room' }),
      SNAPSHOTS: bindings.r2({ name: 'tabletx-sync' }),
      ASSETS: bindings.assets(),
    },
  },
})
