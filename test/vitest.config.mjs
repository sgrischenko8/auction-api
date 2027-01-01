import { fileURLToPath } from 'node:url'
import swc from 'unplugin-swc'
import { defineConfig } from 'vitest/config'

const root = fileURLToPath(new URL('..', import.meta.url))

// Nest 12 — ESM, тож e2e йдуть через Vitest; SWC зберігає метадані декораторів, потрібні для DI та TypeORM
export default defineConfig({
  root,
  plugins: [
    swc.vite({
      jsc: {
        target: 'es2022',
        parser: { syntax: 'typescript', decorators: true },
        transform: { legacyDecorator: true, decoratorMetadata: true }
      }
    })
  ],
  resolve: { alias: [{ find: /^src\//, replacement: `${root}src/` }] },
  test: {
    include: ['test/**/*.e2e-spec.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false
  }
})
