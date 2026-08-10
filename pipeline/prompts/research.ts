import type { ResearchJob } from '../domain/schema';
import { getResearchTerritory } from '../domain/territories';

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
  const common = `Contexte : cette recherche concerne la rénovation résidentielle et les services résidentiels (home services) au Québec. Elle doit fournir des faits concrets utiles aux propriétaires et aux pages sur la toiture, la thermopompe, les fondations et l'inspection de bâtiment.
Exclusion : ne traite jamais d'emploi, de carrières ni d'offres d'emploi, et ignore les sites de recrutement.
Règles de preuve :
- Pour chaque fait, sourceUrl doit être l'URL d'une page profonde qui contient directement le fait, jamais une page d'accueil, une page d'index ou une page de résultats de recherche.
- Ne fais aucune extrapolation d'un prix de rénovation générale vers un service précis.
- N'ajoute aucune conclusion de marché ni aucun impact sur le bâtiment qui ne soit explicitement formulé par la source.
- Respecte la portée géographique exacte : un fait ou programme municipal ne devient jamais provincial ou régional.
- Si la source exacte est introuvable, omets le fait.
- Pour publishedAt, copie la date exacte visible de publication ou de mise à jour; sinon utilise null. N'invente jamais une date de référence.
- Produis des faits atomiques : ne mêle jamais une donnée sourcée à une recommandation ou une inférence.`;

  const territory = getResearchTerritory(job);
  const assignment =
    job.kind === 'service'
      ? `Rôle : produire un dossier de service réutilisable sur « ${job.slug} ». Recherche la réglementation applicable, les prix et facteurs de coût, les effets du climat, les matériaux pertinents, les programmes d'aides et les conseils pratiques pour les propriétaires.`
      : job.kind === 'region'
        ? `Rôle : produire un dossier régional réutilisable sur « ${territory!.name} », composé uniquement de données territoriales stables complémentaires : climat officiel; géographie et municipalités; statistiques de construction et de permis seulement lorsqu'un dataset officiel est clair.
Sources : utilise uniquement des sources primaires officielles — statcan.gc.ca, gouvernements, municipalités, organismes régionaux officiels et autres organismes officiels. Une exception exige l'absence totale d'une source officielle, explicitement justifiée; pour ce pilote, il vaut mieux omettre le fait.
Exclusion CSV 2021 : le fichier municipal canonique fournit déjà la population, le revenu médian, la propriété des ménages, la valeur médiane des logements ainsi que l'âge et le type des logements. Exclus explicitement ces champs de la recherche Perplexity; ne les duplique pas.
Contenu interdit : méta-faits sur la navigation, l'interface ou la recherche d'un portail; inclus seulement des caractéristiques du territoire.
Contenu interdit : prix de service; programmes ou aides; exigences de permis ou règlements techniques; distances, bruit ou emplacement d'appareils; toute règle dépendant d'un arrondissement. Une telle information relève du dossier de service ou doit être omise.`
        : `Rôle : produire un dossier municipal réutilisable sur « ${territory!.name} », composé uniquement de données territoriales stables complémentaires : climat officiel; géographie et municipalités; statistiques de construction et de permis seulement lorsqu'un dataset officiel est clair.
Sources : utilise uniquement des sources primaires officielles — statcan.gc.ca, gouvernements, municipalités, organismes régionaux officiels et autres organismes officiels. Une exception exige l'absence totale d'une source officielle, explicitement justifiée; pour ce pilote, il vaut mieux omettre le fait.
Exclusion CSV 2021 : le fichier municipal canonique fournit déjà la population, le revenu médian, la propriété des ménages, la valeur médiane des logements ainsi que l'âge et le type des logements. Exclus explicitement ces champs de la recherche Perplexity; ne les duplique pas.
Contenu interdit : méta-faits sur la navigation, l'interface ou la recherche d'un portail; inclus seulement des caractéristiques du territoire.
Contenu interdit : prix de service; programmes ou aides; exigences de permis ou règlements techniques; distances, bruit ou emplacement d'appareils; toute règle dépendant d'un arrondissement. Une telle information relève du dossier de service ou doit être omise.`;

  const territorialRules = territory
    ? `Ancrages géographiques acceptés : ${territory.acceptedGeographies.join('; ')}.
${
  territory.requireAllFactsAccepted
    ? 'Chaque fact doit avoir un scope qui contient explicitement une géographie acceptée.'
    : 'La majorité des facts doit avoir un scope qui contient explicitement une géographie acceptée.'
}
${
  territory.excludedGeographies.length > 0
    ? `Géographies exclues de tout scope : ${territory.excludedGeographies.join('; ')}.`
    : 'Aucune géographie exclue supplémentaire.'
}${territory.researchGuidance ? `\n${territory.researchGuidance}` : ''}`
    : '';

  const metadata = JSON.stringify({ id: job.id, kind: job.kind, slug: job.slug });
  return `${common}\n${assignment}${territorialRules ? `\n${territorialRules}` : ''}\nMetadata à recopier exactement dans le JSON : ${metadata}`;
}
