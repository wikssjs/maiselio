import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Dossier } from '../pipeline/domain/schema';
import {
  CURATED_RESEARCH_OUTPUT_ROOT,
  compileCuratedResearchDossier,
  curatedResearchOutputPath,
  curationManifest,
  sha256Hex,
  type CurationService,
} from '../pipeline/domain/research-curation';
import { runResearchCurationCli } from '../pipeline/scripts/curate-research';

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));

function sourceDossier(slug = 'synthetic-service'): Dossier {
  return {
    id: `service:${slug}`,
    kind: 'service',
    slug,
    facts: Array.from({ length: 8 }, (_, index) => ({
      statement: `Fait source documenté numéro ${index + 1} pour le service synthétique québécois.`,
      sourceLabel: `Source officielle ${index % 2}`,
      sourceUrl: `https://example.com/source-${index % 2}`,
      publishedAt: index % 2 === 0 ? '2026-08-01' : null,
      consultedAt: '2026-08-11',
      scope: index % 2 === 0 ? 'Québec' : 'Ville de Montréal',
    })),
  };
}

function sourceBytes(dossier = sourceDossier()): Buffer {
  return Buffer.from(`${JSON.stringify(dossier, null, 2)}\n`, 'utf8');
}

function curationEntry(bytes = sourceBytes()): CurationService {
  return {
    slug: 'synthetic-service',
    sourceSha256: sha256Hex(bytes),
    approvedFactIds: [0, 1, 2, 4, 5, 7],
    rejected: [
      { factId: 3, reason: 'Dérive documentée hors du service synthétique.' },
      { factId: 6, reason: 'Portée municipale non établie pour ce fait.' },
    ],
    approvedSourceCount: 2,
    verdict: 'PASS',
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('versioned Perplexity curation manifest', () => {
  it('contains the exact 21 PASS decisions and complete 464/230 fact ledger', () => {
    expect(curationManifest.version).toBe(1);
    expect(curationManifest.services).toHaveLength(21);
    expect(new Set(curationManifest.services.map(({ slug }) => slug)).size).toBe(21);
    expect(curationManifest.services.flatMap(({ approvedFactIds }) => approvedFactIds)).toHaveLength(464);
    expect(curationManifest.services.flatMap(({ rejected }) => rejected)).toHaveLength(230);
    for (const service of curationManifest.services) {
      expect(service.verdict).toBe('PASS');
      expect(service.sourceSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(service.approvedSourceCount).toBeGreaterThanOrEqual(2);
    }
  });

  it('records the known green-loan and Ahuntsic scope defects as rejected', () => {
    const rejectedIds = (slug: string) =>
      curationManifest.services.find((service) => service.slug === slug)!.rejected.map(({ factId }) => factId);

    expect(rejectedIds('cuisine')).toContain(10);
    expect(rejectedIds('portes-fenetres')).toEqual(expect.arrayContaining([30, 31]));
    expect(rejectedIds('pavage')).toEqual(expect.arrayContaining([1, 2, 3, 4, 5, 6, 7]));
  });
});

describe('pure research curation compiler', () => {
  it('preserves the reports mixed zero-based and one-based complete ID contracts', () => {
    const bytes = sourceBytes();
    const zeroBased = compileCuratedResearchDossier(bytes, curationEntry(bytes));
    const oneBasedEntry = {
      ...curationEntry(bytes),
      approvedFactIds: [1, 2, 3, 5, 6, 8],
      rejected: [
        { factId: 4, reason: 'Dérive documentée hors du service synthétique.' },
        { factId: 7, reason: 'Portée municipale non établie pour ce fait.' },
      ],
    };
    const oneBased = compileCuratedResearchDossier(bytes, oneBasedEntry);

    expect(oneBased).toEqual(zeroBased);
  });

  it('keeps approved facts in original order without modifying any retained field', () => {
    const dossier = sourceDossier();
    const bytes = sourceBytes(dossier);
    const result = compileCuratedResearchDossier(bytes, curationEntry(bytes));

    expect(result).toEqual({ ...dossier, facts: [0, 1, 2, 4, 5, 7].map((factId) => dossier.facts[factId]) });
    expect(result.facts).toHaveLength(6);
    expect(new Set(result.facts.map(({ sourceUrl }) => sourceUrl)).size).toBe(2);
  });

  it('produces deterministic bytes for the same source and manifest decision', () => {
    const bytes = sourceBytes();
    const entry = curationEntry(bytes);

    const first = `${JSON.stringify(compileCuratedResearchDossier(bytes, entry), null, 2)}\n`;
    const second = `${JSON.stringify(compileCuratedResearchDossier(bytes, entry), null, 2)}\n`;

    expect(first).toBe(second);
  });

  it('refuses a stale source SHA before filtering facts', () => {
    const bytes = sourceBytes();
    const entry = { ...curationEntry(bytes), sourceSha256: '0'.repeat(64) };

    expect(() => compileCuratedResearchDossier(bytes, entry)).toThrow(/stale source sha/i);
  });

  it.each([
    ['missing', (entry: CurationService) => ({ ...entry, rejected: entry.rejected.slice(0, 1) }), /coverage/i],
    [
      'unknown',
      (entry: CurationService) => ({
        ...entry,
        rejected: [...entry.rejected, { factId: 99, reason: 'Unknown fact ID.' }],
      }),
      /unknown fact id/i,
    ],
    [
      'duplicate',
      (entry: CurationService) => ({ ...entry, approvedFactIds: [...entry.approvedFactIds, 0] }),
      /duplicate fact id/i,
    ],
    [
      'overlap',
      (entry: CurationService) => ({
        ...entry,
        rejected: [...entry.rejected, { factId: 0, reason: 'Conflicting decision.' }],
      }),
      /duplicate fact id/i,
    ],
  ])('refuses %s fact-ID coverage', (_case, mutate, expectedError) => {
    const bytes = sourceBytes();

    expect(() => compileCuratedResearchDossier(bytes, mutate(curationEntry(bytes)) as CurationService)).toThrow(
      expectedError,
    );
  });

  it('refuses curated output with fewer than six facts', () => {
    const bytes = sourceBytes();
    const entry = curationEntry(bytes);
    entry.approvedFactIds = [0, 1, 2, 4, 5];
    entry.rejected = [
      { factId: 3, reason: 'Rejected fact.' },
      { factId: 6, reason: 'Rejected fact.' },
      { factId: 7, reason: 'Rejected fact.' },
    ];

    expect(() => compileCuratedResearchDossier(bytes, entry)).toThrow(/at least 6 facts/i);
  });

  it('refuses curated output with fewer than two source URLs', () => {
    const dossier = sourceDossier();
    dossier.facts = dossier.facts.map((fact) => ({ ...fact, sourceUrl: 'https://example.com/only-source' }));
    const bytes = sourceBytes(dossier);
    const entry = { ...curationEntry(bytes), sourceSha256: sha256Hex(bytes), approvedSourceCount: 2 };

    expect(() => compileCuratedResearchDossier(bytes, entry)).toThrow(/at least 2 source urls/i);
  });

  it('refuses a mismatched approved source count', () => {
    const bytes = sourceBytes();
    const entry = { ...curationEntry(bytes), approvedSourceCount: 3 };

    expect(() => compileCuratedResearchDossier(bytes, entry)).toThrow(/approved source count mismatch/i);
  });
});

describe('bounded research curation CLI', () => {
  it('curates offline without an API key or network access', async () => {
    vi.stubEnv('PERPLEXITY_API_KEY', '');
    const fetchImpl = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('network must not be called');
    });
    const bytes = sourceBytes();
    const entry = curationEntry(bytes);
    const writes: Array<{ service: CurationService; dossier: Dossier }> = [];

    const exitCode = await runResearchCurationCli({
      argv: [],
      manifest: { version: 1, services: [entry] },
      readSource: async () => bytes,
      writeDossier: async (service, dossier) => writes.push({ service, dossier }),
      logger: { info: vi.fn(), error: vi.fn() },
    });

    expect(exitCode).toBe(0);
    expect(writes.map(({ service }) => service.slug)).toEqual(['synthetic-service']);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('compiles the complete selection before writing so stale input leaves no partial output', async () => {
    const firstBytes = sourceBytes(sourceDossier('first-service'));
    const first = { ...curationEntry(firstBytes), slug: 'first-service', sourceSha256: sha256Hex(firstBytes) };
    const stale = { ...curationEntry(), slug: 'stale-service', sourceSha256: '0'.repeat(64) };
    const writeDossier = vi.fn();

    const exitCode = await runResearchCurationCli({
      argv: [],
      manifest: { version: 1, services: [first, stale] },
      readSource: async (service) => (service.slug === 'first-service' ? firstBytes : sourceBytes()),
      writeDossier,
      logger: { info: vi.fn(), error: vi.fn() },
    });

    expect(exitCode).toBe(1);
    expect(writeDossier).not.toHaveBeenCalled();
  });

  it('compiles source bytes on the first run and no-ops byte-identically on the second run', async () => {
    const bytes = sourceBytes();
    const entry = curationEntry(bytes);
    const output = Buffer.from(`${JSON.stringify(compileCuratedResearchDossier(bytes, entry), null, 2)}\n`);
    const provenanceEntries = [{
      slug: entry.slug,
      mode: 'perplexity-curated' as const,
      sourceSha256: entry.sourceSha256,
      outputSha256: sha256Hex(output),
      approvedFactIds: entry.approvedFactIds,
    }];
    const writeDossier = vi.fn();

    expect(await runResearchCurationCli({
      manifest: { version: 1, services: [entry] }, provenanceEntries, readSource: async () => bytes, writeDossier,
      logger: { info: vi.fn(), error: vi.fn() },
    })).toBe(0);
    expect(writeDossier).toHaveBeenCalledOnce();
    writeDossier.mockClear();
    expect(await runResearchCurationCli({
      manifest: { version: 1, services: [entry] }, provenanceEntries, readSource: async () => output, writeDossier,
      logger: { info: vi.fn(), error: vi.fn() },
    })).toBe(0);
    expect(writeDossier).not.toHaveBeenCalled();
  });

  it('rejects a tampered purported output instead of trusting provenance', async () => {
    const bytes = sourceBytes();
    const entry = curationEntry(bytes);
    const output = Buffer.from(`${JSON.stringify(compileCuratedResearchDossier(bytes, entry), null, 2)}\n`);
    const tampered = Buffer.from(output);
    tampered[tampered.length - 2] = 0x20;
    const writeDossier = vi.fn();

    const exitCode = await runResearchCurationCli({
      manifest: { version: 1, services: [entry] },
      provenanceEntries: [{ slug: entry.slug, mode: 'perplexity-curated', sourceSha256: entry.sourceSha256,
        outputSha256: sha256Hex(output), approvedFactIds: entry.approvedFactIds }],
      readSource: async () => tampered, writeDossier, logger: { info: vi.fn(), error: vi.fn() },
    });

    expect(exitCode).toBe(1);
    expect(writeDossier).not.toHaveBeenCalled();
  });

  it('handles mixed source and already-curated services without rewriting the no-op output', async () => {
    const sourceA = sourceBytes(sourceDossier('source-service'));
    const sourceB = sourceBytes(sourceDossier('output-service'));
    const first = { ...curationEntry(sourceA), slug: 'source-service', sourceSha256: sha256Hex(sourceA) };
    const second = { ...curationEntry(sourceB), slug: 'output-service', sourceSha256: sha256Hex(sourceB) };
    const outputB = Buffer.from(`${JSON.stringify(compileCuratedResearchDossier(sourceB, second), null, 2)}\n`);
    const writeDossier = vi.fn();

    const exitCode = await runResearchCurationCli({
      manifest: { version: 1, services: [first, second] },
      provenanceEntries: [{ slug: second.slug, mode: 'perplexity-curated', sourceSha256: second.sourceSha256,
        outputSha256: sha256Hex(outputB), approvedFactIds: second.approvedFactIds }],
      readSource: async ({ slug }) => slug === first.slug ? sourceA : outputB,
      writeDossier, logger: { info: vi.fn(), error: vi.fn() },
    });

    expect(exitCode).toBe(0);
    expect(writeDossier).toHaveBeenCalledOnce();
    expect(writeDossier.mock.calls[0]![0].slug).toBe(first.slug);
  });

  it('refuses path traversal instead of resolving outside research services', () => {
    const entry = { ...curationEntry(), slug: '../escape' } as CurationService;

    expect(() => curatedResearchOutputPath(entry)).toThrow(/invalid curation service/i);
  });

  it('resolves production output only inside pipeline research services', () => {
    expect(CURATED_RESEARCH_OUTPUT_ROOT).toBe(join(projectRoot, 'pipeline', 'research', 'services'));
    for (const service of curationManifest.services) {
      expect(curatedResearchOutputPath(service)).toBe(join(CURATED_RESEARCH_OUTPUT_ROOT, `${service.slug}.json`));
    }
  });
});
