# Maiselio — catalogue complet, recherche intelligente et priorisation GSC

## Objectif

Faire de Maiselio le répertoire central des niches QC existantes : chaque famille de service possède un guide Québec complet et indexable, l’accueil permet de trouver rapidement un service, et les nouvelles pages locales sont choisies à partir des signaux GSC disponibles.

## Catalogue final

Le catalogue contient exactement 35 familles :

1. Agrandissement
2. Béton
3. Calfeutrage
4. Céramique
5. Chauffage
6. Clôture
7. Cuisine
8. Décontamination
9. Drain français
10. Électricité
11. Émondage
12. Excavation
13. Extermination
14. Fondations et fissures
15. Fosse septique
16. Foyer
17. Gouttières
18. Inspection de bâtiment
19. Isolation
20. Maçonnerie
21. Nettoyage de conduits
22. Pavage
23. Paysagement
24. Peinture
25. Piscine
26. Plancher
27. Plomberie
28. Porte de garage
29. Portes et fenêtres
30. Revêtement extérieur
31. Salle de bain
32. Sous-sol
33. Terrasse
34. Thermopompe et climatisation
35. Toiture

Déménagement et déneigement sont explicitement exclus. Les variantes existantes sont regroupées sous une seule famille : toiture/couvreur/bardeau/toiture plate; thermopompe/climatisation/installation/réparation/aérothermie; pavage/asphalte/pavé uni/commercial; salle de bain/douche; fondations/fissures.

## Sources d’inventaire

Le catalogue est l’union contrôlée de trois sources :

- configurations QC dans `engine_qc`;
- propriétés QC présentes dans `dashboard/gsc_export.json`;
- sites enrichis existants, notamment inspection de bâtiment.

Chaque famille conserve : un slug canonique, un nom public, une catégorie, des synonymes, les anciens domaines associés et une destination partenaire SR. Les destinations sont extraites en priorité des configurations et sorties existantes. La génération échoue avec la liste des familles incomplètes si une destination partenaire manque; aucun lien SR n’est inventé.

## Recherche intelligente

Le sélecteur actuel de l’accueil devient un champ autocomplete local :

- recherche à partir de deux caractères;
- comparaison insensible à la casse, aux accents et aux tirets;
- correspondance sur nom, slug, synonymes et variantes historiques;
- correspondance par préfixe ou sous-chaîne, sans fuzzy matching large;
- huit résultats maximum;
- ordre : correspondance exacte, préfixe, mot complet, puis sous-chaîne;
- clavier : flèches, Entrée, Échap et Tab;
- rôles ARIA de combobox/listbox et annonce du nombre de résultats;
- clic ou Entrée vers la page canonique `/services/{slug}/`;
- repli vers `/services/` si aucun résultat n’est choisi;
- aucun service externe, index distant, requête réseau ou dépendance de recherche.

Les synonymes permettent notamment : `clim`, `air climatisé` et `aérothermie` vers Thermopompe et climatisation; `bardeau`, `couvreur` et `toit plat` vers Toiture; `douche` vers Salle de bain; `asphalte` et `pavé uni` vers Pavage.

## Contenus indexables

Les quatre guides pilotes existants sont conservés. Les 31 familles restantes reçoivent :

1. un dossier de recherche Perplexity centré sur le service au Québec;
2. une validation structurelle et factuelle avant rédaction;
3. un guide GPT-5.6 Luna conforme au schéma existant;
4. des sources visibles et directement liées aux affirmations importantes;
5. la QA d’artefacts, de longueur, de langue et de provenance existante.

Une famille n’est ajoutée au sitemap et au répertoire public que lorsque son contenu généré est présent et valide. Le build Astro n’effectue aucun appel API. Avant tout lot payant, le dry-run affiche les identifiants, les appels Perplexity/Luna et les pages attendues; l’utilisateur approuve le lot.

## Export GSC détaillé

Le dashboard demeure propriétaire des identifiants Google. Son exporteur gagne un mode détaillé sur 365 jours qui produit un fichier JSON sans secret contenant :

- domaine/propriété;
- requête;
- page;
- clics;
- impressions;
- CTR;
- position moyenne;
- début et fin de la période;
- date de génération.

L’export cible seulement les propriétés QC retenues. Il respecte la pagination et les limites de l’API, indique explicitement lorsque Google ne retourne que les premières lignes disponibles et n’écrit jamais de jeton, compte ou secret dans l’export.

## Âge des sites

`sites_age.json` est actuellement mal formé près de la fin. Sa structure est corrigée sans changer les domaines ni les dates, puis validée comme JSON dans un test ciblé.

L’âge d’un domaine apporte du contexte au score GSC. Une fenêtre de 365 jours ne pénalise pas un domaine plus jeune : seules les données réellement disponibles sont agrégées. Les métriques brutes restent affichées; une valeur normalisée par mois actif peut servir à départager deux signaux proches.

## Détection des villes et priorisation locale

GSC ne fournit pas de dimension ville directe. Les villes sont donc détectées dans :

- le texte normalisé des requêtes;
- les segments de chemin des pages;
- les anciens slugs connus.

Chaque candidat doit correspondre à une municipalité ou un alias du CSV municipal canonique. Aucun nom de ville n’est accepté uniquement parce qu’un modèle le propose.

Le score d’une combinaison service × ville utilise les impressions, les clics, la position, la présence simultanée dans la requête et l’URL, ainsi qu’un ajustement selon les mois actifs. GSC est le mécanisme de sélection convenu pour les nouvelles pages locales de cette phase. Le résultat est un manifeste déterministe et révisable avant génération.

Les 16 pages locales existantes sont conservées. Les nouvelles pages locales utilisent le dossier de service déjà validé et le profil municipal déterministe; elles n’ajoutent pas de dossier Perplexity municipal.

## Architecture des données

- Un registre de services devient la source unique des 35 familles, synonymes, catégories, domaines historiques et redirections.
- Les pages, le répertoire, le footer et l’index de recherche lisent ce registre.
- Le manifeste GSC local est un artefact importé et validé, jamais chargé directement depuis le dashboard pendant un build.
- Le manifeste de pages locales est généré de manière déterministe à partir de l’export GSC, du registre de services, du CSV municipal et de l’âge des domaines.
- Les contenus générés restent des JSON versionnés sous `pipeline/generated`.

## Expérience des pages

Le design actuel de Maiselio, le nouveau logo, le header et le footer sont conservés. Le répertoire des services regroupe les 35 familles par catégories lisibles. L’accueil affiche un sous-ensemble populaire, puis donne accès au répertoire complet. Aucun avertissement spécial n’est ajouté aux services potentiellement urgents.

Les CTA continuent de passer par les routes internes `/soumission/{service}/`, puis la redirection partenaire existante avec les paramètres UTM établis. Le moteur de recherche ne pointe jamais directement vers SR.

## Tests et validation

- Validation stricte du registre des 35 services, slugs uniques, synonymes et destinations.
- Test de correction et de lecture de `sites_age.json`.
- Tests de l’export GSC avec clients simulés : période, pagination, champs, erreurs et absence de secrets.
- Tests de normalisation et détection municipale, y compris accents, homonymes et faux positifs.
- Tests du score et du manifeste local avec fixtures déterministes.
- Tests de recherche : accent, casse, préfixe, sous-chaîne, synonymes, ordre, limite de huit et clavier.
- Tests de routes, sitemap, canoniques, CTA, sources et artefacts pour les nouveaux guides.
- QA complète Astro et scanner de sortie sans appel réseau.

## Déploiement progressif

1. Registre complet, destinations SR et recherche.
2. Export GSC détaillé et manifeste local révisable.
3. Dry-run des 31 nouveaux dossiers et guides Québec.
4. Génération payante par lots contrôlés, avec validation avant Luna.
5. Dry-run des pages locales sélectionnées.
6. Génération Luna des pages locales, QA complète et prévisualisation.
7. Mise à jour du sitemap et déploiement uniquement lorsque tous les artefacts prévus sont valides.

## Critères d’acceptation

- Les 35 familles validées apparaissent dans le répertoire et sont trouvables depuis l’accueil.
- Aucun doublon historique ne crée une page concurrente.
- Chaque page service publiée contient un vrai guide Luna et des sources validées.
- Les liens SR proviennent d’une source existante et passent par la redirection interne.
- Le rapport GSC détaillé couvre jusqu’à 365 jours disponibles et ne contient aucun secret.
- Les nouvelles pages locales correspondent au manifeste GSC approuvé.
- Les contenus pilotes et pages existantes restent fonctionnels.
- Le build, les tests et le scanner réussissent sans appel API.
