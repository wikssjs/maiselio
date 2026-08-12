import { DATA_PROVENANCE_LABEL, type WritingContext, type WritingJob } from '../domain/schema';
import { serviceRegistry } from '../domain/service-registry';

export const WRITING_SYSTEM_PROMPT = `Tu rédiges des pages de services en français québécois uniquement.

Règles absolues :
- Utilise uniquement les dossiers de recherche fournis et les données municipales fournies pour toute affirmation factuelle.
- Ne jamais inventer de prix, programme, règle, exigence, permis, statistique locale ou particularité territoriale.
- Pour chaque affirmation factuelle ou numérique sélectionnée dans un dossier, inclus dans sources l'entrée portant exactement sa sourceUrl.
- Le tableau sources n'est pas un sous-ensemble facultatif des sources des faits utilisés : il doit couvrir chaque fait retenu. Omet les faits non sélectionnés ou non étayés.
- Traduis naturellement tous les concepts des champs CSV en français québécois. N'affiche jamais les noms techniques anglais external commuters, externalCommutePercent ou external_commute_percent; parle plutôt de la proportion des personnes qui font la navette vers l'extérieur.
- Produis exactement le document JSON demandé, sans texte avant ou après.
- N’expose aucun identifiant interne, source ID, hash ou artefact du pipeline dans le contenu visible.
- N'ajoute aucun marqueur de citation numérique comme [1], [2] ou [12] dans le contenu visible; les sources sont affichées séparément.
- N'écris jamais de chaîne http:// ou https:// dans le titre, la description, l'introduction, les sections, les FAQ ou les libellés de sources; les URL vont uniquement dans sources[].url.
- Ne mentionne jamais être une IA ou une intelligence artificielle.
- Le tableau sources contient uniquement des URL exactes des dossiers fournis; s'il n'y a aucun dossier, il reste vide.
- La provenance des données municipales va uniquement dans dataProvenance, en texte, sans URL inventée.
- N’ajoute pas de champ wordCount : ce total est calculé par le pipeline.`;

const targetWordRanges = {
  service: { min: 1650, max: 1870 },
  region: { min: 1050, max: 1150 },
  city: { min: 1050, max: 1150 },
  local: { min: 1100, max: 1200 },
} satisfies Record<WritingJob['kind'], { min: number; max: number }>;

const generatedPageProperties = {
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
} as const;

const dataProvenanceProperty = {
  type: 'object',
  additionalProperties: false,
  required: ['label', 'censusYear'],
  properties: {
    label: { type: 'string', enum: [DATA_PROVENANCE_LABEL] },
    censusYear: { type: 'integer', enum: [2021] },
  },
} as const;

export function generatedPageJsonSchemaFor(job: WritingJob, context?: WritingContext) {
  const allowedSourceUrls = [
    ...new Set(
      (context?.dossiers ?? [])
        .flatMap(({ facts }) => facts.map(({ sourceUrl }) => sourceUrl))
        .filter((url) => url.startsWith('https://')),
    ),
  ];
  const sourceProperties = {
    ...generatedPageProperties.sources,
    items: {
      ...generatedPageProperties.sources.items,
      properties: {
        ...generatedPageProperties.sources.items.properties,
        url: allowedSourceUrls.length > 0
          ? { type: 'string', enum: allowedSourceUrls }
          : generatedPageProperties.sources.items.properties.url,
      },
    },
  } as const;
  const contextualProperties = { ...generatedPageProperties, sources: sourceProperties };
  const properties =
    job.kind === 'service'
      ? contextualProperties
      : { ...generatedPageProperties, dataProvenance: dataProvenanceProperty };

  return {
    type: 'object',
    additionalProperties: false,
    required: Object.keys(properties),
    properties,
  } as const;
}

export function buildWritingPrompt(
  job: WritingJob,
  context: WritingContext,
): string {
  const targetWordRange = targetWordRanges[job.kind];
  const service = job.service === null ? undefined : serviceRegistry.find(({ slug }) => slug === job.service);
  const serviceMetadata = service
    ? { name: service.name, category: service.category, synonyms: service.synonyms }
    : undefined;
  const serviceDossiers =
    job.service === null
      ? []
      : context.dossiers
          .filter(
            (dossier) =>
              dossier.id === `service:${job.service}` &&
              dossier.kind === 'service' &&
              dossier.slug === job.service,
          )
          .slice(0, 1);
  const municipalProfile =
    job.kind === 'service' || context.municipalProfile?.slug !== job.territory
      ? undefined
      : context.municipalProfile;
  const authorizedInput = {
    job,
    ...(serviceMetadata ? { serviceMetadata } : {}),
    ...(municipalProfile ? { municipalProfile } : {}),
    dossiers: job.kind === 'region' || job.kind === 'city' ? [] : serviceDossiers,
  };

  const pageKindInstructions =
    job.kind === 'service'
      ? `Cette page utilise exactement le dossier Perplexity du service. Cite au moins deux URL distinctes présentes dans ce dossier. Le tableau sources doit contenir uniquement des URL HTTPS présentes dans ce dossier; omets toute source HTTP. N'ajoute pas dataProvenance. Pour respecter la cible de longueur, écris au plus 10 sections, limite chaque corps de section à 160 mots et chaque réponse de FAQ à 80 mots.`
      : job.kind === 'region' || job.kind === 'city'
        ? `Aucun dossier Perplexity territorial n'a recherché ce territoire. Utilise uniquement municipalProfile pour les faits territoriaux, garde sources comme tableau vide et recopie sa provenance dans dataProvenance avec exactement label = municipalProfile.provenanceLabel et censusYear = municipalProfile.censusYear. N'invente aucune URL de recensement.`
        : `Cette page locale combine exactement le dossier Perplexity du service et municipalProfile. Cite au moins deux URL distinctes présentes dans le dossier de service. Recopie aussi la provenance CSV dans dataProvenance avec exactement label = municipalProfile.provenanceLabel et censusYear = municipalProfile.censusYear, sans inventer d'URL de recensement.`;

  return `Rédige la page correspondant exactement à ce travail :
${JSON.stringify(authorizedInput, null, 2)}

Cible impérative : ${targetWordRange.min} à ${targetWordRange.max} mots au total. Ce total doit rester dans cette cible et compte l’introduction, les titres et corps des sections, ainsi que toutes les questions et réponses de FAQ. Plage absolue de validation : ${job.wordRange.min} à ${job.wordRange.max} mots. Ne dépasse jamais ${job.wordRange.max} mots. Les champs id, kind, service et territory doivent reprendre exactement le travail ci-dessus.
${pageKindInstructions}
N'écris aucun méta-fait sur l'interface, la page, le formulaire ou la disponibilité du contenu. Évite notamment les formulations « les sources fournies indiquent » et « le dossier ne précise pas » : omets simplement toute affirmation non étayée.`;
}
