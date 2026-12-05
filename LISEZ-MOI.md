# Vigie Marché

Vigie Marché suit les déclarations des dirigeants publiées par l’AMF en France et les opérations sur titres non dérivés déclarées dans les formulaires 4 de la SEC aux États-Unis. Il vérifie les deux flux toutes les 30 secondes lorsque l’onglet est visible.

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

L’onglet Analyse classe séparément les acheteurs et les vendeurs de chaque marché. Le classement cumule les opérations par déclarant et société sur les derniers dépôts chargés. Le tri par montant exclut les lignes sans montant calculable et établit un classement distinct pour chaque devise.
