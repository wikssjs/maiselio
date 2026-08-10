# Task 6A — Rapport d'implementation

## Resultat

La source canonique externe `MUN_2021_enrichi.csv` alimente maintenant 11 profils municipaux normalises avant toute redaction payante : 6 villes et 5 regions, tries par slug. Le CSV complet de 1 259 lignes reste hors de Maiselio et n'est jamais modifie.

- `loadCanonicalMunicipalCsv()` lit UTF-8/UTF-8-SIG, exige les 14 en-tetes et rejette les nombres invalides; une cellule numerique vide devient `null`.
- `buildPilotMunicipalProfiles()` separe explicitement `montreal` (ville) de `montreal-region` (region) et produit exactement les 11 slugs pilotes.
- L'importeur confine la source a la racine Empire-PSEO, confine la sortie a `pipeline/data`, puis reutilise `writeJsonAtomic()`.
- `content:write` et `content:all` transmettent le profil comme objet `municipalProfile` distinct, en conservant le troisieme argument `AbortSignal` des writers existants et en ajoutant le profil en quatrieme argument optionnel.
- Ville, region et page locale utilisent le profil de leur territoire; une page service recoit `undefined` et aucune mention municipale dans son prompt.
- Les prompts Perplexity territoriaux excluent explicitement population, revenu, propriete, valeur du logement, age et type des logements deja couverts par le CSV 2021.
- La provenance reste le libelle `Statistics Canada Census 2021`, separe des URLs des dossiers. Aucune URL canonique n'est inventee.

## Formules regionales

Les lignes sont groupees par `regadm|slug`. Une copie strictement identique est retiree; les fragments distincts d'une meme municipalite participent chacun une fois. Cette distinction est necessaire pour les slugs canoniques multi-fragments comme `hemmingford`, tout en empechant un vrai doublon de doubler les totaux.

- `population = somme(pop2021)`
- `ownerHouseholds = somme(nb_proprietaires)`
- `areaKm2 = somme(superficie_km2)`, sans arrondi metier supplementaire
- `densityPerKm2 = population / areaKm2`
- `inferredHouseholds(row) = ownerHouseholds / (ownerHouseholdPercent / 100)` seulement si les deux valeurs sont positives
- `ownerHouseholdPercent = somme(ownerHouseholds) / somme(inferredHouseholds) * 100`
- `singleDetachedPercent`, `pre1981HousingPercent` et `medianDwellingValue` : moyenne ponderee par `inferredHouseholds`
- `medianHouseholdIncome` et `externalCommutePercent` : moyenne ponderee par `population`

Chaque moyenne exclut du numerateur **et du poids** une ligne dont la valeur est `null`; `null` ne vaut jamais zero. Les comptes sont arrondis a l'entier, densites et pourcentages a une decimale, monnaies au dollar. Les revenus et valeurs regionales sont des indicateurs ponderes, pas des medianes regionales officielles.

## Valeurs exactes generees

Le CSV contient 1 259 lignes. Pour les cinq regions pilotes :

| Region | Lignes source | Cles `regadm|slug` | Population | Superficie | Densite | Proprietaires | % proprietaires | % unifamilial | % avant 1981 | Revenu indicateur | Valeur indicateur | % navette externe |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Capitale-Nationale | 72 | 69 | 765743 | 19113.8 | 40.1 | 209075 | 58.4 | 41.5 | 49.5 | 45218 | 295999 | 29.4 |
| Laurentides | 87 | 87 | 632303 | 20425.4 | 31.0 | 190630 | 69.6 | 61.0 | 37.9 | 42475 | 335654 | 70.9 |
| Monteregie | 146 | 144 | 1404605 | 8677.9 | 161.9 | 401755 | 68.4 | 54.2 | 46.8 | 43984 | 366219 | 66.2 |
| Montreal-region | 16 | 16 | 2004265 | 498.3 | 4022.2 | 360120 | 39.5 | 11.0 | 66.8 | 37793 | 533263 | 26.5 |
| Outaouais | 73 | 73 | 397999 | 30145.8 | 13.2 | 114150 | 66.0 | 49.6 | 42.2 | 46317 | 319872 | 18.3 |

Le profil ville `montreal` conserve exactement `population=1762949`, `densityPerKm2=4833.5`, `ownerHouseholds=297340` et `ownerHouseholdPercent=36.4`. L'ordre final contient 11 slugs : `capitale-nationale`, `gatineau`, `laurentides`, `laval`, `longueuil`, `monteregie`, `montreal`, `montreal-region`, `outaouais`, `quebec`, `saint-jerome`.

## TDD — RED / GREEN

RED observes avant implementation ou correctif :

1. Le nouveau test municipal echouait a l'import : module `pipeline/domain/municipal-data` absent.
2. Apres le depot minimal, 9/13 tests passaient; les profils committed etaient encore vides et le prompt service mentionnait encore `municipalProfile`.
3. Le fixture decimal attendait une superficie exacte de `9.75` mais recevait `9.8`, prouvant un arrondi non demande.
4. Le test `pipeline-all` recevait `undefined` pour le profil ville, prouvant que l'adaptateur `content:all` perdait le quatrieme argument.
5. Le fixture de collision attendait 700 habitants mais en recevait 800 : une copie exacte etait recomptee. Le meme fixture place un fragment `null` sous la meme cle pour proteger les poids propres a chaque indicateur.

Chaque RED a ensuite ete rendu GREEN. Verification finale fraiche :

```text
npm.cmd test -- tests/pipeline-municipal-data.test.ts tests/pipeline-writing.test.ts tests/pipeline-research.test.ts
3 fichiers passes; 82 tests passes

npm.cmd test
16 fichiers passes; 176 tests passes

npx.cmd tsc --noEmit
exit 0

npm.cmd run content:municipal-data
11 profils ecrits : 6 villes, 5 regions
SHA-256 source avant/apres : 6CD6762E71EC359CF7835C720A50D9858852979D64E59DAA69665C741D8D8B50

npm.cmd test -- tests/pipeline-municipal-data.test.ts tests/pipeline-writing.test.ts tests/pipeline-research.test.ts
3 fichiers passes; 82 tests passes apres regeneration

git diff --check
exit 0
```

Aucune requete reseau ni aucun appel Perplexity/OpenAI n'a ete effectue.

## Auto-review

La revue independante a releve puis fait corriger :

- Important : arrondi errone de la superficie regionale;
- Important : profil perdu dans l'adaptateur `content:all`;
- Important : confusion entre fragments distincts et doublons exacts;
- Important : reponderation incorrecte d'une moyenne fusionnee lorsque certains fragments ont un indicateur `null`.

La re-review finale a conclu **Approved — no remaining findings**. Elle a confirme les valeurs generees, les chemins writer direct et orchestre, la compatibilite du signal, le confinement des chemins, l'ecriture atomique, les frontieres de prompts et la provenance separee.

## Commit

```text
fcebcb2 feat(maiselio): integrate canonical municipal profiles
```

Le present rapport est versionne dans un commit documentaire separe afin de pouvoir citer le hash exact du commit d'implementation.

## Preoccupations

- Sous le sandbox Windows de cette session, `node:os.userInfo()` retourne `uv_os_get_passwd ... ENOMEM` et empeche le binaire `tsx` de demarrer. `content:municipal-data` precharge donc un shim Windows borne qui fournit `process.geteuid()` a `tsx` depuis `USERNAME`; il ne touche ni aux donnees ni aux autres commandes.
- Les cinq valeurs regionales de revenu et de logement restent des indicateurs ponderes 2021, pas des medianes officielles ni des valeurs actuelles.
- Le CSV canonique externe est requis pour regenerer les profils; seule la sortie normalisee de 11 objets est versionnee.

## Fix round 1/5 — decision Option 1 et preuve d'integration canonique

### Decision humaine sur les identites dupliquees

Option 1 gouverne : plusieurs lignes partageant `region-key|slug` sont conservees lorsqu'au moins une valeur municipale differe. Seule une ligne byte/value-identique a une ligne deja vue sous la meme identite est retiree. Cette regle couvre les fragments canton/village du CSV canonique sans compter deux fois une copie exacte.

La regression utilise les deux lignes Hemmingford canoniques de Monteregie :

- fragment de 1 995 habitants et 157.2 km2;
- fragment de 829 habitants et 1.1 km2;
- copie exacte du second fragment, volontairement ajoutee au fixture.

Le profil attendu et obtenu compte les deux fragments distincts une seule fois chacun : population `2824`, superficie `158.3`, densite `17.8`, proprietaires `950`, taux proprietaire `79.2`, maisons individuelles `82.0`, logements avant 1981 `63.5`, revenu indicateur `36613`, valeur indicateur `293684`, navette externe `76.0`.

Le brief Task 6A est amende pour rendre cette decision explicite; le finding de plan sur ce point est resolu par decision humaine, sans inversion de la logique de production.

### Integration reelle et chemin CLI

Le nouveau test de production-integration lit directement :

```text
C:\Users\bellj\OneDrive\Desktop\Programmatic seo\Empire-PSEO\MUN_2021_enrichi.csv
```

Il prouve :

- exactement `1259` lignes chargees;
- Montreal : population `1762949`, densite `4833.5`, proprietaires `297340`, taux proprietaire `36.4`;
- execution du meme `runMunicipalDataCli()` utilise par le point d'entree direct;
- source reelle dans Empire-PSEO et sortie injectee sous `temp/pipeline/data/real-canonical-profiles.json`, sans toucher au JSON committed;
- sortie de `11` profils;
- SHA-256 source avant/apres identique : `6cd6762e71ec359cf7835c720a50d9858852979d64e59daa69665c741d8d8b50`.

L'injection est une dependance TypeScript de `runMunicipalDataCli`, pas un argument CLI public permettant de redefinir la racine de confiance. Le chemin de production sans options conserve la resolution et le confinement existants.

Le nettoyage d'echec de l'ecriture atomique n'est pas duplique ici : `tests/pipeline-runtime.test.ts` (Task 2) couvre deja l'erreur de renommage, la preservation de l'erreur et la suppression du fichier `.tmp`. Le test importeur Task 6A conserve sa verification du chemin de succes sans `.tmp`.

### RED / GREEN

RED :

```text
npm.cmd test -- tests/pipeline-municipal-data.test.ts
14 tests passes, 1 echec
TypeError: runMunicipalDataCli is not a function
```

GREEN :

```text
npm.cmd test -- tests/pipeline-municipal-data.test.ts
15 tests passes

npm.cmd test -- tests/pipeline-municipal-data.test.ts tests/pipeline-writing.test.ts tests/pipeline-research.test.ts
3 fichiers passes; 84 tests passes

npx.cmd tsc --noEmit
exit 0

npm.cmd test
16 fichiers passes; 178 tests passes
```

Aucun appel reseau ni aucune API payante n'a ete utilise. Le minor sur l'import statique du JSON de sortie reste explicitement differe a la revue finale, conformement au ruling de ce round.
