# API de données de marché

Depuis le dossier `finance-dashboard`, avec les dépendances Python de `requirements.txt` installées, lancer le service local en lecture seule.

```sh
python -m market_api
```

Le service écoute sur `127.0.0.1:8765`. L’option `--port` change le port. Le module expose aussi une fabrique WSGI, `market_api.create_app()`.

| Requête GET | Résultat |
| --- | --- |
| `/v1/price?symbol=MC.PA` | Dernier cours de clôture disponible. Recherche sur cinq jours, à l’intervalle journalier. |
| `/v1/history?symbol=MC.PA&period=1y&interval=1d` | Barres OHLCV du fournisseur, classées par date croissante. |
| `/v1/indicators?symbol=MC.PA&period=1y&interval=1d` | Dernière valeur de chaque indicateur du moteur Python existant, calculée sur les barres de la période. |

Les séries et les indicateurs utilisent par défaut `period=1y` et `interval=1d`. Les combinaisons admises bornent la taille des réponses.

| Intervalle | Périodes |
| --- | --- |
| `1d` | `5d`, `1mo`, `3mo`, `6mo`, `1y`, `2y`, `5y` |
| `1wk` | `1mo`, `3mo`, `6mo`, `1y`, `2y`, `5y` |
| `1mo` | `3mo`, `6mo`, `1y`, `2y`, `5y` |

Fournir le symbole exact de Yahoo Finance en majuscules, suffixe de place compris. Encoder les caractères réservés dans l’URL, par exemple `EURUSD%3DX` ou `%5EFCHI`.

Les réponses comprennent `source`, `symbol`, `currency`, `period`, `interval`, `price_basis`, `as_of` et `fetched_at`. `as_of` et les horodatages des barres reprennent les dates de cotation dans le fuseau du fournisseur. Pour les données journalières, ils identifient la séance. `fetched_at` indique l’heure UTC de réception des données par le service. Les cours sont ajustés par Yahoo Finance. Une cotation peut être différée ou issue d'une séance en cours.

Les montants conservent l’unité transmise par Yahoo Finance, y compris `GBp` pour les pence sterling. Une devise inconnue, une valeur OHLCV manquante ou un indicateur indisponible faute d’historique sont représentés par `null`. Les observations dépourvues de clôture exploitable sont ignorées.

Le cache mémoire conserve jusqu’à 64 séries pendant cinq minutes. Les erreurs sont des objets JSON `error` avec `code` et `message`. Les paramètres invalides donnent `400`, une route inconnue ou une série vide donne `404`, les autres méthodes donnent `405` et une exception du fournisseur donne `502`.

Les tests de contrat HTTP fonctionnent hors ligne avec un fournisseur injecté.

```sh
python -m unittest -v tests.test_market_api
```
