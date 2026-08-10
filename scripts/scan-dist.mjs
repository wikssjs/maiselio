import { readdir, readFile } from 'node:fs/promises';
import { extname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const forbiddenVisiblePatterns = [
  { label: 'source_ids', pattern: /\bsource_ids\b/i },
  { label: 'checklist array', pattern: /\bchecklist\s*:\s*\[/i },
  { label: 'source hash', pattern: /\[[a-z0-9][a-z0-9-]*-[a-f0-9]{8,64}\]/i },
  { label: 'literal empty array', pattern: /(^|[\s:])\[\s*\](?=$|[\s.,;!?])/ },
];

function visibleText(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lbrack;/gi, '[')
    .replace(/&rbrack;/gi, ']')
    .replace(/\s+/g, ' ')
    .trim();
}

async function htmlFiles(root) {
  const entries = await readdir(root, { withFileTypes: true });
  const files = await Promise.all(
    entries.map((entry) => {
      const path = resolve(root, entry.name);
      return entry.isDirectory() ? htmlFiles(path) : [path];
    }),
  );

  return files.flat().filter((path) => extname(path).toLowerCase() === '.html').sort();
}

function isServicePage(path) {
  return /^services\/[^/]+(?:\/[^/]+)?\/index\.html$/i.test(path);
}

export async function scanDist(root = resolve('dist')) {
  const absoluteRoot = resolve(root);
  const files = await htmlFiles(absoluteRoot);
  const errors = [];
  let servicePages = 0;

  for (const file of files) {
    const path = relative(absoluteRoot, file).split(sep).join('/');
    const html = await readFile(file, 'utf8');
    const text = visibleText(html);

    if (!/<link\b(?=[^>]*\brel=["']canonical["'])[^>]*\bhref=["']https:\/\/maiselio\.ca\/[^"']*["'][^>]*>/i.test(html)) {
      errors.push(`${path}: canonical link missing or invalid`);
    }

    const forbidden = forbiddenVisiblePatterns.find(({ pattern }) => pattern.test(text));
    if (forbidden) {
      errors.push(`${path}: forbidden visible fragment (${forbidden.label})`);
    }

    if (isServicePage(path)) {
      servicePages += 1;
      if (!/href=["']\/soumission\/[a-z0-9-]+\/["']/i.test(html)) {
        errors.push(`${path}: CTA /soumission/ missing`);
      }
    }
  }

  return { htmlPages: files.length, servicePages, errors };
}

async function runCli() {
  const root = process.argv[2] ? resolve(process.argv[2]) : resolve('dist');
  const result = await scanDist(root);

  console.log(
    `Scanned ${result.htmlPages} HTML pages (${result.servicePages} service pages); ${result.errors.length} errors.`,
  );

  for (const error of result.errors) {
    console.error(`- ${error}`);
  }

  if (result.errors.length > 0) {
    process.exitCode = 1;
  }
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  await runCli();
}
