import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.js'

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      include: ['src/**/*.test.{js,jsx}'],
      setupFiles: ['./src/test/setup.js'],
      restoreMocks: true,
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{js,jsx}'],
        // Entry point, test helpers and the development only component gallery.
        exclude: ['src/main.jsx', 'src/test/**', 'src/dev/**', 'src/**/*.test.{js,jsx}'],
        reporter: ['text', 'html', 'json-summary'],
      },
    },
  }),
)
