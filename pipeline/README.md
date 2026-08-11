# Pipeline de contenu Maiselio

Le pipeline indexe les 35 services du registre canonique. Il conserve les quatre dossiers et guides de service approuves, ainsi que les cinq guides de region, six guides de ville et 16 guides locaux existants. L'inventaire d'ecriture contient donc 62 travaux : 35 services, 5 regions, 6 villes et 16 pages locales. Les dossiers sont ecrits dans `pipeline/research/services/`, les pages approuvees dans `pipeline/generated/` et les manifests de reprise dans `pipeline/logs/`.

## Donnees municipales canoniques

Avant toute reprise payante, regenerez les 11 profils pilotes depuis `MUN_2021_enrichi.csv`, conserve a la racine Empire-PSEO :

```powershell
npm.cmd run content:municipal-data
```

La commande lit le CSV UTF-8-SIG sans le modifier et remplace atomiquement `pipeline/data/municipal-profiles.json`. Elle refuse un fichier source situe hors de la racine Empire-PSEO. Seuls les 11 profils normalises sont versionnes; le CSV complet de 1 259 lignes ne doit jamais etre copie dans Maiselio.

Les profils municipaux conservent les valeurs 2021 de leur ligne. Pour les regions, les lignes sont d'abord regroupees par `regadm|slug` : une copie strictement identique n'est comptee qu'une fois, tandis que les fragments distincts d'une meme municipalite participent chacun une fois aux sommes et aux poids. La population, les menages proprietaires et la superficie sont additionnes, puis la densite vaut `population totale / superficie totale`. Le nombre de menages d'une ligne est infere par `menages proprietaires / (pourcentage proprietaire / 100)` lorsque les deux valeurs sont positives. Le pourcentage proprietaire regional vaut ensuite `proprietaires totaux / menages inferes totaux * 100`.

Les parts de maisons individuelles, de logements anterieurs a 1981 et la valeur mediane des logements sont ponderees par les menages inferes. Le revenu median des menages et la navette externe sont ponderes par la population. Les cellules numeriques absentes restent `null` et sont exclues du numerateur et du poids associe; elles ne deviennent jamais zero. Les comptes sont arrondis a l'entier, les densites et pourcentages a une decimale, et les monnaies au dollar.

Les valeurs regionales de revenu et de logement sont des **indicateurs ponderes**, pas des medianes regionales officielles. Le profil transmet `Statistics Canada Census 2021` comme libelle de provenance distinct des sources URL des dossiers. Aucune URL Statistique Canada n'est inventee tant qu'une URL canonique exacte n'est pas configuree.

La matrice d'entree est fixe : service = dossier service; region/ville = profil CSV sans dossier; page locale = dossier service + profil CSV. Les pages region/ville rendent la provenance en texte simple et peuvent avoir zero lien. Les pages service/locales exigent au moins deux URL distinctes du dossier service.

## Configuration

Dans PowerShell, configurez les deux cles avant une execution payante :

```powershell
$env:PERPLEXITY_API_KEY = "..."
$env:OPENAI_API_KEY = "..."
```

Les modeles sont facultatifs :

```powershell
$env:PERPLEXITY_MODEL = "sonar-deep-research"
$env:PERPLEXITY_TIMEOUT_MS = "600000"
$env:OPENAI_MODEL = "gpt-5.6-luna"
```

`sonar-deep-research` est le modele Perplexity par defaut pour tous les dossiers factuels. Il coute plus cher qu'un modele Sonar standard et une recherche peut durer plusieurs minutes; le timeout par defaut est donc de 10 minutes. `PERPLEXITY_TIMEOUT_MS` doit etre un entier positif. La concurrence Perplexity reste configurable et vaut 8 workers par defaut.

`gpt-5.6-luna` est le modele OpenAI par defaut pour toutes les redactions. `OPENAI_MODEL` permet de le remplacer explicitement sans modifier la configuration versionnee.

## Validation hors ligne

```powershell
npm.cmd run content:dry-run
```

La curation versionnee des 21 dossiers Perplexity audites se rejoue aussi hors ligne :

```powershell
npm.cmd run content:curate-research
npm.cmd run content:curate-research -- --id service:cuisine
```

La commande compile un dossier seulement si son SHA courant correspond au SHA source du manifeste. Si le SHA correspond plutot a la sortie versionnee dans `service-research-provenance.json`, elle valide encore le schema, l'identite, la decision approuvee, le nombre de faits et le nombre de sources avant un no-op byte-identique. Toute autre valeur, y compris une sortie modifiee, echoue comme source stale. La selection entiere est validee avant la premiere ecriture; la commande ne lit aucune cle et ne fait aucun appel reseau.

Cette commande inspecte uniquement les JSON deja versionnes. Elle ne lit aucune cle API, ne construit aucun client, ne fait aucune requete reseau et n'ecrit aucun fichier. Sa sortie JSON separe explicitement `researchMissing`, `serviceWritingMissing` et `localWritingMissing`, avec les sorties valides ignorees, les modeles par defaut, le nombre de workers, le statut d'approbation et une commande ciblee par ID.

Pour l'inventaire versionne actuel, le resultat attendu est :

- 31 `researchMissing` et 4 `researchSkipped` avec `sonar-deep-research`, 8 workers;
- 31 `serviceWritingMissing` et 4 `serviceWritingSkipped` avec `gpt-5.6-luna`, 300 workers;
- 0 `localWritingMissing` et 16 `localWritingSkipped`; l'ecriture locale reste non approuvee.

Les commandes payantes imprimees sont volontairement ciblees avec `--id`. Ne lancez aucune commande de recherche sans approbation explicite, puis demandez une approbation distincte avant toute redaction de service. N'utilisez pas une commande agregee pour contourner ces portes : les manifests de reprise ne sont pas versionnes et une execution agregee pourrait inclure des travaux qui ne font pas partie de l'approbation courante.

## Pilote sur un seul element

Ces deux commandes recherchent puis redigent uniquement la page service `toiture` :

```powershell
npm.cmd run content:research -- --id service:toiture
npm.cmd run content:write -- --id service:toiture
```

Pour relancer cet element meme s'il est deja termine :

```powershell
npm.cmd run content:research -- --id service:toiture --force
npm.cmd run content:write -- --id service:toiture --force
```

On peut aussi supprimer un resultat precis; le manifest ne suffit jamais a faire ignorer un fichier absent ou invalide :

```powershell
Remove-Item -LiteralPath pipeline/research/services/toiture.json
npm.cmd run content:research -- --id service:toiture

Remove-Item -LiteralPath pipeline/generated/services/toiture.json
npm.cmd run content:write -- --id service:toiture
```

## Execution complete

```powershell
npm.cmd run content:all
```

`content:all` parcourt les 35 recherches de service avant l'inventaire complet de 62 redactions et reprend les travaux marques termines dans ses manifests avec une sortie encore valide. **Cette commande peut depenser des credits API Perplexity et OpenAI et ne doit pas etre utilisee a la porte d'approbation du dry-run.** Les recherches, les redactions de service et les redactions locales exigent les approbations indiquees par le dry-run.

La construction du site reste locale et non payante :

```powershell
npm.cmd run build
```

`npm run build` ne lit pas les cles du pipeline et ne fait aucun appel Perplexity ou OpenAI. Apres un pilote complet, validez l'ensemble avec :

```powershell
npm.cmd run content:all
npm.cmd run qa
```
