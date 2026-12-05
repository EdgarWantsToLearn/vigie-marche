# Première fiche société unifiée

L’essai relie les pistes françaises de l’onglet Idées d’achat à une fiche pour le même ISIN. La fiche réunit les déclarations, l’éligibilité PEA et six mois de clôtures quotidiennes ajustées. L’éligibilité est vérifiée séparément auprès de la source officielle et le graphique indique sa devise et la date de la dernière séance.

## Lancer l’essai sur son ordinateur

Dans un premier terminal, depuis la racine du dépôt, lancez le service Python avec les dépendances de `finance-dashboard/requirements.txt` installées.

```sh
cd finance-dashboard
python -m market_api
```

Dans un second terminal, depuis la racine du dépôt, lancez le site.

```sh
pnpm install --frozen-lockfile
node build.mjs
node serve.mjs
```

Ouvrez [Idées d’achat en local](http://127.0.0.1:4178/#idees), puis la fiche société d’une action identifiée dans le [référentiel initial](PREPARATION-INTEGRATION.md). Cette version accepte les ISIN français vérifiés dans ce référentiel. La liste des déclarations et l’éligibilité PEA restent consultables si le service Python est arrêté.

## Vérification

Les demandes de cours passent par le serveur local. Celui-ci vérifie l’ISIN, choisit le symbole et contrôle la devise et le symbole renvoyés par Python. Les chemins de fiche existants restent utilisables. Quand un lien précise un ISIN, le tableau et les compteurs utilisent uniquement les déclarations identifiées pour ce titre.

L’hébergement du service Python, la migration des données personnelles et le déploiement de la fiche sont des étapes ultérieures. Les cours différés ou indisponibles suivent les limites documentées par le fournisseur.
