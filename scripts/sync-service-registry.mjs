import { readFileSync, writeFileSync } from 'node:fs';

const registry = JSON.parse(readFileSync(new URL('../pipeline/config/service-registry.json', import.meta.url), 'utf8'));

writeFileSync(
  new URL('../src/content/services.json', import.meta.url),
  `${JSON.stringify(registry, null, 2)}\n`,
  'utf8',
);
writeFileSync(
  new URL('../pipeline/config/services.json', import.meta.url),
  `${JSON.stringify(registry.map(({ slug }) => slug), null, 2)}\n`,
  'utf8',
);
