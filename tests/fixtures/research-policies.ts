export const expectedResearchPolicies = {
  beton: {
    factBudget: { min: 8, max: 14 },
    allowedTopics: [
      'travaux de béton résidentiel relevant directement du service Béton',
      'prix, matériaux, préparation, cure, entretien et réparation du béton résidentiel',
    ],
    excludedTopics: [
      'patios, terrasses, balcons, contours de piscine et escaliers extérieurs',
      'asphaltage, scellant d’asphalte, pavage non-béton et détails génériques de permis municipaux sans exigence propre aux travaux de béton résidentiel',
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

export const expectedApprovedSourceUrls = {
  beton: [
    'https://montreal.ca/demarches/obtenir-un-permis-pour-amenager-ou-modifier-un-espace-de-stationnement',
    'https://montreal.ca/demarches/obtenir-un-permis-pour-amenager-une-entree-charretiere',
    'https://www.ville.quebec.qc.ca/docs/reglementation/63_RCI_stationnement_isole.pdf',
    'https://www.ville.quebec.qc.ca/docs/reglementation/68_stationnement_maison_rangee.pdf',
    'https://www.gatineau.ca/portail/default.aspx?c=fr-CA&p=guichet_municipal%2Freglements_municipaux%2Fagrandissement_allee_stationnement',
    'https://www.cnesst.gouv.qc.ca/fr/prevention-securite/identifier-corriger-risques/liste-informations-prevention/silice-cristalline',
  ],
  electricite: [
    'https://www.quebec.ca/securite-situations-urgence/securite-incendie/prevenir-incendie/electricite',
    'https://www.quebec.ca/transport-electrique/aide-financiere-recharge/borne-domicile/travaux-installation-borne',
    'https://www.hydroquebec.com/residentiel/espace-clients/demande-de-travaux/',
    'https://www.hydroquebec.com/securite/panne-electricite-regles-securite.html',
    'https://pannes.hydroquebec.com/autoproduction/',
    'https://www.cnesst.gouv.qc.ca/fr/prevention-securite/identifier-corriger-risques/liste-informations-prevention/travail-sur-installations-electriques',
    'https://www.rbq.gouv.qc.ca/domaines-dintervention/electricite/interpretations-techniques/disjoncteur-differentiel-de-fuite-a-la-terre-obligatoire-sur-les-chantiers-ddft/',
    'https://montreal.ca/demarches/renover-linterieur-dun-batiment',
  ],
  excavation: [
    'https://www.info-ex.com/demande/demande-de-localisation/',
    'https://www.info-ex.com/des-distances-qui-font-la-difference/',
    'https://www.cnesst.gouv.qc.ca/fr/prevention-securite/identifier-corriger-risques/liste-informations-prevention/tranchees-excavations-sans-etancon',
    'https://reglements.ville.quebec.qc.ca/fr/document/rc/R.R.V.Q.%20chapitre%20A-2/20070308',
    'https://reglements.ville.quebec.qc.ca/fr/document/rc/R.V.Q.%201400?langcont=fr',
    'https://www.hydroquebec.com/securite/lignes-electriques/permis-interdit.html',
  ],
  maconnerie: [
    'https://www.rbq.gouv.qc.ca/services-en-ligne/licence/determiner-la-licence-requise/liste-des-sous-categories/?cHash=8800c968d8fa2b4c4a6a41739d715e70&tx_gdlr_pi1%5Bexternal%5D=1&tx_gdlr_pi1%5Bsubcat%5D=22',
    'https://www.quebec.ca/emploi/informer-metier-profession/explorer-metiers-professions/72320-briqueteurs-macons-briqueteuses-maconnes',
    'https://montreal.ca/demarches/reparer-ou-remplacer-un-revetement-exterieur',
    'https://www.ville.quebec.qc.ca/citoyens/propriete/docs/patrimoine/guide_tech06.pdf',
    'https://www.ville.quebec.qc.ca/citoyens/propriete/docs/patrimoine/guide_tech07.pdf',
    'https://publications-cnrc.canada.ca/eng/view/object/?id=7362f793-48ef-495c-96f0-13b41db6b82f',
    'https://publications-cnrc.canada.ca/eng/view/object/?id=af82c665-1249-48b5-99dc-82d2b00f6fcc',
  ],
  'revetement-exterieur': [
    'https://montreal.ca/demarches/reparer-ou-remplacer-un-revetement-exterieur',
    'https://www.ville.quebec.qc.ca/docs/reglementation/requis_PIIA_ACL.pdf',
    'https://reglements.ville.quebec.qc.ca/fr/document/rc/R.V.Q.%201400/20250404',
    'https://www.ville.quebec.qc.ca/citoyens/propriete/docs/patrimoine/guide_tech09.pdf',
    'https://www.ville.quebec.qc.ca/citoyens/propriete/docs/patrimoine/guide_tech08.pdf',
    'https://publications.gc.ca/collections/collection_2017/schl-cmhc/NH15-194-1998-fra.pdf',
  ],
  terrasse: [
    'https://montreal.ca/demarches/construire-ou-remplacer-une-terrasse-un-balcon-une-galerie-ou-un-perron?arrondissement=VM',
    'https://montreal.ca/demarches/construire-ou-remplacer-une-terrasse-un-balcon-une-galerie-ou-un-perron?arrondissement=SO',
    'https://www.ville.quebec.qc.ca/docs/reglementation/104_amenagement_terrasse_toit.pdf',
    'https://www.v3r.net/services-a-la-population/permis-et-certificats/permis-de-construction',
    'https://www.gatineau.ca/portail/default.aspx?c=fr-CA&p=guichet_municipal%2Freglements_municipaux%2Fterrasses_perrons_balcons_galeries_adjacents_habitation',
    'https://blainville.ca/storage/app/media/Landing%20page/Formulaires%20et%20depliants%20d-urbanisme/Formulaires/Form_DemPermisBatEqConsAccessoire.pdf',
  ],
} as const;
