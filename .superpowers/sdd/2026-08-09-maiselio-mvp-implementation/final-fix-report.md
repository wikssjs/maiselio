# Rapport final-fix — MVP Maiselio

Date : 2026-08-10
Branche : `feature/maiselio-mvp`
Statut : terminé, vérifié, committé; aucun push, merge ou déploiement effectué.

## Livrable et hashes

- Commit fonctionnel : `018f890e50ae43c1d95726e7cc6baf6f0d26af06`
- Arbre Git du commit fonctionnel : `4352d4c68c7794d83b0941ca4b774fde914b5eeb`
- `package-lock.json` SHA-256 : `6C08CF2F01E2873E2A1ABC15F3F9EF8427EACC67731EE91B63F23EE40269908A`
- `src/content/local-pages.json` SHA-256 : `870459846CC20A70864A177CF547F335FDB40C1E9CBE0F958C9FDFEA11F898CD`
- Worker généré `dist/server/entry.mjs` SHA-256 : `4A8DB6A398B518EFF04F4FA870D5673292CB293DE46D5991F077D5FAF4E0FF5C`

## Correctifs livrés

### C1 — destinations Soumission Rénovation

Les quatre destinations fournies ont remplacé les placeholders, caractère pour
caractère. `buildPartnerUrl` continue d'imposer `utm_campaign=jb`, conserve les
paramètres préexistants et conserve le fragment. Les tests couvrent maintenant
les quatre services ainsi que le cas `?slug=accueil#p-0`.

### I1 — release et déploiement Worker+Assets

- Wrangler `4.120.0` est une devDependency verrouillée.
- `npm run qa` exécute séquentiellement tests, check/build frais, puis
  `node scripts/scan-dist.mjs`.
- `npm run deploy` exécute QA puis la commande officielle `wrangler deploy`.
- Astro 7 et `@astrojs/cloudflare` génèrent `dist/server/wrangler.json`, puis le
  pointeur `.wrangler/deploy/config.json`; aucun ancien entrypoint
  `dist/_worker.js/index.js` n'a été ajouté.
- Le README part de Node 22.22.0, couvre l'installation verrouillée, le login et
  le déploiement Windows/macOS/Linux. Il interdit explicitement le simple upload
  statique et `wrangler pages deploy` pour préserver `/soumission/<service>/`.
- La procédure ne modifie pas `XDG_CONFIG_HOME` et ne crée pas de chemin avec
  un espace final. L'ancien cache généré `.wrangler ` a été supprimé; seul
  `.wrangler` (9 caractères) demeure.

### I2 — contenu local

Les 16 pages ont chacune une introduction et trois sections distinctes : 16/16
introductions uniques et 48/48 sections uniques. Le contenu relie réellement le
service au territoire par les permis, le type de bâtiment, les plex et
copropriétés, le bruit ou l'implantation, l'eau et le climat, l'accès et la
logistique, ou l'organisme compétent selon le cas.

Le schéma local utilise maintenant des sources structurées
`{ label, url, consultedAt }`, avec au moins deux références par page. Le rendu
affiche un libellé lisible, « Consultée le 10 août 2026 » et le domaine; il
n'affiche pas les identifiants de données internes.

### I3 — focus

Le focus visible est un double indicateur blanc + ink : anneau blanc de 3 px et
outline ink de 3 px avec offset. Le test CSS calcule les contrastes WCAG depuis
les vraies variables du fichier :

- ink `#10243e` sur blanc : `15,63:1`;
- blanc sur CTA bleu `#1463ff` : `4,93:1`.

Les deux dépassent `3:1`.

### M2 — stockage de session

La toute première lecture `sessionStorage.getItem` est protégée par `try/catch`.
Si le navigateur refuse l'accès, l'annuaire continue de fonctionner et conserve
son fallback vers la page service. Une régression exécute le script compilé avec
une lecture qui lance une exception.

### M1 — décision de périmètre conservée

Le sanitizer M1 n'a pas été modifié. Il ne supprime que les artefacts exacts
connus afin de ne pas détruire de contenu légitime. Le scan final du HTML généré
reste la protection de release.

## Sources officielles et primaires

Toutes les sources de contenu ci-dessous ont une date de consultation
`2026-08-10` dans les données. Les URL sont des pages précises, pas des pages
d'accueil.

### Déploiement

- [Astro — adaptateur Cloudflare](https://docs.astro.build/en/guides/integrations-guide/cloudflare/)
- [Astro — déployer sur Cloudflare Workers](https://docs.astro.build/en/guides/deploy/cloudflare/)
- [Cloudflare — Astro sur Workers](https://developers.cloudflare.com/workers/framework-guides/web-apps/astro/)
- [Cloudflare — commande Wrangler deploy](https://developers.cloudflare.com/workers/wrangler/commands/workers/#deploy)

### Toiture, permis et territoires

- [Ville de Montréal — Rénover un toit en pente](https://montreal.ca/demarches/renover-un-toit-en-pente)
- [Ville de Québec — Assistant-permis résidentiel](https://www.ville.quebec.qc.ca/services/assistant-permis/index.aspx)
- [Ville de Québec — Évacuation des eaux de pluie](https://www.ville.quebec.qc.ca/citoyens/reglements_permis/eau/evacuation_eaux_pluie.aspx)
- [Ville de Québec — Nuisances et neige sur les toitures](https://www.ville.quebec.qc.ca/citoyens/reglements_permis/nuisance.aspx)
- [Ville de Québec — Travaux sur une propriété](https://www.ville.quebec.qc.ca/citoyens/reglements_permis/travaux-propriete.aspx)
- [Ville de Laval — Rénovation résidentielle extérieure](https://www.laval.ca/reglements-permis/trouver-mon-permis/renovation-residentielle-exterieure/)
- [Ville de Laval — Débranchement des gouttières](https://www.laval.ca/reglements-permis/index-reglements/gouttiere/)
- [RBQ — Licence pour les travaux de rénovation](https://www.rbq.gouv.qc.ca/foire-aux-questions-faq/constructeur-proprietaire/licence/)
- [Québec.ca — Types de permis et certificats d'urbanisme](https://www.quebec.ca/habitation-territoire/amenagement-developpement-territoires/amenagement-territoire/guide-prise-decision-urbanisme/reglementation/reglement-permis-certificats-urbanisme/types-permis-certificats)

### Thermopompes

- [Ville de Montréal — Permis pour une thermopompe](https://montreal.ca/demarches/obtenir-un-permis-pour-installer-une-thermopompe-ou-un-appareil-de-climatisation)
- [Ville de Québec — Thermopompe et appareil de climatisation](https://www.ville.quebec.qc.ca/nous_joindre/311/banque-info/info.aspx?NoFiche=AC-000690)
- [Ville de Québec — Normes d'installation d'une thermopompe (2026)](https://www.ville.quebec.qc.ca/docs/reglementation/16_climatiseur_thermopompe.pdf)
- [Hydro-Québec — Programme LogisVert résidentiel](https://www.hydroquebec.com/residentiel/mieux-consommer/aides-financieres/logisvert/residentiel.html)
- [Hydro-Québec — Recherche de thermopompes efficaces](https://www.hydroquebec.com/residentiel/mieux-consommer/aides-financieres/logisvert/recherche-themopompes-efficaces.html)

### Fondations et excavation

- [Ville de Montréal — Obtenir un permis d'excavation](https://montreal.ca/demarches/obtenir-un-permis-dexcavation)
- [Ville de Laval — Permis de branchement](https://www.laval.ca/reglements-permis/trouver-mon-permis/branchement/)
- [Québec.ca — Isolation et étanchéité des fondations](https://www.quebec.ca/habitation-territoire/chauffage-consommation-energie/conseils-consommation-energie-maison/isolation-etancheite-ventilation/isolation)
- [Info-Excavation — Demande de localisation](https://www.info-ex.com/demande/demande-de-localisation/)

### Inspection et contexte résidentiel

- [RBQ — Faire inspecter une propriété](https://www.rbq.gouv.qc.ca/vous-etes/citoyen/achat-ou-construction-dune-propriete/faire-inspecter-une-propriete/)
- [OACIQ — L'inspection préachat](https://www.oaciq.com/fr/grand-public/acheter/guide-acheteur/acheteur-pendant-une-propriete-vous-interesse/acheteur-linspection/)
- [Statistique Canada — Profil du recensement de Montréal (2021)](https://www12.statcan.gc.ca/census-recensement/2021/dp-pd/prof/details/page.cfm?DGUIDlist=2021A00052466023&GENDERlist=1&HEADERlist=0&Lang=F&STATISTIClist=1&SearchText=montreal)
- [Statistique Canada — Profil du recensement de Québec (2021)](https://www12.statcan.gc.ca/census-recensement/2021/dp-pd/prof/details/page.cfm?DGUIDlist=2021A00052423027&Lang=F)
- [Statistique Canada — Profil du recensement de Gatineau (2021)](https://www12.statcan.gc.ca/census-recensement/2021/dp-pd/prof/details/Page.cfm?DGUIDlist=2021A00052481017&GENDERlist=1%2C2%2C3&HEADERlist=0&Lang=F&STATISTIClist=1%2C4&SearchText=gatineau)

### Portraits régionaux

- [Québec.ca — Portrait de la Capitale-Nationale](https://www.quebec.ca/gouvernement/portrait-quebec/geographie-territoire/regions-administratives/capitale-nationale)
- [Québec.ca — Portrait socioéconomique de la Montérégie](https://www.quebec.ca/gouvernement/ministeres-organismes/economie/publications/portraits-socioeconomiques/monteregie)
- [Québec.ca — Portrait socioéconomique des Laurentides](https://www.quebec.ca/gouvernement/ministeres-organismes/economie/publications/portraits-socioeconomiques/laurentides)

## Commandes et résultats

1. Baseline avant correctifs : `npm.cmd test` — 8 fichiers, 63 tests, succès.
2. Régressions RED ciblées — 5 échecs attendus : destinations placeholder,
   anciennes sources chaîne, lecture initiale storage non protégée, focus coral,
   sources sans libellé/date.
3. Régressions GREEN ciblées — 5 fichiers, 32 tests, succès.
4. `npm.cmd install --save-dev wrangler@latest` — lockfile mis à jour vers
   Wrangler `4.120.0`; audit : 0 vulnérabilité.
5. `npm.cmd ci` — 340 paquets installés depuis le lockfile; audit :
   0 vulnérabilité. Un premier essai a rencontré `EBUSY` parce qu'un ancien
   `astro dev --port 4322` du worktree gardait Miniflare ouvert; seul cet arbre
   de développement a été arrêté, puis l'installation a réussi.
6. Preuve finale fraîche, Node `v22.22.0` : `npm.cmd run qa` — 9 fichiers,
   68 tests; `astro check` sur 47 fichiers avec 0 erreur, 0 avertissement,
   0 hint; build Worker terminé; scan de 38 pages HTML dont 20 pages service,
   0 erreur.
7. `npm.cmd exec -- wrangler deploy --dry-run` — Wrangler `4.120.0` a suivi
   `.wrangler/deploy/config.json` vers `dist/server/wrangler.json`, joint
   14 modules Worker (618,81 KiB), lu 101 assets, produit un upload de
   640,39 KiB (163,23 KiB gzip) avec les bindings `SESSION`, `IMAGES` et
   `ASSETS`, puis a quitté sans publication.
8. Runtime local Wrangler : requête manuelle sans suivi de redirection vers
   `/soumission/toiture?utm_source=runtime-check` — statut `302`, destination
   `https://soumissionrenovation.ca/fr/formulaire/service/toiture-nonmetallique-exbardeaux?landing=&steps=&utm_campaign=jb`.
9. Audit contenu — 16 pages, 16 introductions uniques, 48 sections,
   48 sections uniques, 26 URL officielles/primaires uniques, date unique
   `2026-08-10`.
10. `git diff --check` — succès; aucun défaut d'espacement.

Le build lancé dans le sandbox restreint échouait uniquement lorsque Miniflare
ne pouvait ni ouvrir ses sockets locales ni écrire son registre Wrangler dans
le profil Windows. Le même pipeline exécuté avec les permissions normales du
poste a réussi deux fois; ce n'est pas un défaut du projet.

## Préoccupations restantes

- Aucun déploiement de production n'a été effectué : il faudra authentifier le
  bon compte Cloudflare et exécuter `npm run deploy`. Le dry-run et le runtime
  local prouvent le paquet Worker+Assets et la route dynamique, mais ne valident
  pas les droits du compte ou le routage DNS de production.
- Le Worker généré déclare `SESSION` (KV) et `IMAGES`; le compte de déploiement
  doit autoriser leur provisionnement/utilisation par Wrangler.
- Les règles, programmes et pages officielles externes peuvent évoluer après la
  date de consultation; une revue éditoriale périodique reste nécessaire.
- Le dossier `.wrangler ` supprimé était un cache généré malformé et n'est pas
  récupérable; aucun fichier source ou donnée métier n'a été supprimé.
- Aucun push ni merge n'a été exécuté.
