import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

// Plain vitest for the pure util layer (no extension runtime needed). The
// `@` and `~` aliases mirror WXT's defaults so utils and components import
// the same way they do inside the extension. The Vue plugin exists for the
// panel's component render tests (DEV-631); the suite stays
// node-environment by default and a render test opts into jsdom with a
// per-file docblock.
export default defineConfig({
  plugins: [vue()],
  test: {
    globals: true,
    environment: 'node',
    include: ['__tests__/**/*.test.ts'],
    setupFiles: ['__tests__/setup/wxt-globals.ts'],
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('.', import.meta.url)),
      '~': fileURLToPath(new URL('.', import.meta.url)),
    },
  },
})
