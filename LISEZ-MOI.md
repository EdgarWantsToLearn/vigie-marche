# Vigie Marché

Vigie Marché suit les déclarations des dirigeants publiées par l’AMF en France et les opérations sur titres non dérivés déclarées dans les formulaires 4 de la SEC aux États-Unis. Il vérifie les deux flux toutes les 30 secondes lorsque l’onglet est visible.

Le serveur reprend les publications depuis le dernier contrôle couvert sur chaque source, dans une fenêtre de sept jours. La liste des dépôts en attente persiste entre les passages. Le tableau des derniers dépôts s’affiche séparément de l’historique de collecte. Lancez `pnpm test` pour vérifier la pagination, les corrections de dépôts, les alertes, le filtre PEA et les comparaisons 13F.

## Lancer le site

Avec Node.js 24 et pnpm, ouvrez un terminal dans le dossier décompressé et lancez les commandes suivantes.

```sh
pnpm install --frozen-lockfile
node build.mjs
node serve.mjs
```

Ouvrez [Vigie Marché en local](http://127.0.0.1:4178). Le serveur consulte les flux publics BDIF et EDGAR. Si la SEC est inaccessible, le tableau identifie les données d’archives par leur statut. Vous pouvez arrêter le serveur avec Ctrl+C.

## Couverture

Le fil présente les dernières déclarations reçues. Le volet AMF lit les PDF publics lorsque leur texte permet d’identifier la nature, la date et les détails de l’opération. La fiche AMF donne accès au document original. Le volet SEC couvre certaines opérations de dirigeants, d’administrateurs et de grands actionnaires aux États-Unis. Les achats et les ventes y portent respectivement les codes P et S. Le filtre dédié sélectionne les achats et ventes d’actions pour lesquels le dépôt permet d’établir une fonction dirigeante ou un rôle d’administrateur.

L’onglet Analyse classe séparément les acheteurs et les vendeurs de chaque marché sur 7, 30 ou 90 jours, d’après la date de publication. Le tri par montant exclut les lignes sans montant calculable et établit un classement distinct pour chaque devise. L’historique associe un échantillon de départ issu de la BDIF et d’EDGAR au fil archivé par le site. L’aperçu local utilise l’échantillon initial et les dépôts chargés lors de la session.

Cliquez sur une société dans le fil ou le classement pour ouvrir sa fiche. Le bouton Suivre cette société l’ajoute à Mon suivi. Les réglages d’alerte permettent de sélectionner les achats, les ventes et, si souhaité, un montant minimum dans une devise donnée. La liste et le statut des alertes restent dans le navigateur. Les alertes apparaissent sous forme de pastille et dans Mon suivi.

L’onglet Idées d’achat compare les achats et ventes des dirigeants en France et aux États-Unis sur 7, 30 ou 90 jours, d’après la date d’exécution. Il distingue les achats rapprochés de plusieurs déclarants, les achats à surveiller et les sociétés où des ventes ont aussi été enregistrées. Les montants sont présentés par devise. Les liens CAC 40 et S&P 500 mènent aux pages de référence. Les fiches et les dépôts officiels permettent de vérifier chaque piste.

Les pistes françaises utilisent l’ISIN du titre déclaré et l’indicateur PEA d’Euronext. L’onglet États-Unis présente un exemple d’ETF S&P 500 quand son éligibilité au PEA peut être confirmée. L’aperçu HTML autonome utilise les vérifications datées déjà intégrées pendant leur période de validité. Pour passer un ordre, vérifiez l’ISIN dans le catalogue PEA de votre courtier.

L’onglet Fonds présente des positions trimestrielles publiées dans les déclarations 13F de Berkshire Hathaway, Bridgewater Associates et Pershing Square. La variation de quantité compare deux fins de trimestre. Les listes sont limitées à une sélection des positions déclarées.
