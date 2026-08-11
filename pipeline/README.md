# Pipeline de contenu Maiselio

Le pipeline execute quatre recherches Perplexity de service, puis 31 redactions OpenAI. Les dossiers sont ecrits dans `pipeline/research/services/`, les pages approuvees dans `pipeline/generated/` et les manifests de reprise dans `pipeline/logs/`. Les anciennes entrees territoriales d'un manifest ne creent aucun travail : seul l'inventaire actif des quatre services est parcouru.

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

Cette commande utilise uniquement les fixtures versionnees de `pipeline/fixtures/`. Elle ne lit aucune cle API, ne fait aucune requete reseau et supprime ses sorties temporaires. Le resultat attendu est 4 dossiers et 31 pages termines.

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

`content:all` lance les 4 recherches de service avant les 31 redactions et reprend automatiquement les resultats valides. **Cette commande peut depenser des credits API Perplexity et OpenAI.** Les totaux et les identifiants des travaux echoues sont les seules sorties du programme.

La construction du site reste locale et non payante :

```powershell
npm.cmd run build
```

`npm run build` ne lit pas les cles du pipeline et ne fait aucun appel Perplexity ou OpenAI. Apres un pilote complet, validez l'ensemble avec :

```powershell
npm.cmd run content:all
npm.cmd run qa
```
