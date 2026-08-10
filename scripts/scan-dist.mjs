import { readdir, readFile } from 'node:fs/promises';
import { extname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const forbiddenVisiblePatterns = [
  { label: 'source_ids', pattern: /\bsource_ids\b/i },
  { label: 'checklist array', pattern: /\bchecklist\s*:\s*\[/i },
  { label: 'source hash', pattern: /\[[a-z0-9][a-z0-9-]*-[a-f0-9]{8,64}\]/i },
  { label: 'literal empty array', pattern: /(^|[\s:])\[\s*\](?=$|[\s.,;!?])/ },
];

const siteUrl = new URL('https://maiselio.ca/');

function removeNonRenderedContent(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ');
}

function elementContent(html, name) {
  const match = html.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)<\\/${name}\\s*>`, 'i'));
  return match?.[1] ?? '';
}

function startTags(html, name) {
  const opening = new RegExp(`<${name}\\b`, 'gi');
  const tags = [];
  let match;

  while ((match = opening.exec(html)) !== null) {
    let quote = '';
    let end = opening.lastIndex;

    for (; end < html.length; end += 1) {
      const character = html[end];
      if (quote) {
        if (character === quote) quote = '';
      } else if (character === '"' || character === "'") {
        quote = character;
      } else if (character === '>') {
        tags.push(html.slice(match.index, end + 1));
        opening.lastIndex = end + 1;
        break;
      }
    }

    if (end === html.length) break;
  }

  return tags;
}

function attributes(tag) {
  const tagNameEnd = tag.search(/[\s/>]/);
  const source = tag.slice(tagNameEnd, -1);
  const parsed = new Map();
  const attributePattern = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;

  while ((match = attributePattern.exec(source)) !== null) {
    parsed.set(match[1].toLowerCase(), match[2] ?? match[3] ?? match[4] ?? '');
  }

  return parsed;
}

function expectedCanonical(path) {
  let routePath;

  if (path === 'index.html') {
    routePath = '/';
  } else if (path === '404.html') {
    routePath = '/404/';
  } else if (path.endsWith('/index.html')) {
    routePath = `/${path.slice(0, -'index.html'.length)}`;
  } else {
    routePath = `/${path}`;
  }

  return new URL(routePath, siteUrl).href;
}

function canonicalHrefs(html) {
  const head = elementContent(removeNonRenderedContent(html), 'head');

  return startTags(head, 'link')
    .map(attributes)
    .filter((tagAttributes) =>
      (tagAttributes.get('rel') ?? '').toLowerCase().split(/\s+/).includes('canonical'),
    )
    .map((tagAttributes) => tagAttributes.get('href') ?? '');
}

function hasQuoteCta(html) {
  const body = elementContent(removeNonRenderedContent(html), 'body');

  return startTags(body, 'a')
    .map(attributes)
    .some((tagAttributes) => (tagAttributes.get('href') ?? '').startsWith('/soumission/'));
}

function visibleText(html) {
  return removeNonRenderedContent(html)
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
    const expectedCanonicalHref = expectedCanonical(path);
    const canonicalLinks = canonicalHrefs(html);

    if (canonicalLinks.length !== 1 || canonicalLinks[0] !== expectedCanonicalHref) {
      errors.push(`${path}: canonical link missing or invalid; expected ${expectedCanonicalHref}`);
    }

    const forbidden = forbiddenVisiblePatterns.find(({ pattern }) => pattern.test(text));
    if (forbidden) {
      errors.push(`${path}: forbidden visible fragment (${forbidden.label})`);
    }

    if (isServicePage(path)) {
      servicePages += 1;
      if (!hasQuoteCta(html)) {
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
