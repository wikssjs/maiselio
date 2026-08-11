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
const generationConfigPath = fileURLToPath(new URL('../pipeline/config/generation.json', import.meta.url));
const reservedExampleDomains = ['example.com', 'example.org', 'example.net'];
const reservedTopLevelDomains = ['example', 'invalid', 'test'];
const censusProvenanceLabel = 'Statistics Canada Census 2021';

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

function visibleWordCount(html) {
  const text = visibleText(html);
  return text === '' ? 0 : text.split(/\s+/u).length;
}

function isReservedSourceHostname(hostname) {
  const normalized = hostname.toLowerCase().replace(/\.$/u, '');
  if (
    normalized === 'localhost' ||
    normalized.endsWith('.localhost') ||
    reservedExampleDomains.some(
      (reservedDomain) => normalized === reservedDomain || normalized.endsWith(`.${reservedDomain}`),
    ) ||
    reservedTopLevelDomains.some(
      (reservedSuffix) => normalized === reservedSuffix || normalized.endsWith(`.${reservedSuffix}`),
    )
  ) {
    return true;
  }

  if (normalized === '::1' || normalized === '[::1]') return true;
  const ipv4 = normalized.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/u);
  return ipv4?.[1] === '127';
}

function sourceHrefs(html) {
  const rendered = removeNonRenderedContent(html);
  const sections = rendered.match(/<section\b[^>]*>[\s\S]*?<\/section\s*>/gi) ?? [];
  const hrefs = [];

  for (const section of sections) {
    const openingTag = startTags(section, 'section')[0];
    if (!openingTag || attributes(openingTag).get('data-service-section') !== 'sources') continue;

    for (const tag of startTags(section, 'a')) {
      const href = attributes(tag).get('href') ?? '';
      try {
        const url = new URL(href);
        if (url.protocol === 'https:' && !isReservedSourceHostname(url.hostname)) hrefs.push(url.href);
      } catch {
        // Relative and malformed links are not source references.
      }
    }
  }

  return [...new Set(hrefs)];
}

function provenanceMarkerTexts(html) {
  const rendered = removeNonRenderedContent(html);
  const paragraphs = rendered.match(/<p\b[^>]*>[\s\S]*?<\/p\s*>/gi) ?? [];
  return paragraphs.flatMap((paragraph) => {
    const openingTag = startTags(paragraph, 'p')[0];
    return openingTag !== undefined && attributes(openingTag).has('data-content-provenance')
      ? [visibleText(paragraph)]
      : [];
  });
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

async function jsonFiles(root) {
  const entries = await readdir(root, { withFileTypes: true });
  const files = await Promise.all(
    entries.map((entry) => {
      const path = resolve(root, entry.name);
      return entry.isDirectory() ? jsonFiles(path) : [path];
    }),
  );
  return files.flat().filter((path) => extname(path).toLowerCase() === '.json').sort();
}

async function generatedInventory(root) {
  let files;
  try {
    files = await jsonFiles(root);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return new Map();
    throw error;
  }

  const inventory = new Map();
  for (const file of files) {
    const path = relative(resolve(root), file).split(sep).join('/');
    const document = JSON.parse(await readFile(file, 'utf8'));
    const wordCount = Number.isInteger(document.wordCount) ? document.wordCount : undefined;
    const entry = (kind) => ({ kind, wordCount });
    let match;

    if ((match = path.match(/^services\/([^/]+)\.json$/i))) {
      inventory.set(`services/${match[1]}/index.html`, entry('service'));
    } else if ((match = path.match(/^regions\/([^/]+)\.json$/i))) {
      inventory.set(`regions/${match[1]}/index.html`, entry('region'));
    } else if ((match = path.match(/^cities\/([^/]+)\.json$/i))) {
      inventory.set(`villes/${match[1]}/index.html`, entry('city'));
    } else if ((match = path.match(/^local-pages\/([^/]+)--([^/]+)\.json$/i))) {
      inventory.set(`services/${match[1]}/${match[2]}/index.html`, entry('local'));
    }
  }
  return inventory;
}

export async function scanDist(root = resolve('dist'), { generatedRoot = resolve('pipeline/generated') } = {}) {
  const absoluteRoot = resolve(root);
  const files = await htmlFiles(absoluteRoot);
  const generatedPages = await generatedInventory(resolve(generatedRoot));
  const generationConfig = JSON.parse(await readFile(generationConfigPath, 'utf8'));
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

    const generatedPage = generatedPages.get(path);
    if (generatedPage) {
      const { kind: generatedKind, wordCount: generatedWordCount } = generatedPage;
      const minimum = generationConfig.wordRanges[generatedKind].min;
      const maximum = generationConfig.wordRanges[generatedKind].max;
      const words = visibleWordCount(html);
      if (words < minimum) {
        errors.push(`${path}: visible word count ${words} is below generated ${generatedKind} minimum ${minimum}`);
      }
      if (generatedWordCount !== undefined && generatedWordCount > maximum) {
        errors.push(`${path}: generated ${generatedKind} word count ${generatedWordCount} exceeds maximum ${maximum}`);
      }
      if ((generatedKind === 'service' || generatedKind === 'local') && sourceHrefs(html).length < 2) {
        errors.push(`${path}: at least two distinct HTTPS source links are required for generated content`);
      }
      const provenanceMarkers = provenanceMarkerTexts(html);
      if (
        (generatedKind === 'region' || generatedKind === 'city' || generatedKind === 'local') &&
        !provenanceMarkers.some((text) => text === censusProvenanceLabel)
      ) {
        errors.push(`${path}: Statistics Canada Census 2021 provenance is required for generated content`);
      }
      if (generatedKind === 'service' && provenanceMarkers.length > 0) {
        errors.push(`${path}: generated service page must not contain data provenance`);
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
