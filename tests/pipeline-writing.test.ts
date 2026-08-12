import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenAIWriter, OpenAIWriterError } from '../pipeline/clients/openai';
import { validateGeneratedPage, type PageValidationLimits } from '../pipeline/domain/validate-page';
import { getMunicipalProfile } from '../pipeline/domain/municipal-data';
import type { Dossier, GeneratedPageInput, WritingContext, WritingJob } from '../pipeline/domain/schema';
import { buildWritingPrompt, generatedPageJsonSchemaFor } from '../pipeline/prompts/writing';
import {
  runWriting,
  runWritingCli,
  type WritingRoots,
} from '../pipeline/scripts/write-content';

const temporaryDirectories: string[] = [];

const serviceJob: WritingJob = {
  id: 'service:toiture',
  kind: 'service',
  service: 'toiture',
  territory: null,
  wordRange: { min: 40, max: 500 },
};

const cityJob: WritingJob = {
  id: 'city:montreal',
  kind: 'city',
  service: null,
  territory: 'montreal',
  wordRange: { min: 40, max: 500 },
};

const localJob: WritingJob = {
  id: 'local:toiture:montreal',
  kind: 'local',
  service: 'toiture',
  territory: 'montreal',
  wordRange: { min: 40, max: 500 },
};

const limits: PageValidationLimits = { min: 40, max: 500 };

describe('writing prompt length targeting', () => {
  it.each([
    {
      kind: 'service',
      job: { id: 'service:toiture', kind: 'service', service: 'toiture', territory: null, wordRange: { min: 1400, max: 2200 } } satisfies WritingJob,
      hardMin: 1400, hardMax: 2200, targetMin: 1650, targetMax: 1870,
    },
    {
      kind: 'region',
      job: { id: 'region:montreal-region', kind: 'region', service: null, territory: 'montreal-region', wordRange: { min: 900, max: 1400 } } satisfies WritingJob,
      hardMin: 900, hardMax: 1400, targetMin: 1050, targetMax: 1150,
    },
    {
      kind: 'city',
      job: { id: 'city:montreal', kind: 'city', service: null, territory: 'montreal', wordRange: { min: 900, max: 1300 } } satisfies WritingJob,
      hardMin: 900, hardMax: 1300, targetMin: 1050, targetMax: 1150,
    },
    {
      kind: 'local',
      job: { id: 'local:toiture:montreal', kind: 'local', service: 'toiture', territory: 'montreal', wordRange: { min: 1100, max: 1750 } } satisfies WritingJob,
      hardMin: 1100, hardMax: 1750, targetMin: 1100, targetMax: 1200,
    },
  ] as const)(
    'gives $kind an inset target while retaining its hard validation range',
    ({ kind, job, hardMin, hardMax, targetMin, targetMax }) => {
      const profile = kind === 'service' ? undefined : getMunicipalProfile(job.territory)!;
      const context: WritingContext = {
        dossiers: kind === 'region' || kind === 'city' ? [] : [makeDossier('service', 'toiture')],
        ...(profile ? { municipalProfile: profile } : {}),
      };

      const prompt = buildWritingPrompt(job, context);

      expect(prompt).toContain(`Cible impérative : ${targetMin} à ${targetMax} mots au total`);
      expect(prompt).toContain(`Plage absolue de validation : ${hardMin} à ${hardMax} mots.`);
      expect(prompt).toContain(`Ne dépasse jamais ${hardMax} mots.`);
      expect(prompt).toMatch(/titres et corps des sections[\s\S]*questions et réponses de FAQ/i);
      if (kind === 'service') {
        expect(prompt).toMatch(/au plus 10 sections/i);
        expect(prompt).toMatch(/chaque corps de section[^.]*160 mots/i);
        expect(prompt).toMatch(/chaque réponse de FAQ[^.]*80 mots/i);
        expect(prompt).toMatch(/sources[^.]*uniquement[^.]*dossier/i);
        expect(prompt).toMatch(/sources[^.]*https/i);
      }
    },
  );
});

describe('writing prompt input boundaries', () => {
  it('adds canonical service identity without exposing municipal or unrelated dossier data to service writing', () => {
    const prompt = buildWritingPrompt(serviceJob, {
      dossiers: [makeDossier('service', 'toiture'), makeDossier('service', 'fondations')],
      municipalProfile: getMunicipalProfile('montreal')!,
    });

    expect(prompt).toContain('"name": "Toiture"');
    expect(prompt).toContain('"category": "Habitation"');
    expect(prompt).toContain('"synonyms"');
    expect(prompt).toContain('"couvreur"');
    expect(prompt).toContain('"id": "service:toiture"');
    expect(prompt).not.toContain('service:fondations');
    expect(prompt).not.toContain('municipalProfile');
    expect(prompt).not.toContain('Statistics Canada Census 2021');
  });

  it('keeps local writing limited to its matched service dossier plus municipal profile', () => {
    const prompt = buildWritingPrompt(localJob, {
      dossiers: [makeDossier('service', 'fondations'), makeDossier('service', 'toiture')],
      municipalProfile: getMunicipalProfile('montreal')!,
    });

    expect(prompt).toContain('"id": "service:toiture"');
    expect(prompt).not.toContain('service:fondations');
    expect(prompt).toContain('"municipalProfile"');
    expect(prompt).toContain('Statistics Canada Census 2021');
  });

  it('forbids interface and source-availability meta-facts in visible copy', () => {
    const prompt = buildWritingPrompt(serviceJob, {
      dossiers: [makeDossier('service', 'toiture')],
    });

    expect(prompt).toMatch(/aucun méta-fait[\s\S]*interface[\s\S]*page[\s\S]*formulaire/i);
    expect(prompt).toMatch(/sources fournies[\s\S]*dossier ne précise pas/i);
  });
});

describe('writing response source schema', () => {
  it('restricts service source URLs to HTTPS URLs supplied by its dossier', () => {
    const dossier = makeDossier('service', 'toiture');
    dossier.facts[0]!.sourceUrl = 'http://example.com/legacy';

    const schema = generatedPageJsonSchemaFor(serviceJob, { dossiers: [dossier] });
    const urlSchema = schema.properties.sources.items.properties.url;

    expect(urlSchema).toEqual({
      type: 'string',
      enum: dossier.facts.slice(1).map(({ sourceUrl }) => sourceUrl),
    });
  });
});

function makePage(job: WritingJob, suffix = ''): GeneratedPageInput {
  const municipalProfile = job.kind === 'service' ? undefined : getMunicipalProfile(job.territory);
  return {
    id: job.id,
    kind: job.kind,
    service: job.service,
    territory: job.territory,
    title: `Guide complet pour votre projet ${job.id} ${suffix}`,
    description: 'Description claire et suffisamment longue pour présenter le contenu de cette page locale.',
    intro: `Cette introduction explique les étapes utiles du projet avec une information locale vérifiable ${suffix}.`,
    sections: Array.from({ length: 4 }, (_, index) => ({
      heading: `Étape documentée ${index + 1} ${suffix}`,
      body: 'Cette section décrit une démarche prudente, les vérifications nécessaires et les questions à poser avant de choisir un professionnel qualifié.',
    })),
    faqs: Array.from({ length: 3 }, (_, index) => ({
      question: `Quelle vérification effectuer en priorité ${index + 1}?`,
      answer: 'Il faut confirmer la portée du mandat, les documents requis et les limites du devis avant le début des travaux.',
    })),
    sources:
      job.kind === 'region' || job.kind === 'city'
        ? []
        : [
            { label: 'Source publique 1', url: 'https://example.com/toiture/1', consultedAt: '2026-08-10' },
            { label: 'Source publique 2', url: 'https://example.com/toiture/2', consultedAt: '2026-08-10' },
          ],
    ...(municipalProfile
      ? { dataProvenance: { label: municipalProfile.provenanceLabel, censusYear: municipalProfile.censusYear } }
      : {}),
  } as GeneratedPageInput;
}

function makeDossier(kind: Dossier['kind'], slug: string): Dossier {
  return {
    id: `${kind}:${slug}`,
    kind,
    slug,
    facts: Array.from({ length: 4 }, (_, index) => ({
      statement: `Fait public documenté numéro ${index + 1} pour le dossier ${slug}.`,
      sourceLabel: `Source publique ${index + 1}`,
      sourceUrl: `https://example.com/${slug}/${index + 1}`,
      publishedAt: null,
      consultedAt: '2026-08-10',
      scope: 'Québec',
    })),
  };
}

async function createRoots(): Promise<WritingRoots> {
  const directory = await mkdtemp(join(tmpdir(), 'maiselio-writing-'));
  temporaryDirectories.push(directory);
  return {
    research: join(directory, 'research'),
    generated: join(directory, 'generated'),
    manifest: join(directory, 'logs', 'writing-manifest.json'),
  };
}

async function writeDossier(roots: WritingRoots, dossier: Dossier): Promise<void> {
  const directory = dossier.kind === 'service' ? 'services' : dossier.kind === 'region' ? 'regions' : 'cities';
  const path = join(roots.research, directory, `${dossier.slug}.json`);
  await mkdir(join(roots.research, directory), { recursive: true });
  await writeFile(path, `${JSON.stringify(dossier)}\n`, 'utf8');
}

function openAIResponse(candidate: unknown, status = 200): Response {
  return new Response(
    JSON.stringify({
      id: 'resp_123',
      output: [
        { type: 'reasoning', summary: [] },
        { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(candidate) }] },
      ],
    }),
    { status, headers: { 'content-type': 'application/json', 'x-secret-header': 'do-not-log' } },
  );
}

async function captureOpenAIWriterError(
  job: WritingJob,
  context: WritingContext,
  candidate: unknown,
  apiKey: string,
): Promise<OpenAIWriterError> {
  const writer = new OpenAIWriter({
    apiKey,
    fetchImpl: vi.fn().mockResolvedValue(openAIResponse(candidate)),
  });

  try {
    await writer.write(job, context);
  } catch (error) {
    expect(error).toBeInstanceOf(OpenAIWriterError);
    return error as OpenAIWriterError;
  }
  throw new Error('Expected OpenAIWriter to reject invalid generated content.');
}

function unsupportedStructuredOutputFeatures(schema: unknown, path = '$'): string[] {
  if (Array.isArray(schema)) {
    return schema.flatMap((value, index) => unsupportedStructuredOutputFeatures(value, `${path}[${index}]`));
  }
  if (typeof schema !== 'object' || schema === null) return [];

  const unsupportedKeywords = new Set([
    'minLength',
    'maxLength',
    'allOf',
    'not',
    'dependentRequired',
    'dependentSchemas',
    'if',
    'then',
    'else',
  ]);
  const supportedFormats = new Set(['date-time', 'time', 'date', 'duration', 'email', 'hostname', 'ipv4', 'ipv6', 'uuid']);
  const findings: string[] = [];

  for (const [key, value] of Object.entries(schema)) {
    const currentPath = `${path}.${key}`;
    if (unsupportedKeywords.has(key)) findings.push(currentPath);
    if (key === 'format' && (typeof value !== 'string' || !supportedFormats.has(value))) {
      findings.push(`${currentPath}:${String(value)}`);
    }
    findings.push(...unsupportedStructuredOutputFeatures(value, currentPath));
  }
  return findings;
}

function strictObjectRequiredMismatches(schema: unknown, path = '$'): string[] {
  if (Array.isArray(schema)) {
    return schema.flatMap((value, index) => strictObjectRequiredMismatches(value, `${path}[${index}]`));
  }
  if (typeof schema !== 'object' || schema === null) return [];
  const record = schema as Record<string, unknown>;
  const findings: string[] = [];
  if (record.type === 'object' && typeof record.properties === 'object' && record.properties !== null) {
    const propertyKeys = Object.keys(record.properties as Record<string, unknown>).sort();
    const requiredKeys = Array.isArray(record.required) ? [...record.required].map(String).sort() : [];
    if (JSON.stringify(propertyKeys) !== JSON.stringify(requiredKeys)) findings.push(path);
  }
  for (const [key, value] of Object.entries(record)) {
    findings.push(...strictObjectRequiredMismatches(value, `${path}.${key}`));
  }
  return findings;
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
  vi.restoreAllMocks();
});

describe('generated page validation', () => {
  it('rejects content for the wrong territory', () => {
    expect(() => validateGeneratedPage({ ...makePage(cityJob), territory: 'quebec' }, cityJob, limits)).toThrow(
      /territory/i,
    );
  });

  it('rejects visible pipeline artifacts', () => {
    expect(() => validateGeneratedPage({ ...makePage(serviceJob), intro: 'source_ids:[abc]' }, serviceJob, limits)).toThrow(
      /artifact/i,
    );
  });

  it.each(['[1]', '[2][9]', '[ 12 ]'])(
    'rejects visible numeric citation markers: %s',
    (marker) => {
      const page = makePage(serviceJob);
      page.sections[0]!.body = `${page.sections[0]!.body} ${marker}`;

      expect(() => validateGeneratedPage(page, serviceJob, limits)).toThrow(/artifact/i);
    },
  );

  it.each([
    ['title', (page: GeneratedPageInput) => { page.title = 'Guide https://example.com/toiture interdit'; }],
    ['description', (page: GeneratedPageInput) => { page.description = 'Description avec http://example.com/toiture qui ne doit jamais être visible.'; }],
    ['intro', (page: GeneratedPageInput) => { page.intro = `${page.intro} https://example.com/toiture`; }],
    ['section heading', (page: GeneratedPageInput) => { page.sections[0]!.heading = 'Voir http://example.com/toiture'; }],
    ['section body', (page: GeneratedPageInput) => { page.sections[0]!.body = `${page.sections[0]!.body} https://example.com/toiture`; }],
    ['FAQ question', (page: GeneratedPageInput) => { page.faqs[0]!.question = 'Voir https://example.com/toiture?'; }],
    ['FAQ answer', (page: GeneratedPageInput) => { page.faqs[0]!.answer = `${page.faqs[0]!.answer} http://example.com/toiture`; }],
    ['source label', (page: GeneratedPageInput) => { page.sources[0]!.label = 'Source https://example.com/toiture'; }],
  ])('rejects a raw URL in visible %s prose', (_field, mutate) => {
    const page = makePage(serviceJob);
    mutate(page);

    expect(() => validateGeneratedPage(page, serviceJob, limits)).toThrow(/raw URL|visible prose|artifact/i);
  });

  it.each(['external commuters', 'externalCommutePercent', 'external_commute_percent'])(
    'rejects leaked municipal profile field label %s from visible prose',
    (fieldLabel) => {
      const page = makePage(cityJob);
      page.sections[0]!.body = `${page.sections[0]!.body} ${fieldLabel}`;

      expect(() => validateGeneratedPage(page, cityJob, limits)).toThrow(/profile field|artifact/i);
    },
  );

  it.each([
    ['source_ids:[abc]', /artifact/i],
    ['a3f51e92c06c4d9fbba1d2abfa34e124', /source hash|artifact/i],
    ['[]', /artifact|empty array/i],
  ])('rejects a visible pipeline artifact in a source label: %s', (label, expectedError) => {
    const page = makePage(serviceJob);
    const sources = [{ ...page.sources[0]!, label }, page.sources[1]!];

    expect(() => validateGeneratedPage({ ...page, sources }, serviceJob, limits)).toThrow(expectedError);
  });

  it('rejects thin content', () => {
    expect(() =>
      validateGeneratedPage(
        {
          ...makePage(serviceJob),
          intro: 'Introduction beaucoup trop courte.',
          sections: Array.from({ length: 4 }, (_, index) => ({
            heading: `Section ${index + 1}`,
            body: 'Texte valide mais bref pour ce test précis.',
          })),
          faqs: Array.from({ length: 3 }, (_, index) => ({
            question: `Question valide ${index + 1}?`,
            answer: 'Réponse valide mais volontairement courte pour le test.',
          })),
        },
        serviceJob,
        { min: 200, max: 500 },
      ),
    ).toThrow(/word count/i);
  });

  it('rejects an empty checklist field and empty arrays rendered as prose', () => {
    expect(() => validateGeneratedPage({ ...makePage(serviceJob), checklist: [] }, serviceJob, limits)).toThrow(
      /checklist|empty array/i,
    );
    expect(() => validateGeneratedPage({ ...makePage(serviceJob), intro: 'Conseils disponibles : []' }, serviceJob, limits)).toThrow(
      /artifact|empty array/i,
    );
  });

  it('rejects bare source hashes and fewer than two sources', () => {
    expect(() =>
      validateGeneratedPage(
        { ...makePage(serviceJob), intro: 'Référence interne a3f51e92c06c4d9fbba1d2abfa34e124 sans contexte.' },
        serviceJob,
        limits,
      ),
    ).toThrow(/source hash|artifact/i);
    expect(() => validateGeneratedPage({ ...makePage(serviceJob), sources: [] }, serviceJob, limits)).toThrow(/source/i);
  });

  it('requires two distinct sources', () => {
    const page = makePage(serviceJob);
    expect(() =>
      validateGeneratedPage({ ...page, sources: [page.sources[0]!, page.sources[0]!] }, serviceJob, limits),
    ).toThrow(/distinct sources/i);
  });

  it.each([cityJob, { ...cityJob, id: 'region:monteregie', kind: 'region', territory: 'monteregie' } as WritingJob])(
    'accepts $kind content with CSV provenance and zero linked sources',
    (job) => {
      expect(validateGeneratedPage(makePage(job), job, limits)).toMatchObject({ sources: [], dataProvenance: {
        label: 'Statistics Canada Census 2021', censusYear: 2021,
      } });
    },
  );

  it.each([cityJob, { ...cityJob, id: 'region:monteregie', kind: 'region', territory: 'monteregie' } as WritingJob])(
    'rejects $kind content without CSV provenance',
    (job) => {
      const { dataProvenance: _omitted, ...candidate } = makePage(job) as GeneratedPageInput & { dataProvenance?: unknown };
      expect(() => validateGeneratedPage(candidate, job, limits)).toThrow(/provenance/i);
    },
  );

  it('does not require CSV provenance on service pages', () => {
    expect(validateGeneratedPage(makePage(serviceJob), serviceJob, limits).dataProvenance).toBeUndefined();
  });

  it('rejects extra fields in the strict CSV provenance object', () => {
    const page = makePage(cityJob);
    expect(() =>
      validateGeneratedPage(
        { ...page, dataProvenance: { ...page.dataProvenance!, url: 'https://www.statcan.gc.ca/' } },
        cityJob,
        limits,
      ),
    ).toThrow(/unrecognized|provenance/i);
  });

  it('rejects a non-canonical CSV provenance label in the discriminated page schema', () => {
    const page = makePage(cityJob);
    expect(() =>
      validateGeneratedPage(
        { ...page, dataProvenance: { label: 'Statistics Canada Census 2021 — modified', censusYear: 2021 } },
        cityJob,
        limits,
      ),
    ).toThrow(/invalid generated page|provenance/i);
  });

  it.each([serviceJob, localJob])('rejects $kind content with fewer than two dossier-backed links', (job) => {
    const page = makePage(job);
    expect(() => validateGeneratedPage({ ...page, sources: page.sources.slice(0, 1) }, job, limits)).toThrow(
      /at least two sources/i,
    );
  });

  it('rejects duplicate section headings', () => {
    const page = makePage(serviceJob);
    const sections = [...page.sections];
    sections[1] = { ...sections[1]!, heading: `  ${sections[0]!.heading.toUpperCase()}  ` };

    expect(() => validateGeneratedPage({ ...page, sections }, serviceJob, limits)).toThrow(/duplicate section heading/i);
  });

  it('rejects duplicate title and intro signatures across a batch', () => {
    const signatures = new Set<string>();
    const batchLimits = { ...limits, signatures };
    validateGeneratedPage(makePage(serviceJob), serviceJob, batchLimits);

    expect(() =>
      validateGeneratedPage(
        {
          ...makePage(localJob),
          title: makePage(serviceJob).title,
          intro: makePage(serviceJob).intro,
        },
        localJob,
        batchLimits,
      ),
    ).toThrow(/duplicate title.*intro|signature/i);
  });

  it('derives wordCount and rejects a model-supplied wordCount', () => {
    const page = validateGeneratedPage(makePage(serviceJob), serviceJob, limits);
    expect(page.wordCount).toBeGreaterThanOrEqual(limits.min);
    expect(() => validateGeneratedPage({ ...makePage(serviceJob), wordCount: 1 }, serviceJob, limits)).toThrow(
      /wordCount|unrecognized/i,
    );
  });
});

describe('OpenAI Responses writer', () => {
  it('uses Luna by default with structured JSON output', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(openAIResponse(makePage(serviceJob)));
    const writer = new OpenAIWriter({ apiKey: 'test-key', fetchImpl });

    const page = await writer.write(serviceJob, { dossiers: [makeDossier('service', 'toiture')] });

    expect(page.wordCount).toBeGreaterThanOrEqual(serviceJob.wordRange.min);
    const request = fetchImpl.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(String(request.body));
    expect(body.model).toBe('gpt-5.6-luna');
    expect(body.text.format.type).toBe('json_schema');
    expect(body.text.format.strict).toBe(true);
    expect(body.text.format.schema.properties.sources.items.additionalProperties).toBe(false);
    expect(body.text.format.schema.properties.dataProvenance).toBeUndefined();
    expect(unsupportedStructuredOutputFeatures(body.text.format.schema)).toEqual([]);
    expect(strictObjectRequiredMismatches(body.text.format.schema)).toEqual([]);
    const prompt = JSON.stringify(body.input);
    expect(prompt).toContain('Fait public documenté numéro 1');
    expect(prompt).toMatch(/français.*Québec/i);
    expect(prompt).toMatch(/ne (?:jamais )?invent/i);
    expect(prompt).toMatch(/identifiants? internes?|source IDs?/i);
    expect(prompt).toMatch(/intelligence artificielle|être une IA/i);
    expect(prompt).toMatch(/chaque affirmation factuelle ou numérique[\s\S]*sourceUrl/i);
    expect(prompt).toMatch(/sources[\s\S]*pas un sous-ensemble facultatif/i);
    expect(prompt).toMatch(/omet[\s\S]*faits? non (?:sélectionnés?|étayés?)/i);
  });

  it('rejects malformed and model-supplied derived output before returning it', async () => {
    const malformedFetch = vi.fn().mockResolvedValue(openAIResponse({ message: 'pas une page' }));
    const malformedWriter = new OpenAIWriter({ apiKey: 'test-key', fetchImpl: malformedFetch });
    await expect(malformedWriter.write(serviceJob, { dossiers: [makeDossier('service', 'toiture')] })).rejects.toThrow(
      /invalid generated page/i,
    );

    const countedFetch = vi.fn().mockResolvedValue(openAIResponse({ ...makePage(serviceJob), wordCount: 1 }));
    const countedWriter = new OpenAIWriter({ apiKey: 'test-key', fetchImpl: countedFetch });
    await expect(countedWriter.write(serviceJob, { dossiers: [makeDossier('service', 'toiture')] })).rejects.toThrow(
      /invalid generated page/i,
    );
  });

  it('reports a safe raw-URL field path without echoing model content, URL or API key', async () => {
    const secret = 'MODEL_SECRET_RAW_URL_7f39';
    const apiKey = `sk-${secret}`;
    const candidate = makePage(serviceJob);
    candidate.sections[2]!.body = `${candidate.sections[2]!.body} https://private.example/${secret}`;

    const error = await captureOpenAIWriterError(
      serviceJob,
      { dossiers: [makeDossier('service', 'toiture')] },
      candidate,
      apiKey,
    );

    expect(error.message).toContain('(raw_url:sections.2.body)');
    expect(error.message).not.toContain(secret);
    expect(error.message).not.toContain(apiKey);
    expect(error.message).not.toContain('https://');
  });

  it('reports a safe profile-field path without echoing the invalid claim', async () => {
    const secret = 'MODEL_SECRET_PROFILE_FIELD_1ab4';
    const candidate = makePage(cityJob);
    candidate.intro = `${candidate.intro} externalCommutePercent ${secret}`;

    const error = await captureOpenAIWriterError(
      cityJob,
      { dossiers: [], municipalProfile: getMunicipalProfile('montreal')! },
      candidate,
      `sk-${secret}`,
    );

    expect(error.message).toContain('(profile_field_artifact:intro)');
    expect(error.message).not.toContain(secret);
    expect(error.message).not.toContain('externalCommutePercent');
  });

  it('reports a safe word-band diagnostic without echoing source labels or secrets', async () => {
    const secret = 'MODEL_SECRET_WORD_COUNT_88ac';
    const candidate = makePage(serviceJob);
    candidate.intro = 'Introduction suffisamment longue.';
    candidate.sections = Array.from({ length: 4 }, (_, index) => ({
      heading: `Section ${index + 1}`,
      body: `Contenuvalideetdocumente${index}`,
    }));
    candidate.faqs = Array.from({ length: 3 }, (_, index) => ({
      question: `Question${index + 1}?`,
      answer: `Reponsevalideetdocumentee${index}`,
    }));
    candidate.sources[0]!.label = secret;

    const error = await captureOpenAIWriterError(
      serviceJob,
      { dossiers: [makeDossier('service', 'toiture')] },
      candidate,
      `sk-${secret}`,
    );

    expect(error.message).toMatch(/\(word_count:\d+_outside_40-500\)/);
    expect(error.message).not.toContain(secret);
  });

  it('reports a safe provenance path without echoing the rejected label', async () => {
    const secret = 'MODEL_SECRET_PROVENANCE_2c0d';
    const candidate = makePage(cityJob);
    candidate.dataProvenance = { label: secret as 'Statistics Canada Census 2021', censusYear: 2021 };

    const error = await captureOpenAIWriterError(
      cityJob,
      { dossiers: [], municipalProfile: getMunicipalProfile('montreal')! },
      candidate,
      `sk-${secret}`,
    );

    expect(error.message).toContain('(provenance:dataProvenance.label)');
    expect(error.message).not.toContain(secret);
  });

  it('reports only a sanitized schema path and never the invalid response field value', async () => {
    const secret = 'MODEL_SECRET_SCHEMA_d913';
    const candidate = makePage(serviceJob);
    candidate.description = `${candidate.description} ${secret}`;
    candidate.sections[1]!.heading = '';

    const error = await captureOpenAIWriterError(
      serviceJob,
      { dossiers: [makeDossier('service', 'toiture')] },
      candidate,
      `sk-${secret}`,
    );

    expect(error.message).toContain('(schema:sections.1.heading)');
    expect(error.message).not.toContain(secret);
  });

  it('rejects a returned source that is absent from the supplied dossiers', async () => {
    const candidate = makePage(serviceJob);
    candidate.sources[1] = {
      label: 'Source inventée',
      url: 'https://invented.example/source',
      consultedAt: '2026-08-10',
    };
    const fetchImpl = vi.fn().mockResolvedValue(openAIResponse(candidate));
    const writer = new OpenAIWriter({ apiKey: 'test-key', fetchImpl });

    await expect(writer.write(serviceJob, { dossiers: [makeDossier('service', 'toiture')] })).rejects.toThrow(/supplied dossiers/i);
  });

  it.each([cityJob, { ...cityJob, id: 'region:monteregie', kind: 'region', territory: 'monteregie' } as WritingJob])(
    'sends $kind profile provenance without claiming Perplexity researched the territory',
    async (job) => {
      const profile = getMunicipalProfile(job.territory!)!;
      const fetchImpl = vi.fn().mockResolvedValue(openAIResponse(makePage(job)));
      const writer = new OpenAIWriter({ apiKey: 'test-key', fetchImpl });

      await writer.write(job, { dossiers: [], municipalProfile: profile });

      const body = JSON.parse(String((fetchImpl.mock.calls[0]?.[1] as RequestInit).body));
      const prompt = JSON.stringify(body.input);
      expect(body.text.format.schema.required).toContain('dataProvenance');
      expect(body.text.format.schema.properties.dataProvenance.additionalProperties).toBe(false);
      expect(body.text.format.schema.properties.dataProvenance.properties.label.enum).toEqual([
        'Statistics Canada Census 2021',
      ]);
      expect(strictObjectRequiredMismatches(body.text.format.schema)).toEqual([]);
      expect(prompt).toContain('municipalProfile');
      expect(prompt).toContain('Statistics Canada Census 2021');
      expect(prompt).toMatch(/français québécois uniquement/i);
      expect(prompt).toMatch(/traduis[\s\S]*externalCommutePercent[\s\S]*navette/i);
      expect(prompt).toMatch(/aucun dossier Perplexity territorial/i);
      expect(prompt).toMatch(/sources.*tableau vide/i);
    },
  );

  it('sends a local page exactly one service dossier and its matching municipal profile', async () => {
    const profile = getMunicipalProfile('montreal')!;
    const fetchImpl = vi.fn().mockResolvedValue(openAIResponse(makePage(localJob)));
    const writer = new OpenAIWriter({ apiKey: 'test-key', fetchImpl });

    await writer.write(localJob, { dossiers: [makeDossier('service', 'toiture')], municipalProfile: profile });

    const prompt = JSON.stringify(JSON.parse(String((fetchImpl.mock.calls[0]?.[1] as RequestInit).body)).input);
    expect(prompt).toContain('service:toiture');
    expect(prompt).toContain('municipalProfile');
    expect(prompt).toContain('Statistics Canada Census 2021');
  });
});

describe('writing runner', () => {
  it('writes every page kind to the required output layout', async () => {
    const roots = await createRoots();
    const regionJob: WritingJob = {
      id: 'region:monteregie',
      kind: 'region',
      service: null,
      territory: 'monteregie',
      wordRange: limits,
    };
    const jobs = [serviceJob, regionJob, cityJob, localJob];
    await writeDossier(roots, makeDossier('service', 'toiture'));
    const writer = {
      write: vi.fn(async (job: WritingJob, context: WritingContext) => {
        expect(context.dossiers.map(({ id }) => id)).toEqual(
          job.kind === 'region' || job.kind === 'city' ? [] : ['service:toiture'],
        );
        expect(context.municipalProfile?.slug).toBe(job.kind === 'service' ? undefined : job.territory);
        return validateGeneratedPage(makePage(job, job.id), job, job.wordRange);
      }),
    };

    const summary = await runWriting({ jobs, writer, concurrency: 2, force: false, roots });

    expect(summary).toEqual({ completed: 4, skipped: 0, failed: 0 });
    await expect(readFile(join(roots.generated, 'services', 'toiture.json'), 'utf8')).resolves.toContain(serviceJob.id);
    await expect(readFile(join(roots.generated, 'regions', 'monteregie.json'), 'utf8')).resolves.toContain(regionJob.id);
    await expect(readFile(join(roots.generated, 'cities', 'montreal.json'), 'utf8')).resolves.toContain(cityJob.id);
    await expect(
      readFile(join(roots.generated, 'local-pages', 'toiture--montreal.json'), 'utf8'),
    ).resolves.toContain(localJob.id);
  });

  it('marks a missing dossier failed without calling OpenAI', async () => {
    const roots = await createRoots();
    const writer = { write: vi.fn() };

    const summary = await runWriting({ jobs: [localJob], writer, concurrency: 1, force: false, roots });

    expect(summary).toEqual({ completed: 0, skipped: 0, failed: 1 });
    expect(writer.write).not.toHaveBeenCalled();
    const manifest = JSON.parse(await readFile(roots.manifest, 'utf8'));
    expect(manifest[localJob.id].status).toBe('failed');
    expect(manifest[localJob.id].error).toMatch(/missing dossier/i);
  });

  it('calls city writing with zero dossiers and the canonical profile even when no territorial research exists', async () => {
    const roots = await createRoots();
    const writer = {
      write: vi.fn(async (job: WritingJob, context: WritingContext) => {
        expect(context.dossiers).toEqual([]);
        expect(context.municipalProfile).toMatchObject({ slug: 'montreal', censusYear: 2021 });
        return validateGeneratedPage(makePage(job), job, limits);
      }),
    };

    const summary = await runWriting({ jobs: [cityJob], writer, concurrency: 1, force: false, roots });

    expect(summary).toEqual({ completed: 1, skipped: 0, failed: 0 });
    expect(writer.write).toHaveBeenCalledOnce();
  });

  it('rejects fake provenance from an injected writer before persisting the page', async () => {
    const roots = await createRoots();
    const writer = {
      write: vi.fn(async () => ({
        ...makePage(cityJob),
        dataProvenance: { label: 'Recensement municipal non vérifié', censusYear: 2021 },
      })),
    };

    const summary = await runWriting({ jobs: [cityJob], writer, concurrency: 1, force: false, roots });

    expect(summary).toEqual({ completed: 0, skipped: 0, failed: 1 });
    await expect(readFile(join(roots.generated, 'cities', 'montreal.json'), 'utf8')).rejects.toThrow();
  });

  it('regenerates a completed territorial page whose persisted provenance no longer matches the profile', async () => {
    const roots = await createRoots();
    const firstWriter = { write: vi.fn(async () => makePage(cityJob)) };
    await runWriting({ jobs: [cityJob], writer: firstWriter, concurrency: 1, force: false, roots });

    const generatedPath = join(roots.generated, 'cities', 'montreal.json');
    const persisted = JSON.parse(await readFile(generatedPath, 'utf8'));
    persisted.dataProvenance.label = 'Statistics Canada Census 2021 — modified';
    await writeFile(generatedPath, `${JSON.stringify(persisted)}\n`, 'utf8');
    const writer = { write: vi.fn(async () => makePage(cityJob, 'régénéré')) };

    const summary = await runWriting({ jobs: [cityJob], writer, concurrency: 1, force: false, roots });

    expect(summary).toEqual({ completed: 1, skipped: 0, failed: 0 });
    expect(writer.write).toHaveBeenCalledOnce();
    await expect(readFile(generatedPath, 'utf8')).resolves.toContain('Statistics Canada Census 2021');
  });

  it('does not reserve a batch signature for a rejected writer result', async () => {
    const roots = await createRoots();
    await writeDossier(roots, makeDossier('service', 'toiture'));
    const sharedTitle = makePage(serviceJob).title;
    const sharedIntro = makePage(serviceJob).intro;
    const writer = {
      write: vi.fn(async (job: WritingJob) => {
        const input = { ...makePage(job, job.id), title: sharedTitle, intro: sharedIntro };
        const page = validateGeneratedPage(input, job, job.wordRange);
        return job.id === serviceJob.id ? { ...page, wordCount: 0 } : page;
      }),
    };

    const summary = await runWriting({
      jobs: [serviceJob, localJob],
      writer,
      concurrency: 1,
      force: false,
      roots,
      logger: { error: vi.fn() },
    });

    expect(summary).toEqual({ completed: 1, skipped: 0, failed: 1 });
  });

  it('rejects an injected writer source that is absent from the required dossier', async () => {
    const roots = await createRoots();
    await writeDossier(roots, makeDossier('service', 'toiture'));
    const writer = {
      write: vi.fn(async () => {
        const page = makePage(serviceJob);
        page.sources[1] = {
          label: 'Source inventée',
          url: 'https://invented.invalid/source',
          consultedAt: '2026-08-10',
        };
        return page;
      }),
    };

    const summary = await runWriting({ jobs: [serviceJob], writer, concurrency: 1, force: false, roots });

    expect(summary).toEqual({ completed: 0, skipped: 0, failed: 1 });
    await expect(readFile(join(roots.generated, 'services', 'toiture.json'), 'utf8')).rejects.toThrow();
  });

  it('regenerates a completed page when its persisted sources are absent from the current dossier', async () => {
    const roots = await createRoots();
    await writeDossier(roots, makeDossier('service', 'toiture'));
    const firstWriter = { write: vi.fn(async () => makePage(serviceJob)) };
    await runWriting({ jobs: [serviceJob], writer: firstWriter, concurrency: 1, force: false, roots });

    const changedDossier = makeDossier('service', 'toiture');
    changedDossier.facts = changedDossier.facts.map((fact, index) => ({
      ...fact,
      sourceUrl: `https://example.com/toiture-v2/${index + 1}`,
    }));
    await writeDossier(roots, changedDossier);
    const writer = {
      write: vi.fn(async () => ({
        ...makePage(serviceJob, 'mis à jour'),
        sources: changedDossier.facts.slice(0, 2).map((fact) => ({
          label: fact.sourceLabel,
          url: fact.sourceUrl,
          consultedAt: fact.consultedAt,
        })),
      })),
    };

    const summary = await runWriting({ jobs: [serviceJob], writer, concurrency: 1, force: false, roots });

    expect(summary).toEqual({ completed: 1, skipped: 0, failed: 0 });
    expect(writer.write).toHaveBeenCalledOnce();
  });

  it('skips a completed valid page unless force is enabled', async () => {
    const roots = await createRoots();
    await writeDossier(roots, makeDossier('service', 'toiture'));
    const firstWriter = {
      write: vi.fn(async () => validateGeneratedPage(makePage(serviceJob), serviceJob, limits)),
    };
    await runWriting({ jobs: [serviceJob], writer: firstWriter, concurrency: 1, force: false, roots });
    const writer = {
      write: vi.fn(async () => validateGeneratedPage(makePage(serviceJob, 'forcé'), serviceJob, limits)),
    };

    const skipped = await runWriting({ jobs: [serviceJob], writer, concurrency: 1, force: false, roots });
    const forced = await runWriting({ jobs: [serviceJob], writer, concurrency: 1, force: true, roots });

    expect(skipped).toEqual({ completed: 0, skipped: 1, failed: 0 });
    expect(forced).toEqual({ completed: 1, skipped: 0, failed: 0 });
    expect(writer.write).toHaveBeenCalledOnce();
  });
});

describe('writing CLI', () => {
  it('sends Luna when OPENAI_MODEL is absent', async () => {
    const roots = await createRoots();
    await writeDossier(roots, makeDossier('service', 'toiture'));
    const fetchImpl = vi.fn().mockResolvedValue(openAIResponse(makePage(serviceJob)));

    const exitCode = await runWritingCli({
      env: { OPENAI_API_KEY: 'test-key' },
      jobs: [serviceJob],
      roots,
      logger: { error: vi.fn(), info: vi.fn() },
      clientFactory: (options) => new OpenAIWriter({ ...options, fetchImpl }),
    });

    expect(exitCode).toBe(0);
    const request = fetchImpl.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(request.body)).model).toBe('gpt-5.6-luna');
  });

  it('preserves an explicit OPENAI_MODEL override in the request', async () => {
    const roots = await createRoots();
    await writeDossier(roots, makeDossier('service', 'toiture'));
    const fetchImpl = vi.fn().mockResolvedValue(openAIResponse(makePage(serviceJob)));

    const exitCode = await runWritingCli({
      env: { OPENAI_API_KEY: 'test-key', OPENAI_MODEL: 'custom-openai-model' },
      jobs: [serviceJob],
      roots,
      logger: { error: vi.fn(), info: vi.fn() },
      clientFactory: (options) => new OpenAIWriter({ ...options, fetchImpl }),
    });

    expect(exitCode).toBe(0);
    const request = fetchImpl.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(request.body)).model).toBe('custom-openai-model');
  });

  it('supports targeted force and rejects unknown IDs before creating a client', async () => {
    const roots = await createRoots();
    const logger = { error: vi.fn(), info: vi.fn() };
    const clientFactory = vi.fn();
    const unknownExit = await runWritingCli({
      argv: ['--id', 'local:inconnu:montreal'],
      env: { OPENAI_API_KEY: 'test-key' },
      jobs: [localJob],
      roots,
      logger,
      clientFactory,
    });
    expect(unknownExit).toBe(1);
    expect(clientFactory).not.toHaveBeenCalled();

    await writeDossier(roots, makeDossier('service', 'toiture'));
    const write = vi.fn(async () => validateGeneratedPage(makePage(localJob), localJob, limits));
    const targetedFactory = vi.fn(() => ({ write }));
    const exitCode = await runWritingCli({
      argv: ['--id', localJob.id, '--force'],
      env: { OPENAI_API_KEY: 'test-key' },
      jobs: [localJob],
      roots,
      logger,
      clientFactory: targetedFactory,
    });

    expect(exitCode).toBe(0);
    expect(write).toHaveBeenCalledOnce();
  });
});
