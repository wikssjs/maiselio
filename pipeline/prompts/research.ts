import type { ResearchJob } from '../domain/schema';
import { serviceRegistry } from '../domain/service-registry';

export const RESEARCH_SYSTEM_PROMPT = `You are a factual research assistant for a Québec home-services website.
Return JSON only: no Markdown fences, commentary, citations outside the JSON, or unsupported claims.
Prioritize primary sources from Québec, Canada, and the relevant municipality. Use other credible sources only when no primary source covers the fact.
Source interdites lorsqu'une source gouvernementale, municipale ou institutionnelle existe : Wikipedia, Wikidata, encyclopédies, agrégateurs et résumés secondaires.
Every fact must be supported by exactly one source in the same fact object. Do not infer, estimate, or invent facts.
The response must match this exact shape:
{
  "id": "research ID",
  "kind": "service | region | city",
  "slug": "subject slug",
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
Pour publishedAt, copie la date exacte de publication ou de mise à jour visible dans la source au format YYYY-MM-DD. Utilise le littéral null seulement si aucune date de publication ou de mise à jour n'est visible; ne fournis jamais une date de référence inventée.
Include at least four useful, non-duplicative facts.`;

export function buildResearchPrompt(job: ResearchJob): string {
  const service = serviceRegistry.find(({ slug }) => slug === job.slug);
  const serviceMetadata = service
    ? { name: service.name, category: service.category, synonyms: service.synonyms }
    : { name: job.slug, category: 'Service résidentiel', synonyms: [] };
  const common = `Contexte : cette recherche de rénovation résidentielle concerne uniquement le service canonique « ${serviceMetadata.name} », dans la catégorie « ${serviceMetadata.category} » des services résidentiels au Québec. Ses synonymes de recherche sont ${JSON.stringify(serviceMetadata.synonyms)}; utilise-les uniquement pour trouver des sources sur ce même service. Elle doit fournir des faits concrets utiles aux propriétaires pour ce service précis.
Exclusion : ne traite jamais d'emploi, de carrières ni d'offres d'emploi, et ignore les sites de recrutement.
Règles de preuve :
- Pour chaque fait, sourceUrl doit être l'URL d'une page profonde qui contient directement le fait, jamais une page d'accueil, une page d'index ou une page de résultats de recherche.
- Remonte à la source primaire originale et retiens uniquement une affirmation qu'elle formule directement dans la portée exacte que tu inscris dans scope.
- Ne fais aucune extrapolation d'un prix de rénovation générale vers un service précis.
- N'ajoute aucune conclusion de marché ni aucun impact sur le bâtiment qui ne soit explicitement formulé par la source.
- Respecte la portée géographique exacte : un fait ou programme municipal ne devient jamais provincial ou régional.
- Si la source exacte est introuvable, omets le fait.
- Pour publishedAt, copie la date exacte visible de publication ou de mise à jour; sinon utilise null. N'invente jamais une date de référence.
- Produis des faits atomiques : ne mêle jamais une donnée sourcée à une recommandation ou une inférence.`;

  const assignment = `Rôle : produire un dossier de service réutilisable sur « ${serviceMetadata.name} » (${serviceMetadata.category}). Utilise les synonymes uniquement pour trouver les sources pertinentes, sans les traiter comme des services distincts. Recherche la réglementation applicable, les prix et facteurs de coût, les effets du climat, les matériaux pertinents, les programmes d'aides et les conseils pratiques pour les propriétaires.
Identité canonique du service (contexte seulement; ne pas ajouter ces champs au JSON) : ${JSON.stringify(serviceMetadata)}`;

  const metadata = JSON.stringify({ id: job.id, kind: job.kind, slug: job.slug });
  return `${common}\n${assignment}\nMetadata à recopier exactement dans le JSON : ${metadata}`;
}
