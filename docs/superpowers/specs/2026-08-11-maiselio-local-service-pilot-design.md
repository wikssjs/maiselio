# Pilote Maiselio service × ville — design

## Objectif

Étendre le pipeline local existant de Maiselio et générer un pilote de 35 pages, soit une page par service, avant d'autoriser les 2 625 combinaisons prévues (75 villes × 35 services).

## Sélection municipale

- Réutiliser le classificateur municipal existant de Prix Couvreur et Inspecto.
- Adapter les poids et seuils à la famille de chaque service.
- Retenir au maximum 75 villes par service.
- Ajouter un bonus de priorité aux combinaisons possédant un signal GSC, sans rendre GSC obligatoire.
- Importer depuis `MUN_2021_enrichi.csv` uniquement l'union des villes retenues; Luna ne produit ni ne corrige les statistiques municipales.

## Pilote de 35 pages

Les 35 services sont répartis également entre cinq profils territoriaux : Montréal, Québec, grande banlieue, ville moyenne et petite ville à potentiel. Saint-Lin–Laurentides représente le dernier profil. Chaque service apparaît exactement une fois.

Les jobs conservent le contrat existant :

- identifiant `local:{service}:{ville}`;
- dossier de recherche provincial du service;
- profil municipal déterministe;
- sortie `pipeline/generated/local-pages/{service}--{ville}.json`;
- route `/services/{service}/{ville}/`.

## Contrôles bornés

Une page est publiée dans le pilote seulement si elle respecte le schéma existant et les contrôles suivants :

- longueur et sections exigées;
- service, ville, région et provenance exacts;
- statistiques identiques au profil municipal;
- sources limitées au dossier approuvé du service;
- absence d'autre ville présentée comme territoire de la page;
- absence d'artefacts techniques, d'URL brute, de tableaux vides ou de clés JSON visibles;
- HTML final généré et route locale valide;
- signature de contenu distincte.

Les échecs sont isolés et rapportés. Ils ne déclenchent aucune boucle de régénération automatique.

## Déroulement

1. Étendre l'import municipal et construire les sélections 75 × service.
2. Matérialiser seulement les 35 jobs pilotes.
3. Exécuter Luna une fois sur ces 35 jobs.
4. Exécuter un contrôle automatique global et construire le site.
5. Présenter le nombre de pages acceptées et rejetées avant toute nouvelle génération.

## Hors périmètre

- Aucun nouvel appel Perplexity.
- Aucune génération des 175 ou 2 415 pages restantes sans nouvelle décision.
- Aucun changement aux sites Prix Couvreur ou Inspecto.
- Aucun agent secondaire ni boucle de revue répétée.
