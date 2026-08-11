import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

type GeneratedFixtureDocument = {
  path: string;
  value: unknown;
};

type BuildGeneratedFixturePagesOptions = {
  sourceRoot: string;
  documents: readonly GeneratedFixtureDocument[];
  pages: readonly string[];
};

const testProjectRoot = fileURLToPath(new URL('../..', import.meta.url));
const astroBin = join(testProjectRoot, 'node_modules/astro/bin/astro.mjs');

function resolveWithin(root: string, path: string, label: string): string {
  const resolvedRoot = resolve(root);
  const resolvedPath = resolve(resolvedRoot, path);
  if (resolvedPath !== resolvedRoot && !resolvedPath.startsWith(`${resolvedRoot}${sep}`)) {
    throw new Error(`${label} path must stay inside its isolated root: "${path}".`);
  }
  return resolvedPath;
}

function copyFixtureProject(sourceRoot: string, fixtureRoot: string): void {
  cpSync(join(sourceRoot, 'src'), join(fixtureRoot, 'src'), { recursive: true });
  mkdirSync(join(fixtureRoot, 'pipeline/domain'), { recursive: true });
  mkdirSync(join(fixtureRoot, 'pipeline/config'), { recursive: true });
  for (const file of ['schema.ts', 'service-registry.ts']) {
    cpSync(join(sourceRoot, `pipeline/domain/${file}`), join(fixtureRoot, `pipeline/domain/${file}`));
  }
  cpSync(
    join(sourceRoot, 'pipeline/config/service-registry.json'),
    join(fixtureRoot, 'pipeline/config/service-registry.json'),
  );

  for (const file of ['astro.config.mjs', 'package.json', 'tsconfig.json']) {
    cpSync(join(sourceRoot, file), join(fixtureRoot, file));
  }

  const publicRoot = join(sourceRoot, 'public');
  if (existsSync(publicRoot)) cpSync(publicRoot, join(fixtureRoot, 'public'), { recursive: true });
}

export function buildGeneratedFixturePages({
  sourceRoot,
  documents,
  pages,
}: BuildGeneratedFixturePagesOptions): Readonly<Record<string, string>> {
  const fixtureParent = join(testProjectRoot, '.generated-content-test-workspaces');
  mkdirSync(fixtureParent, { recursive: true });
  const fixtureRoot = mkdtempSync(join(fixtureParent, 'site-'));

  try {
    copyFixtureProject(sourceRoot, fixtureRoot);

    const generatedRoot = join(fixtureRoot, 'pipeline/generated');
    for (const document of documents) {
      const outputPath = resolveWithin(generatedRoot, document.path, 'Generated document');
      mkdirSync(dirname(outputPath), { recursive: true });
      writeFileSync(outputPath, `${JSON.stringify(document.value, null, 2)}\n`, 'utf8');
    }

    execFileSync(process.execPath, [astroBin, 'build'], {
      cwd: fixtureRoot,
      env: { ...process.env, XDG_CONFIG_HOME: join(fixtureRoot, '.wrangler') },
      stdio: 'pipe',
    });

    return Object.fromEntries(
      pages.map((page) => {
        const outputPath = resolveWithin(join(fixtureRoot, 'dist'), relative('dist', page), 'Rendered page');
        return [page, readFileSync(outputPath, 'utf8')];
      }),
    );
  } finally {
    rmSync(fixtureRoot, { recursive: true, force: true });
    try {
      rmdirSync(fixtureParent);
    } catch {
      // Another isolated fixture may still be using the shared parent.
    }
  }
}
