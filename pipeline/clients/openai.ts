import { z } from 'zod';
import {
  dossierSchema,
  municipalProfileSchema,
  writingJobSchema,
  type Dossier,
  type GeneratedPage,
  type MunicipalProfile,
  type WritingJob,
} from '../domain/schema';
import { validateGeneratedPage } from '../domain/validate-page';
import { buildWritingPrompt, GENERATED_PAGE_JSON_SCHEMA, WRITING_SYSTEM_PROMPT } from '../prompts/writing';

const DEFAULT_ENDPOINT = 'https://api.openai.com/v1/responses';
const DEFAULT_MODEL = 'gpt-5-mini';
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
    dossierInputs: readonly Dossier[],
    signal?: AbortSignal,
    municipalProfileInput?: MunicipalProfile,
  ): Promise<GeneratedPage> {
    const job = writingJobSchema.parse(jobInput);
    const dossiers = dossierInputs.map((dossier) => dossierSchema.parse(dossier));
    const municipalProfile = municipalProfileInput
      ? municipalProfileSchema.parse(municipalProfileInput)
      : undefined;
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
            { role: 'user', content: buildWritingPrompt(job, dossiers, municipalProfile) },
          ],
          text: {
            format: {
              type: 'json_schema',
              name: 'generated_page',
              strict: true,
              schema: GENERATED_PAGE_JSON_SCHEMA,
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
      const suppliedSourceUrls = new Set(dossiers.flatMap(({ facts }) => facts.map(({ sourceUrl }) => sourceUrl)));
      if (page.sources.some(({ url }) => !suppliedSourceUrls.has(url))) {
        throw new OpenAIWriterError(`OpenAI returned a source absent from the supplied dossiers for job "${job.id}".`);
      }
      return page;
    } catch (error) {
      if (error instanceof OpenAIWriterError) throw error;
      throw new OpenAIWriterError(`OpenAI returned an invalid generated page for job "${job.id}".`);
    }
  }
}
