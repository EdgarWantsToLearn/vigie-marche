# Préparation de Vigie Marché et Finance Dashboard

## Identifier un titre

Le [résolveur de titres](instrument-identity.mjs) couvre une première liste vérifiée de 17 cotations. Pour Euronext, il utilise l’ISIN et contrôle la place lorsqu’elle est fournie. Pour les déclarations SEC, il exige le CIK de l’émetteur, le symbole et la catégorie d’action indiquée dans le dépôt. Le parseur SEC relève le CIK dans le bloc de l’émetteur.

```js
import { resolveInstrument } from './instrument-identity.mjs';

const cote = resolveInstrument({ isin: 'FR0000130809', mic: 'XPAR' });
console.log(cote.instrument?.yahooSymbol); // GLE.PA
```

Le résultat `verified` contient le symbole Yahoo Finance, la devise, la place et les preuves datées. Les résultats `conflict`, `unverified`, `incomplete` et `invalid` ne contiennent pas de symbole. Un ancien dépôt SEC sans CIK nécessite une nouvelle lecture de la source. Pour compléter le référentiel, recoupez la place et l’identifiant auprès d’Euronext ou de la SEC, puis le symbole et la devise auprès du fournisseur de cours.

## Tester les cours et les indicateurs

L’[API de données de marché](finance-dashboard/MARKET_API.md) se lance localement depuis `finance-dashboard/`. Elle fournit la clôture disponible, les barres historiques et les indicateurs. Elle indique la devise, l’horodatage du fournisseur et la date de récupération.

Avant de connecter cette API à une fiche société, vérifiez que le symbole et la devise de la réponse correspondent au résultat du résolveur. L’API utilise Yahoo Finance pour des essais personnels. Pour une diffusion à d’autres utilisateurs, vérifiez les droits sur les données du fournisseur. [Documentation yfinance](https://ranaroussi.github.io/yfinance/)

## Vérifier les données du suivi et du portefeuille

Les [exports locaux](EXPORTS-LOCAUX.md) permettent d’examiner les favoris, les règles d’alerte et les positions dans un format JSON versionné. Les alertes sur les déclarations et celles sur les seuils de cours restent identifiables. Utilisez des données fictives pour tester le format ou conservez les exports réels dans un emplacement privé.

Le portefeuille enregistre la devise saisie à l’achat. Il utilise un taux historique pour le coût en euros et un taux récent pour la valeur actuelle. Le résultat indique le nombre de positions effectivement comptées. L’évolution de SQLite ajoute une colonne facultative et conserve les données des positions existantes.
