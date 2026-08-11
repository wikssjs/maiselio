# Maiselio — refonte du logo, du header et du footer

## Objectif

Faire correspondre l’enveloppe de marque à la qualité du site et de ses contenus, sans modifier les pages, leur architecture SEO ni leur contenu généré.

## Direction retenue

La direction « Le repère » est retenue. Elle présente Maiselio comme une marque québécoise claire, rassurante et moderne. Sa signature visuelle combine une maison abstraite et une coche de décision. Le symbole évoque le projet résidentiel et le choix éclairé sans reproduire un logo générique d’entrepreneur.

## Logo

- Créer un logo vectoriel local composé du symbole maison/coche et du mot-symbole « Maiselio ».
- Utiliser le bleu nuit pour la structure et le corail pour la coche.
- Fournir une version principale pour fond clair et une version inversée pour le footer bleu nuit.
- Le SVG doit rester lisible à petite taille, ne dépendre d’aucune image externe et posséder un libellé accessible lorsqu’il est utilisé seul.
- Le mot-symbole utilise une typographie sans sérif ferme et chaleureuse, avec un crénage travaillé; aucun monogramme `M` dans un carré.

## Header

- Fond blanc, bordure inférieure discrète et hauteur légèrement plus généreuse que le header actuel.
- Logo complet à gauche.
- Navigation à droite : « Services », « Régions », puis un CTA corail « Comparer des soumissions ».
- Le CTA mène vers le parcours interne de soumission existant; aucun nouveau formulaire ni nouveau comportement de redirection.
- Sur mobile, conserver le logo lisible et les deux destinations principales. Le CTA reste visible sous une forme compacte; aucune navigation complexe ou menu JavaScript n’est ajouté.
- États hover et focus visibles, avec prise en charge du clavier et de `prefers-reduced-motion`.

## Footer

- Grand bloc bleu nuit, plus structuré et plus généreux que la barre actuelle.
- Première colonne : logo inversé, promesse courte et crédible, sans argument commercial invérifiable.
- Colonnes suivantes : services principaux, navigation territoriale, informations de marque et liens légaux existants.
- Afficher les quatre services actuels : toiture, thermopompe, fondations et inspection de bâtiment.
- Ne pas ajouter de faux réseaux sociaux, de témoignages, de badges, d’entrepreneurs ou de coordonnées non opérationnelles.
- Sur mobile, empiler les groupes avec un rythme clair et des zones tactiles suffisantes.

## Palette et typographie

- Conserver les couleurs existantes afin que la refonte s’intègre au site : bleu nuit `#10243e`, bleu principal `#1463ff`, corail `#ff6b61`, blanc et gris de surface.
- Le corail est réservé à la coche et au CTA principal; il ne devient pas une couleur décorative omniprésente.
- Réutiliser la pile typographique du site pour le corps. Le mot-symbole peut recevoir un traitement SVG ou CSS spécifique, sans introduire une dépendance distante fragile.

## Périmètre technique

- Modifier uniquement les composants partagés du logo, du header et du footer, plus les styles ou actifs locaux strictement nécessaires.
- Ne pas modifier les 31 contenus générés, les routes, les canoniques, les données structurées, le pipeline de génération ni les destinations CTA existantes.
- Réutiliser les composants sur toutes les pages afin d’éviter les divergences.

## Validation

- Vérifier le rendu desktop et mobile du header et du footer sur l’accueil, une page service et une page locale.
- Vérifier le clavier, les focus, les contrastes, les liens et l’absence de débordement à 320 px.
- Exécuter la suite QA existante, le build Astro et le scanner de sortie.
- Aucun test de réseau ou appel API n’est nécessaire.

## Critères d’acceptation

- Le mot « Maiselio » et le symbole restent nets et reconnaissables dans le header et le footer.
- Le header paraît plus premium sans prendre le dessus sur le contenu.
- Le footer fournit une vraie fin de page structurée plutôt qu’une simple barre légale.
- Le CTA principal demeure évident sur desktop et mobile.
- Toutes les routes et validations SEO existantes continuent de passer.
