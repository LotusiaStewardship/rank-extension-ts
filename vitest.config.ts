import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Plain vitest for the pure util layer (no extension runtime needed). The
// `@` alias mirrors WXT's default so utils import the same way they do
// inside the extension.
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['__tests__/**/*.test.ts'],
    setupFiles: ['__tests__/setup/wxt-globals.ts'],
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('.', import.meta.url)),
    },
  },
})
