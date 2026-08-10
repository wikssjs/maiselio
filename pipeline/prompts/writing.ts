import type { Dossier, MunicipalProfile, WritingJob } from '../domain/schema';

export const WRITING_SYSTEM_PROMPT = `Tu rédiges des pages de services en français du Québec.

Règles absolues :
- Utilise uniquement les dossiers de recherche fournis et les données municipales fournies pour toute affirmation factuelle.
- Ne jamais inventer de prix, programme, règle, exigence, permis, statistique locale ou particularité territoriale.
- Produis exactement le document JSON demandé, sans texte avant ou après.
- N’expose aucun identifiant interne, source ID, hash ou artefact du pipeline dans le contenu visible.
- Ne mentionne jamais être une IA ou une intelligence artificielle.
- Cite au moins deux sources réellement présentes dans les dossiers fournis.
- N’ajoute pas de champ wordCount : ce total est calculé par le pipeline.`;

export const GENERATED_PAGE_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'id',
    'kind',
    'service',
    'territory',
    'title',
    'description',
    'intro',
    'sections',
    'faqs',
    'sources',
  ],
  properties: {
    id: { type: 'string' },
    kind: { type: 'string', enum: ['service', 'region', 'city', 'local'] },
    service: { anyOf: [{ type: 'string', pattern: '^[a-z0-9-]+$' }, { type: 'null' }] },
    territory: { anyOf: [{ type: 'string', pattern: '^[a-z0-9-]+$' }, { type: 'null' }] },
    title: { type: 'string' },
    description: { type: 'string' },
    intro: { type: 'string' },
    sections: {
      type: 'array',
      minItems: 4,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['heading', 'body'],
        properties: {
          heading: { type: 'string' },
          body: { type: 'string' },
        },
      },
    },
    faqs: {
      type: 'array',
      minItems: 3,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['question', 'answer'],
        properties: {
          question: { type: 'string' },
          answer: { type: 'string' },
        },
      },
    },
    sources: {
      type: 'array',
      minItems: 2,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['label', 'url', 'consultedAt'],
        properties: {
          label: { type: 'string' },
          url: { type: 'string' },
          consultedAt: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
        },
      },
    },
  },
} as const;

export function buildWritingPrompt(
  job: WritingJob,
  dossiers: readonly Dossier[],
  municipalProfile?: MunicipalProfile,
): string {
  const authorizedInput = {
    job,
    ...(municipalProfile ? { municipalProfile } : {}),
    dossiers,
  };

  const municipalInstructions = municipalProfile
    ? `

Le champ municipalProfile est un objet de données du Recensement de 2021. Garde son provenanceLabel comme libellé de provenance sans inventer d'URL. Les dossiers factuels et la provenance CSV demeurent des sources distinctes.`
    : '';

  return `Rédige la page correspondant exactement à ce travail :
${JSON.stringify(authorizedInput, null, 2)}

Respecte une longueur de ${job.wordRange.min} à ${job.wordRange.max} mots pour l’introduction, les sections et les FAQ. Les champs id, kind, service et territory doivent reprendre exactement le travail ci-dessus.
${municipalInstructions}`;
}
