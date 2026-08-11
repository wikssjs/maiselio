export const expectedResearchPolicies = {
  beton: {
    factBudget: { min: 8, max: 14 },
    allowedTopics: [
      'travaux de béton résidentiel relevant directement du service Béton',
      'prix, matériaux, préparation, cure, entretien et réparation du béton résidentiel',
    ],
    excludedTopics: [
      'patios, terrasses, balcons, contours de piscine et escaliers extérieurs',
      'pavage et détails génériques de permis municipaux',
      'fondations, murs de fondation, isolation, bris thermiques, sous-sols et pyrite',
    ],
    municipalScopePolicy:
      'Pour le béton, nomme la municipalité exacte de toute règle de permis; ne transforme jamais « la plupart des municipalités » en règle québécoise.',
    aidPolicy:
      'Omet toute aide générique d’enveloppe ou RénoPlex sauf si la source confirme explicitement des travaux de béton résidentiel admissibles, le statut actuel et sa date.',
    currentCodePolicy:
      'Pour le béton, présente seulement une exigence de code dont l’édition actuellement en vigueur et la portée résidentielle sont directement sourcées.',
  },
  electricite: {
    factBudget: { min: 8, max: 14 },
    allowedTopics: [
      'travaux d’électricité résidentielle relevant directement du service Électricité',
      'prix, sécurité, mise aux normes, panneaux, câblage et permis propres aux travaux électriques résidentiels',
    ],
    excludedTopics: [
      'thermopompes et subventions pour thermopompes',
      'financement énergétique général, prêts verts et faits météorologiques sans travaux électriques précis',
    ],
    municipalScopePolicy:
      'Pour l’électricité, conserve la portée exacte de l’autorité qui publie la règle et ne la généralise ni au Québec ni à une autre municipalité.',
    aidPolicy:
      'Omet toute aide ou tout financement qui ne nomme pas des travaux électriques résidentiels admissibles, son statut actuel et sa date.',
    currentCodePolicy:
      'Pour l’électricité, présente seulement une exigence de code dont l’édition actuellement en vigueur et l’autorité compétente sont directement sourcées.',
  },
  excavation: {
    factBudget: { min: 8, max: 14 },
    allowedTopics: [
      'travaux d’excavation résidentielle eux-mêmes',
      'prix, accès, machinerie, localisation des réseaux, sols, sécurité, déblai, remblai et remise en état directement liés à l’excavation',
    ],
    excludedTopics: [
      'installation ou remplacement de drains français et de margelles de fenêtre',
      'procédure générale de permis sans exigence propre au chantier d’excavation',
    ],
    municipalScopePolicy:
      'Pour l’excavation, nomme la municipalité exacte de toute règle de permis et ne transforme jamais une procédure municipale en règle provinciale.',
    aidPolicy:
      'Omet toute aide qui ne confirme pas explicitement des travaux d’excavation résidentielle admissibles, le statut actuel et sa date.',
    currentCodePolicy:
      'Pour l’excavation, présente seulement une exigence de code actuellement en vigueur qui vise directement le chantier résidentiel décrit.',
  },
  maconnerie: {
    factBudget: { min: 8, max: 14 },
    allowedTopics: [
      'travaux de maçonnerie résidentielle relevant directement du service Maçonnerie',
      'brique, mortier, rejointoiement, efflorescence, gel-dégel et réparation de maçonnerie résidentielle',
    ],
    excludedTopics: [
      'programmes génériques d’enveloppe du bâtiment ou de revêtement extérieur',
      'règles de permis portant seulement sur le parement ou le revêtement extérieur',
    ],
    municipalScopePolicy:
      'Pour la maçonnerie, conserve la ville ou l’arrondissement exact de toute règle ou aide et ne lui donne aucune portée plus large.',
    aidPolicy:
      'N’inclus RénoPlex que si la source confirme explicitement les travaux de maçonnerie résidentielle admissibles, le statut actuel du programme et sa date.',
    currentCodePolicy:
      'Pour la maçonnerie, présente seulement une exigence de code dont l’édition actuelle et l’application aux travaux résidentiels exacts sont directement sourcées.',
  },
  'revetement-exterieur': {
    factBudget: { min: 8, max: 14 },
    allowedTopics: [
      'travaux de revêtement extérieur résidentiel relevant directement du service Revêtement extérieur',
      'matériaux, pose, coûts, entretien et règles visant directement le parement résidentiel',
    ],
    excludedTopics: [
      'isolation générale, ponts thermiques et statistiques énergétiques sans travaux de revêtement précis',
      'aides génériques d’enveloppe du bâtiment et conclusions sur la valeur marchande',
    ],
    municipalScopePolicy:
      'Pour le revêtement extérieur à Montréal, nomme l’arrondissement exact lorsque les critères varient et ne présente jamais une variante locale comme règle de tous les arrondissements.',
    aidPolicy:
      'Omet Rénoclimat, Rénovation Québec ou toute aide générique si la source ne confirme pas le revêtement extérieur résidentiel admissible, le statut actuel et sa date.',
    currentCodePolicy:
      'Pour le revêtement extérieur, présente seulement une exigence de code actuellement en vigueur et directement applicable au parement résidentiel décrit.',
  },
  terrasse: {
    factBudget: { min: 8, max: 14 },
    allowedTopics: [
      'construction et remplacement de terrasses ou patios résidentiels',
      'matériaux, coûts, structure et règles actuelles visant directement une terrasse résidentielle',
    ],
    excludedTopics: [
      'seuil de permis d’un arrondissement généralisé à toute la ville de Montréal',
      'éditions de code obsolètes, notamment le CNB 1995, présentées comme exigences actuelles',
    ],
    municipalScopePolicy:
      'Pour une terrasse à Montréal, chaque seuil et chaque règle doivent nommer l’arrondissement exact; ne généralise jamais un seuil de 45 cm ou de 60 cm à toute la ville.',
    aidPolicy:
      'Omet toute aide qui ne confirme pas explicitement la terrasse résidentielle comme travail admissible, le statut actuel du programme et sa date.',
    currentCodePolicy:
      'Pour une terrasse, utilise seulement l’édition actuellement en vigueur du code applicable; ne présente jamais le CNB 1995 comme règle courante.',
  },
} as const;
