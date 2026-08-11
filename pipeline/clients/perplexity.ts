import { z } from 'zod';
import { buildResearchPrompt, RESEARCH_SYSTEM_PROMPT } from '../prompts/research';
import { dossierSchema, type Dossier, type ResearchJob } from '../domain/schema';

const DEFAULT_ENDPOINT = 'https://api.perplexity.ai/chat/completions';
const DEFAULT_MODEL = 'sonar-deep-research';
const DEFAULT_TIMEOUT_MS = 600_000;
const FORBIDDEN_SOURCE_HOSTS = ['wikipedia.org', 'wikidata.org'] as const;

function buildDossierResponseFormat(job: ResearchJob) {
  const factBudget = job.researchPolicy?.factBudget;
  return {
    type: 'json_schema',
    json_schema: {
      name: 'maiseliodossier',
      schema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          kind: { type: 'string', enum: ['service', 'region', 'city'] },
          slug: { type: 'string' },
          facts: {
            type: 'array',
            ...(factBudget === undefined ? {} : { minItems: factBudget.min, maxItems: factBudget.max }),
            items: {
              type: 'object',
              properties: {
                statement: { type: 'string' },
                sourceLabel: { type: 'string' },
                sourceUrl: { type: 'string' },
                publishedAt: { type: ['string', 'null'] },
                consultedAt: { type: 'string' },
                scope: { type: 'string' },
              },
              required: ['statement', 'sourceLabel', 'sourceUrl', 'publishedAt', 'consultedAt', 'scope'],
              additionalProperties: false,
            },
          },
        },
        required: ['id', 'kind', 'slug', 'facts'],
        additionalProperties: false,
      },
    },
  } as const;
}

const responseSchema = z.looseObject({
  choices: z
    .array(
      z.looseObject({
        message: z.looseObject({ content: z.string() }),
      }),
    )
    .min(1),
  search_results: z
    .array(
      z.looseObject({
        url: z.url(),
        date: z.string().optional(),
        last_updated: z.string().optional(),
      }),
    )
    .optional(),
});

type SearchResult = NonNullable<z.infer<typeof responseSchema>['search_results']>[number];

function formatZodIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => `${issue.path.length === 0 ? '<root>' : issue.path.map(String).join('.')}:${issue.code}`)
    .join(', ');
}

function sourcePolicyReason(dossier: Dossier): string | undefined {
  const hasForbiddenHost = dossier.facts.some(({ sourceUrl }) => {
    const hostname = new URL(sourceUrl).hostname.toLowerCase().replace(/\.+$/, '');
    return FORBIDDEN_SOURCE_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
  });
  return hasForbiddenHost ? 'source_policy:forbidden_host' : undefined;
}

function canonicalSourceUrl(value: string): string {
  const withoutFragment = value.split('#', 1)[0]!;
  const queryStart = withoutFragment.indexOf('?');
  const pathPart = queryStart === -1 ? withoutFragment : withoutFragment.slice(0, queryStart);
  const queryPart = queryStart === -1 ? '' : withoutFragment.slice(queryStart);
  return `${pathPart.replace(/\/$/, '')}${queryPart}`;
}

function normalizeSearchDate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const match = /^(\d{4}-\d{2}-\d{2})(?:$|T)/.exec(value);
  if (!match || Number.isNaN(Date.parse(value))) return undefined;
  const day = match[1]!;
  return new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day ? day : undefined;
}

function enrichPublishedDates(dossier: Dossier, searchResults: SearchResult[] | undefined): Dossier {
  if (!searchResults?.length) return dossier;

  return {
    ...dossier,
    facts: dossier.facts.map((fact) => {
      if (fact.publishedAt !== null) return fact;
      const factUrl = canonicalSourceUrl(fact.sourceUrl);
      const matches = searchResults.filter(({ url }) => canonicalSourceUrl(url) === factUrl);
      const publishedAt =
        matches.map(({ last_updated }) => normalizeSearchDate(last_updated)).find(Boolean) ??
        matches.map(({ date }) => normalizeSearchDate(date)).find(Boolean);
      return publishedAt ? { ...fact, publishedAt } : fact;
    }),
  };
}

function sourceGroundingReason(dossier: Dossier, searchResults: SearchResult[] | undefined): string | undefined {
  const groundedUrls = new Set((searchResults ?? []).map(({ url }) => canonicalSourceUrl(url)));
  return dossier.facts.every(({ sourceUrl }) => groundedUrls.has(canonicalSourceUrl(sourceUrl)))
    ? undefined
    : 'source_grounding:unmatched_url';
}

function approvedSourceReason(dossier: Dossier, job: ResearchJob): string | undefined {
  const approvedSources = job.researchPolicy?.approvedSources;
  if (!approvedSources) return undefined;

  const byUrl = new Map(approvedSources.map((source) => [source.url, source]));
  for (const fact of dossier.facts) {
    const approvedSource = byUrl.get(fact.sourceUrl);
    if (!approvedSource) return 'approved_source:not_allowlisted';
    if (fact.scope !== approvedSource.scope) return 'approved_source:scope_mismatch';
    if (fact.publishedAt !== approvedSource.publishedAt) return 'approved_source:date_mismatch';
  }
  return undefined;
}

function factBudgetReason(dossier: Dossier, job: ResearchJob): string | undefined {
  const budget = job.researchPolicy?.factBudget;
  if (!budget || (dossier.facts.length >= budget.min && dossier.facts.length <= budget.max)) return undefined;
  return `fact_budget:expected_${budget.min}_to_${budget.max}`;
}

export class PerplexityClientError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = 'PerplexityClientError';
  }
}

export type PerplexityClientOptions = {
  apiKey: string;
  model?: string;
  fetchImpl?: typeof fetch;
  endpoint?: string;
  timeoutMs?: number;
};

export class PerplexityClient {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly fetchImpl: typeof fetch;
  private readonly endpoint: string;
  private readonly timeoutMs: number;

  constructor({
    apiKey,
    model = DEFAULT_MODEL,
    fetchImpl = fetch,
    endpoint = DEFAULT_ENDPOINT,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  }: PerplexityClientOptions) {
    if (apiKey.trim() === '') throw new TypeError('A Perplexity API key is required.');
    if (model.trim() === '') throw new TypeError('A Perplexity model is required.');
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) throw new RangeError('Timeout must be a positive integer.');

    this.apiKey = apiKey;
    this.model = model;
    this.fetchImpl = fetchImpl;
    this.endpoint = endpoint;
    this.timeoutMs = timeoutMs;
  }

  async research(job: ResearchJob, signal?: AbortSignal): Promise<Dossier> {
    const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
    const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
    let response: Response;
    try {
      response = await this.fetchImpl(this.endpoint, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${this.apiKey}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          model: this.model,
          response_format: buildDossierResponseFormat(job),
          messages: [
            { role: 'system', content: RESEARCH_SYSTEM_PROMPT },
            { role: 'user', content: buildResearchPrompt(job) },
          ],
        }),
        signal: requestSignal,
      });
    } catch {
      if (timeoutSignal.aborted) {
        throw new PerplexityClientError(`Perplexity request timed out for job "${job.id}".`);
      }
      throw new PerplexityClientError(`Perplexity request failed for job "${job.id}".`);
    }

    if (!response.ok) {
      throw new PerplexityClientError(
        `Perplexity request failed with HTTP ${response.status} for job "${job.id}".`,
        response.status,
      );
    }

    let envelope: z.infer<typeof responseSchema>;
    try {
      envelope = responseSchema.parse(await response.json());
    } catch {
      throw new PerplexityClientError(`Perplexity returned an invalid response for job "${job.id}".`);
    }

    let candidate: unknown;
    try {
      candidate = JSON.parse(envelope.choices[0]!.message.content);
    } catch {
      throw new PerplexityClientError(`Perplexity returned invalid JSON for job "${job.id}".`);
    }

    let dossier: Dossier;
    try {
      dossier = dossierSchema.parse(candidate);
    } catch (error) {
      const issues = error instanceof z.ZodError ? ` (${formatZodIssues(error)})` : '';
      throw new PerplexityClientError(`Perplexity returned an invalid dossier for research "${job.id}"${issues}.`);
    }

    if (!job.researchPolicy?.approvedSources) {
      dossier = dossierSchema.parse(enrichPublishedDates(dossier, envelope.search_results));
    }

    if (dossier.id !== job.id || dossier.kind !== job.kind || dossier.slug !== job.slug) {
      throw new PerplexityClientError(`Perplexity returned a dossier for the wrong job "${job.id}".`);
    }

    const budgetReason = factBudgetReason(dossier, job);
    if (budgetReason) {
      throw new PerplexityClientError(
        `Perplexity returned a dossier outside the fact budget for research "${job.id}" (${budgetReason}).`,
      );
    }

    const approvedReason = approvedSourceReason(dossier, job);
    if (approvedReason) {
      throw new PerplexityClientError(
        `Perplexity returned a source outside the approved policy for research "${job.id}" (${approvedReason}).`,
      );
    }

    const sourceReason = sourcePolicyReason(dossier);
    if (sourceReason) {
      throw new PerplexityClientError(`Perplexity returned a forbidden source for research "${job.id}" (${sourceReason}).`);
    }

    const groundingReason = job.researchPolicy?.approvedSources?.length
      ? undefined
      : sourceGroundingReason(dossier, envelope.search_results);
    if (groundingReason) {
      throw new PerplexityClientError(
        `Perplexity returned an ungrounded source for research "${job.id}" (${groundingReason}).`,
      );
    }

    return dossier;
  }
}
