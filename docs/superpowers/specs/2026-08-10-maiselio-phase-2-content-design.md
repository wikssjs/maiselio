# Maiselio — Phase 2 du contenu pilote

Date : 10 août 2026  
Statut : approuvé pour planification

## Objectif

Enrichir les 31 pages actuelles de Maiselio avec du contenu utile, local, récent et sourcé avant d'étendre le catalogue aux 35 à 40 services prévus.

Le pilote couvre :

- 4 pages de services : toiture, thermopompe, fondations et inspection de bâtiment;
- 5 pages régionales;
- 6 pages municipales;
- 16 pages service × territoire.

La génération d'images et l'expansion du catalogue ne font pas partie de ce pilote.

## Architecture retenue

Le pipeline suit deux étapes séparées :

1. Perplexity recherche et structure les faits récents avec leurs sources.
2. GPT rédige les contenus publiables uniquement à partir des dossiers factuels, des données municipales existantes et des consignes éditoriales.

Astro ne fait aucun appel API pendant son build. Il lit seulement les fichiers JSON finaux générés par le pipeline.

## Recherches Perplexity

Le pilote produit environ 15 dossiers factuels réutilisables :

- 4 dossiers de services;
- 5 dossiers régionaux;
- 6 dossiers municipaux.

Une recherche complémentaire service × territoire n'est lancée que lorsqu'une combinaison exige un fait absent des dossiers existants. Cette stratégie évite de repayer la même recherche pour chaque page.

Chaque fait sauvegardé comprend :

- l'affirmation factuelle;
- l'URL exacte;
- le nom de la source;
- la date de publication, lorsqu'elle est disponible;
- la date de consultation;
- le service ou territoire concerné.

Les sources gouvernementales, municipales, réglementaires et institutionnelles sont prioritaires. Les sources commerciales peuvent compléter un dossier, notamment pour des fourchettes de prix, mais ne doivent pas être présentées comme des règles officielles.

La recherche utilise au maximum 8 workers Perplexity.

## Rédaction GPT

GPT produit 31 contenus distincts. Une page locale reçoit :

- le dossier factuel du service;
- le dossier factuel du territoire;
- les données municipales déjà disponibles;
- le schéma JSON correspondant à son type de page;
- les règles de ton et de prudence de Maiselio.

GPT ne doit pas compléter une donnée manquante par supposition. Il reste général, reformule prudemment ou omet l'affirmation.

La rédaction peut utiliser jusqu'à 300 workers GPT, avec une limite de concurrence configurable pour éviter de changer le code. Les sorties déjà terminées sont ignorées lors d'une relance.

## Longueur et structure des pages

### Service provincial

Longueur cible : 1 500 à 2 200 mots.

Contenu : définition, prix, facteurs de coût, déroulement, sélection d'un entrepreneur, aides ou règles pertinentes, conseils et FAQ.

### Région

Longueur cible : 900 à 1 300 mots.

Contenu : contexte régional, climat et parc immobilier, particularités pertinentes aux quatre services, municipalités desservies et conseils locaux.

### Ville

Longueur cible : 900 à 1 300 mots.

Contenu : données municipales utiles, parc immobilier, contexte local, contraintes pertinentes et accès aux quatre services.

### Service × territoire

Longueur cible : 1 100 à 1 600 mots.

Contenu : intention commerciale locale, prix et facteurs de variation, enjeux locaux, travaux courants, préparation, comparaison des soumissions et FAQ.

Chaque sortie JSON contient au minimum : titre, introduction, sections structurées, contexte local, prix ou facteurs de coût lorsque justifiés, conseils pratiques, FAQ, métadonnées SEO et références utilisées.

Le volume total prévu est d'environ 35 000 à 48 000 mots uniques.

## Citations

Les pages affichent une section discrète « Sources et références » en bas. Les sources peuvent aussi être nommées naturellement dans le texte lorsqu'elles renforcent une affirmation réglementaire ou institutionnelle.

Les identifiants internes, hashes, champs `source_ids`, listes vides et autres métadonnées techniques ne doivent jamais être rendus dans la page.

## Arborescence du pipeline

```text
pipeline/
  config/
    services.json
    territories.json
    generation.json
  prompts/
    perplexity/
    gpt/
  scripts/
    research.ts
    write-content.ts
    generate-all.ts
  research/
    services/
    regions/
    cities/
  generated/
    services/
    regions/
    cities/
    local-pages/
  logs/
    manifest.json
```

Les clés API restent dans l'environnement utilisateur et ne sont jamais enregistrées dans Git.

## Reprise et erreurs

Le manifeste utilise seulement trois états : `pending`, `completed` et `failed`.

- Une relance ignore les sorties `completed` valides.
- Une erreur API ou JSON marque l'élément `failed` et laisse le reste du lot continuer.
- Une page insatisfaisante peut être régénérée en supprimant son JSON final puis en relançant la commande ciblée.
- Le dossier de recherche demeure réutilisable lors d'une nouvelle rédaction.

Il n'y a pas de boucle automatique de critique ou de réécriture.

## Validation minimale

Une sortie est acceptée lorsque :

- le JSON respecte son schéma;
- les champs requis et la longueur minimale sont présents;
- les affirmations factuelles importantes ont une référence connue;
- aucun artéfact technique visible n'est présent;
- la page locale correspond au bon service et au bon territoire;
- les titres et introductions ne sont pas dupliqués.

La validation ne teste pas les formulaires partenaires, les destinations externes ou le design déjà validé du MVP.

## Séquence d'exécution

1. Configurer les quatre services et les onze territoires pilotes.
2. Générer les quinze dossiers factuels avec Perplexity.
3. Examiner rapidement un dossier de chaque type.
4. Générer un contenu GPT de chaque type de page.
5. Vérifier ces quatre pages dans Astro.
6. Générer les 27 contenus restants.
7. Construire le site et effectuer le scan final des 31 pages.

Les appels payants complets ne commencent qu'après la vérification des exemples de chaque type.

## Critères de réussite

La phase pilote est réussie lorsque :

1. les 31 pages utilisent les nouveaux contenus structurés;
2. chaque page respecte la longueur de son type sans remplissage artificiel;
3. les faits locaux importants sont traçables vers leurs sources;
4. les textes service × territoire sont réellement distincts;
5. aucune donnée manquante n'est inventée;
6. une exécution interrompue reprend sans repayer les éléments terminés;
7. le build Astro et le scanner existant réussissent;
8. le pipeline reste assez simple pour être exploité manuellement par le propriétaire du projet.
