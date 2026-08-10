import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://maiselio.ca',
  adapter: cloudflare(),
  integrations: [sitemap()],
  output: 'static',
  build: {
    client: './',
  },
});
