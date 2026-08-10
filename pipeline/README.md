# Pipeline de contenu Maiselio

Le pipeline execute la recherche Perplexity, puis la redaction OpenAI. Les dossiers sont ecrits dans `pipeline/research/`, les pages approuvees dans `pipeline/generated/` et les manifests de reprise dans `pipeline/logs/`.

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
$env:OPENAI_MODEL = "gpt-5-mini"
```

`sonar-deep-research` est le modele Perplexity par defaut pour tous les dossiers factuels. Il coute plus cher qu'un modele Sonar standard et une recherche peut durer plusieurs minutes; le timeout par defaut est donc de 10 minutes. `PERPLEXITY_TIMEOUT_MS` doit etre un entier positif. La concurrence Perplexity reste configurable et vaut 8 workers par defaut.

## Validation hors ligne

```powershell
npm.cmd run content:dry-run
```

Cette commande utilise uniquement les fixtures versionnees de `pipeline/fixtures/`. Elle ne lit aucune cle API, ne fait aucune requete reseau et supprime ses sorties temporaires. Le resultat attendu est 15 dossiers et 31 pages termines.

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

`content:all` lance les 15 recherches avant les 31 redactions et reprend automatiquement les resultats valides. **Cette commande peut depenser des credits API Perplexity et OpenAI.** Les totaux et les identifiants des travaux echoues sont les seules sorties du programme.

La construction du site reste locale et non payante :

```powershell
npm.cmd run build
```

`npm run build` ne lit pas les cles du pipeline et ne fait aucun appel Perplexity ou OpenAI. Apres un pilote complet, validez l'ensemble avec :

```powershell
npm.cmd run content:all
npm.cmd run qa
```
