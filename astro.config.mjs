import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://maiselio.ca',
  adapter: cloudflare(),
  integrations: [
    sitemap({
      filter: (page) => {
        const path = new URL(page).pathname;
        return path !== '/404/' && !path.startsWith('/soumission/');
      },
    }),
  ],
  output: 'static',
  build: {
    client: './',
  },
});
