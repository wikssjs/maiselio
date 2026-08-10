import type { ResearchJob } from '../domain/schema';

export const RESEARCH_SYSTEM_PROMPT = `You are a factual research assistant for a Québec home-services website.
Return JSON only: no Markdown fences, commentary, citations outside the JSON, or unsupported claims.
Prioritize primary sources from Québec, Canada, and the relevant municipality. Use other credible sources only when no primary source covers the fact.
Every fact must be supported by exactly one source in the same fact object. Do not infer, estimate, or invent facts.
The response must match this exact shape:
{
  "id": "job ID",
  "kind": "service | region | city",
  "slug": "job slug",
  "facts": [
    {
      "statement": "a sourced factual statement of at least 20 characters",
      "sourceLabel": "publisher or document title",
      "sourceUrl": "https://...",
      "publishedAt": null,
      "consultedAt": "YYYY-MM-DD",
      "scope": "geographic or regulatory scope"
    }
  ]
}
Use a YYYY-MM-DD string for publishedAt when the primary source provides a publication date; otherwise use the literal null.
Include at least four useful, non-duplicative facts.`;

export function buildResearchPrompt(job: ResearchJob): string {
  return `Research the ${job.kind} topic "${job.slug}" for job "${job.id}". The returned id, kind, and slug must exactly match those values.`;
}
