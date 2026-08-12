import { z } from 'zod';
import {
  dossierSchema,
  municipalProfileSchema,
  writingJobSchema,
  type GeneratedPage,
  type WritingContext,
  type WritingJob,
} from '../domain/schema';
import { formatGeneratedPageValidationError, validateGeneratedPage } from '../domain/validate-page';
import { buildWritingPrompt, generatedPageJsonSchemaFor, WRITING_SYSTEM_PROMPT } from '../prompts/writing';

const DEFAULT_ENDPOINT = 'https://api.openai.com/v1/responses';
const DEFAULT_MODEL = 'gpt-5.6-luna';
const DEFAULT_TIMEOUT_MS = 120_000;

const responseSchema = z.looseObject({
  output_text: z.string().optional(),
  output: z
    .array(
      z.looseObject({
        content: z
          .array(
            z.looseObject({
              type: z.string(),
              text: z.string().optional(),
            }),
          )
          .optional(),
      }),
    )
    .optional(),
});

export class OpenAIWriterError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = 'OpenAIWriterError';
  }
}

export type OpenAIWriterOptions = {
  apiKey: string;
  model?: string;
  fetchImpl?: typeof fetch;
  endpoint?: string;
  timeoutMs?: number;
};

function extractOutputText(envelope: z.infer<typeof responseSchema>): string | undefined {
  if (envelope.output_text) return envelope.output_text;
  for (const item of envelope.output ?? []) {
    for (const content of item.content ?? []) {
      if (content.type === 'output_text' && content.text) return content.text;
    }
  }
  return undefined;
}

export class OpenAIWriter {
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
  }: OpenAIWriterOptions) {
    if (apiKey.trim() === '') throw new TypeError('An OpenAI API key is required.');
    if (model.trim() === '') throw new TypeError('An OpenAI model is required.');
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1) throw new RangeError('Timeout must be a positive integer.');
    this.apiKey = apiKey;
    this.model = model;
    this.fetchImpl = fetchImpl;
    this.endpoint = endpoint;
    this.timeoutMs = timeoutMs;
  }

  async write(
    jobInput: WritingJob,
    contextInput: WritingContext,
    signal?: AbortSignal,
  ): Promise<GeneratedPage> {
    const job = writingJobSchema.parse(jobInput);
    const context = parseWritingContext(job, contextInput);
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
          input: [
            { role: 'system', content: WRITING_SYSTEM_PROMPT },
            { role: 'user', content: buildWritingPrompt(job, context) },
          ],
          text: {
            format: {
              type: 'json_schema',
              name: 'generated_page',
              strict: true,
              schema: generatedPageJsonSchemaFor(job, context),
            },
          },
        }),
        signal: requestSignal,
      });
    } catch {
      if (timeoutSignal.aborted) throw new OpenAIWriterError(`OpenAI request timed out for job "${job.id}".`);
      throw new OpenAIWriterError(`OpenAI request failed for job "${job.id}".`);
    }

    if (!response.ok) {
      throw new OpenAIWriterError(`OpenAI request failed with HTTP ${response.status} for job "${job.id}".`, response.status);
    }

    let outputText: string | undefined;
    try {
      outputText = extractOutputText(responseSchema.parse(await response.json()));
    } catch {
      throw new OpenAIWriterError(`OpenAI returned an invalid response for job "${job.id}".`);
    }
    if (!outputText) throw new OpenAIWriterError(`OpenAI returned an invalid response for job "${job.id}".`);

    let candidate: unknown;
    try {
      candidate = JSON.parse(outputText);
    } catch {
      throw new OpenAIWriterError(`OpenAI returned invalid JSON for job "${job.id}".`);
    }

    try {
      const page = validateGeneratedPage(candidate, job, job.wordRange);
      const suppliedSourceUrls = new Set(
        context.dossiers.flatMap(({ facts }) => facts.map(({ sourceUrl }) => sourceUrl)),
      );
      if (page.sources.some(({ url }) => !suppliedSourceUrls.has(url))) {
        throw new OpenAIWriterError(`OpenAI returned a source absent from the supplied dossiers for job "${job.id}".`);
      }
      if (
        context.municipalProfile &&
        (page.dataProvenance?.label !== context.municipalProfile.provenanceLabel ||
          page.dataProvenance.censusYear !== context.municipalProfile.censusYear)
      ) {
        throw new OpenAIWriterError(`OpenAI returned invalid data provenance for job "${job.id}".`);
      }
      return page;
    } catch (error) {
      if (error instanceof OpenAIWriterError) throw error;
      const diagnostic = formatGeneratedPageValidationError(error);
      if (diagnostic) {
        throw new OpenAIWriterError(
          `OpenAI returned an invalid generated page for job "${job.id}" (${diagnostic}).`,
        );
      }
      throw new OpenAIWriterError(`OpenAI returned an invalid generated page for job "${job.id}".`);
    }
  }
}

function parseWritingContext(job: WritingJob, input: WritingContext): WritingContext {
  if (typeof input !== 'object' || input === null || !Array.isArray(input.dossiers)) {
    throw new TypeError(`Writing context is invalid for job "${job.id}".`);
  }
  const dossiers = input.dossiers.map((dossier) => dossierSchema.parse(dossier));
  const municipalProfile = input.municipalProfile
    ? municipalProfileSchema.parse(input.municipalProfile)
    : undefined;

  if (job.kind === 'service') {
    if (
      dossiers.length !== 1 ||
      dossiers[0]?.kind !== 'service' ||
      dossiers[0].slug !== job.service ||
      municipalProfile !== undefined
    ) {
      throw new TypeError(`Writing context does not match service job "${job.id}".`);
    }
  } else if (job.kind === 'region' || job.kind === 'city') {
    if (
      dossiers.length !== 0 ||
      municipalProfile?.slug !== job.territory ||
      municipalProfile.kind !== job.kind
    ) {
      throw new TypeError(`Writing context does not match ${job.kind} job "${job.id}".`);
    }
  } else if (
    dossiers.length !== 1 ||
    dossiers[0]?.kind !== 'service' ||
    dossiers[0].slug !== job.service ||
    municipalProfile?.slug !== job.territory
  ) {
    throw new TypeError(`Writing context does not match local job "${job.id}".`);
  }

  return { dossiers, ...(municipalProfile ? { municipalProfile } : {}) };
}
