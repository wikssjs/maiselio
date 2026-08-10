# Maiselio

## Prerequisites

Maiselio requires Node.js 22.12.0 or newer, before Node 23. The repository pins
Node.js 22.22.0 in `.nvmrc`.

From this directory, install the pinned runtime and the exact locked dependencies:

```powershell
nvm install 22.22.0
nvm use 22.22.0
node --version
npm.cmd ci
```

On macOS or Linux, the equivalent commands are `nvm install`, `nvm use`,
`node --version`, and `npm ci`.

## Local development and QA

```powershell
npm.cmd run dev
npm.cmd run qa
```

`qa` deliberately runs the full test suite, then a fresh checked production
build, then the generated-HTML scanner. These steps are sequential so the scan
never reads a stale or concurrently rebuilt `dist/` directory.

## Deploy to Cloudflare Workers

Authenticate once, then deploy from the project root:

```powershell
npx.cmd wrangler login
npm.cmd run deploy
```

On macOS or Linux, use `npx wrangler login` and `npm run deploy`.

The deploy script runs the complete QA sequence before `wrangler deploy`.
`@astrojs/cloudflare` writes the production Worker entry point and its Assets
binding into `dist/server/wrangler.json`, and writes Wrangler's deployment
pointer under `.wrangler/deploy/`. Wrangler therefore publishes one Cloudflare
Worker with its generated static assets. The on-demand route
`/soumission/<service>/` remains a Worker route; do not replace this procedure
with a static `dist/` upload or `wrangler pages deploy`.

This setup follows the current
[Astro Cloudflare adapter documentation](https://docs.astro.build/en/guides/integrations-guide/cloudflare/)
and [Astro deployment guide for Cloudflare Workers](https://docs.astro.build/en/guides/deploy/cloudflare/).
