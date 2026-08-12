import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { generatedPageSchema, type GeneratedPageInput } from '../pipeline/domain/schema';
import { createGeneratedContentRepository } from '../src/domain/generated-content';
import { buildGeneratedFixturePages } from './helpers/generated-site';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));

const localPageInput = {
  id: 'local:toiture:montreal',
  kind: 'local',
  service: 'toiture',
  territory: 'montreal',
  title: 'Planifier une toiture durable a Montreal',
  description: 'Un guide local source pour documenter un projet de toiture residentielle a Montreal.',
  intro:
    'Avant de comparer des travaux de toiture a Montreal, documentez le batiment, les signes observes et les contraintes propres au chantier.',
  sections: [
    {
      heading: 'Observer le toit existant',
      body: 'Photographiez les surfaces visibles, notez les infiltrations et rassemblez les renseignements disponibles sur les travaux anterieurs avant la visite professionnelle.',
    },
    {
      heading: 'Decrire les contraintes du chantier',
      body: 'Indiquez les acces possibles, la proximite des voisins et les secteurs qui devront rester utilisables pendant toute la duree des travaux.',
    },
    {
      heading: 'Comparer une portee equivalente',
      body: 'Demandez que chaque proposition distingue clairement la preparation, les materiaux, la ventilation, la protection des lieux et le nettoyage final.',
    },
    {
      heading: 'Verifier avant de confirmer',
      body: 'Relisez les exclusions, les garanties et les responsabilites de chaque partie afin que la decision repose sur des renseignements comparables et explicites.',
    },
  ],
  faqs: [
    {
      question: 'Que faut-il photographier avant une evaluation?',
      answer: 'Conservez des vues generales du toit et des images des signes interieurs ou exterieurs qui motivent votre demande de verification.',
    },
    {
      question: 'Pourquoi transmettre le meme contexte aux professionnels?',
      answer: 'Un contexte identique facilite la comparaison de la portee proposee et permet de reperer plus facilement les exclusions entre les soumissions.',
    },
    {
      question: 'Comment approfondir les reperes du guide?',
      answer: 'Consultez les references affichees et faites confirmer leur application a votre batiment par un professionnel qualifie avant les travaux.',
    },
  ],
  sources: [
    {
      label: 'Ville de Montreal - Renovation residentielle',
      url: 'https://montreal.ca/sujets/renovation-residentielle',
      consultedAt: '2026-08-10',
    },
    {
      label: 'Regie du batiment du Quebec - Toitures',
      url: 'https://www.rbq.gouv.qc.ca/domaines-dintervention/batiment/',
      consultedAt: '2026-08-10',
    },
  ],
  dataProvenance: { label: 'Statistics Canada Census 2021', censusYear: 2021 },
} satisfies GeneratedPageInput;

const generatedLocalPage = generatedPageSchema.parse(localPageInput);

function generatedPage(kind: 'service' | 'region' | 'city') {
  const territory = kind === 'region' ? 'montreal-region' : 'montreal';
  const identity =
    kind === 'service'
      ? { id: 'service:toiture', kind, service: 'toiture', territory: null }
      : { id: `${kind}:${territory}`, kind, service: null, territory };

  return generatedPageSchema.parse({
    ...localPageInput,
    ...identity,
    title: `${localPageInput.title} - ${kind}`,
    sources: kind === 'service' ? localPageInput.sources : [],
    ...(kind === 'service' ? { dataProvenance: undefined } : {}),
  });
}

function visibleText(html: string): string {
  return html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replaceAll('&amp;', '&')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replace(/\s+/g, ' ');
}

describe('generated content repository', () => {
  it('prefers generated local content when present', () => {
    const repository = createGeneratedContentRepository({
      '../../pipeline/generated/local-pages/toiture--montreal.json': generatedLocalPage,
    });

    expect(repository.getGeneratedLocalPage('toiture', 'montreal')?.id).toBe('local:toiture:montreal');
  });

  it('returns undefined when generated content is absent', () => {
    const repository = createGeneratedContentRepository({});

    expect(repository.getGeneratedLocalPage('toiture', 'longueuil')).toBeUndefined();
    expect(repository.getGeneratedService('toiture')).toBeUndefined();
    expect(repository.getGeneratedRegion('montreal')).toBeUndefined();
    expect(repository.getGeneratedCity('montreal')).toBeUndefined();
  });

  it('indexes every generated page kind from the Task 4 output layout', () => {
    const repository = createGeneratedContentRepository({
      '../../pipeline/generated/services/toiture.json': generatedPage('service'),
      '../../pipeline/generated/regions/montreal-region.json': generatedPage('region'),
      '../../pipeline/generated/cities/montreal.json': generatedPage('city'),
      '../../pipeline/generated/local-pages/toiture--montreal.json': generatedLocalPage,
    });

    expect(repository.getGeneratedService('toiture')?.kind).toBe('service');
    expect(repository.getGeneratedRegion('montreal-region')?.kind).toBe('region');
    expect(repository.getGeneratedCity('montreal')?.kind).toBe('city');
    expect(repository.getGeneratedLocalPage('toiture', 'montreal')?.kind).toBe('local');
  });

  it('rejects generated source URLs that are not HTTPS', () => {
    const unsafePage = structuredClone(generatedLocalPage);
    unsafePage.sources[0].url = 'javascript:alert(1)';

    expect(() =>
      createGeneratedContentRepository({
        '../../pipeline/generated/local-pages/toiture--montreal.json': unsafePage,
      }),
    ).toThrow(/HTTPS/i);
  });

  it('rejects stale derived word counts and output-path identity mismatches', () => {
    expect(() =>
      createGeneratedContentRepository({
        '../../pipeline/generated/local-pages/toiture--montreal.json': {
          ...generatedLocalPage,
          wordCount: generatedLocalPage.wordCount + 1,
        },
      }),
    ).toThrow(/word count/i);

    expect(() =>
      createGeneratedContentRepository({
        '../../pipeline/generated/local-pages/toiture--quebec.json': generatedLocalPage,
      }),
    ).toThrow(/identity/i);
  });

  it('renders generated source labels and URLs without pipeline artifacts', () => {
    const renderedPages = buildGeneratedFixturePages({
      sourceRoot: projectRoot,
      documents: [
        { path: 'services/toiture.json', value: generatedPage('service') },
        { path: 'regions/montreal-region.json', value: generatedPage('region') },
        { path: 'cities/montreal.json', value: generatedPage('city') },
        { path: 'local-pages/toiture--montreal.json', value: generatedLocalPage },
      ],
      pages: [
        'dist/services/toiture/index.html',
        'dist/regions/montreal-region/index.html',
        'dist/villes/montreal/index.html',
        'dist/services/toiture/montreal/index.html',
      ],
    });

    for (const [path, rendered] of Object.entries(renderedPages)) {
      const text = visibleText(rendered);
      if (path.includes('/regions/') || path.includes('/villes/')) {
        expect(text).toContain('Recensement de 2021 — Statistique Canada');
        expect(rendered).not.toMatch(/href="[^"]*Statistics Canada Census 2021/i);
        expect(rendered).not.toContain('href="https://montreal.ca/sujets/renovation-residentielle"');
      } else {
        expect(rendered).toContain('href="https://montreal.ca/sujets/renovation-residentielle"');
        expect(rendered).toContain('href="https://www.rbq.gouv.qc.ca/domaines-dintervention/batiment/"');
        expect(text).toContain('Ville de Montreal - Renovation residentielle');
        expect(text).toContain('Regie du batiment du Quebec - Toitures');
      }
      expect(text).toContain('Observer le toit existant');
      expect(text).toContain(localPageInput.sections[0].body);
      expect(text).toContain('Que faut-il photographier avant une evaluation?');
      expect(text).not.toMatch(/source_ids|checklist\s*:\s*\[\s*\]|\[\s*\]/i);
    }
    expect(visibleText(renderedPages['dist/services/toiture/montreal/index.html'])).toContain(
      'Recensement de 2021 — Statistique Canada',
    );
    expect(visibleText(renderedPages['dist/villes/montreal/index.html'])).not.toContain('Publication progressive');
    expect(visibleText(renderedPages['dist/villes/montreal/index.html'])).not.toContain('manifeste éditorial');
  }, 120_000);

  it('leaves simulated production generated content and dist byte-for-byte unchanged', () => {
    const simulatedProject = mkdtempSync(join(projectRoot, '.generated-production-'));
    const productionGenerated = join(simulatedProject, 'pipeline/generated/services/toiture.json');
    const productionDist = join(simulatedProject, 'dist/services/toiture/index.html');
    const generatedSentinel = '{"production":"must-stay"}\n';
    const distSentinel = '<!doctype html><title>Production must stay</title>\n';

    try {
      cpSync(join(projectRoot, 'src'), join(simulatedProject, 'src'), { recursive: true });
      mkdirSync(join(simulatedProject, 'pipeline/domain'), { recursive: true });
      cpSync(
        join(projectRoot, 'pipeline/domain/schema.ts'),
        join(simulatedProject, 'pipeline/domain/schema.ts'),
      );
      cpSync(
        join(projectRoot, 'pipeline/domain/service-registry.ts'),
        join(simulatedProject, 'pipeline/domain/service-registry.ts'),
      );
      mkdirSync(join(simulatedProject, 'pipeline/config'), { recursive: true });
      cpSync(
        join(projectRoot, 'pipeline/config/service-registry.json'),
        join(simulatedProject, 'pipeline/config/service-registry.json'),
      );
      for (const file of ['astro.config.mjs', 'package.json', 'tsconfig.json']) {
        cpSync(join(projectRoot, file), join(simulatedProject, file));
      }
      mkdirSync(dirname(productionGenerated), { recursive: true });
      mkdirSync(dirname(productionDist), { recursive: true });
      writeFileSync(productionGenerated, generatedSentinel, 'utf8');
      writeFileSync(productionDist, distSentinel, 'utf8');

      const rendered = buildGeneratedFixturePages({
        sourceRoot: simulatedProject,
        documents: [{ path: 'services/toiture.json', value: generatedPage('service') }],
        pages: ['dist/services/toiture/index.html'],
      });

      expect(visibleText(rendered['dist/services/toiture/index.html'])).toContain(
        'Planifier une toiture durable a Montreal - service',
      );
      expect(readFileSync(productionGenerated, 'utf8')).toBe(generatedSentinel);
      expect(readFileSync(productionDist, 'utf8')).toBe(distSentinel);
    } finally {
      rmSync(simulatedProject, { recursive: true, force: true });
    }
  }, 120_000);
});
