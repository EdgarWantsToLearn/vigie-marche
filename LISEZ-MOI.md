# Vigie Marché

Vigie Marché suit les déclarations des dirigeants publiées par l’AMF en France et les opérations sur titres non dérivés déclarées dans les formulaires 4 de la SEC aux États-Unis. Il vérifie les deux flux toutes les 30 secondes lorsque l’onglet est visible.

## Lancer le site

Avec Node.js 22 ou une version ultérieure, ouvrez un terminal dans le dossier décompressé et lancez les commandes suivantes.

```sh
node build.mjs
node serve.mjs
```

Ouvrez [Vigie Marché en local](http://127.0.0.1:4178). Le serveur utilise directement le flux public EDGAR. Si la SEC est inaccessible, le tableau identifie les données d’archives par leur statut. Vous pouvez arrêter le serveur avec Ctrl+C.

## Couverture

Le fil présente les dernières déclarations reçues. Les dépôts français indiquent l’émetteur, l’heure de publication en heure de Paris et la référence AMF. La fiche AMF donne accès au document original avec les détails de l’opération. Le volet SEC couvre certaines opérations de dirigeants, d’administrateurs et de grands actionnaires aux États-Unis. Le tableau indique séparément la publication du dépôt et la date d’exécution. Les achats et les ventes portent respectivement les codes P et S.
