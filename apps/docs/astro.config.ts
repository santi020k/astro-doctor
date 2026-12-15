import { satteri } from '@astrojs/markdown-satteri'
import sitemap from '@astrojs/sitemap'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'astro/config'

import { SITE_URL } from './src/site.config'
import { changelogPlugin } from './src/utils/changelog-plugin'

// https://astro.build/config
export default defineConfig({
  site: SITE_URL,
  output: 'static',
  integrations: [sitemap()],
  markdown: {
    processor: satteri({ hastPlugins: [changelogPlugin] }),
    shikiConfig: {
      themes: {
        light: 'catppuccin-latte',
        dark: 'catppuccin-mocha'
      }
    }
  },
  prefetch: true,
  vite: {
    plugins: [tailwindcss()],
    build: {
      rollupOptions: {
        output: {
          manualChunks: moduleId => (moduleId.includes('/libphonenumber-js/') ? 'phone-formatting' : undefined)
        }
      }
    }
  }
})
