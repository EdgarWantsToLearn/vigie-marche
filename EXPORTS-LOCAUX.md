# Exports locaux avant rapprochement

## Vigie Marché

Dans **Mon suivi**, ouvrez **Exporter le suivi enregistré** pour voir le JSON et le télécharger. Ouvrez la même adresse avec le navigateur et le profil où vous utilisez déjà Mon suivi. Les suivis sont propres à ce stockage local. L’export lit la clé `vigie-marche-watch-v1` et garde le contenu enregistré.

## Finance Dashboard

Depuis le dossier `finance-dashboard`, affichez le JSON d’un fichier SQLite existant avec cette commande.

```powershell
python -m data.export_snapshot .\finance.db
```

Pour l’enregistrer en UTF-8 dans un nouveau fichier, précisez le chemin de sortie.

```powershell
python -m data.export_snapshot .\finance.db --output .\finance-snapshot-v1.json
```

La commande ouvre SQLite en lecture seule et exporte les favoris, les alertes sur cours actives et désactivées, les positions et le journal d’exécution. Un chemin de sortie déjà occupé provoque une erreur. Les identifiants sont propres à la base lue.

## Format JSON v1

| Champ | Contenu |
|---|---|
| `schema_version` | Entier `1`. |
| `source` | `vigie-marche-mon-suivi` ou `finance-dashboard`. |
| `exported_at` | Horodatage UTC ISO 8601. |
| `records` | Objet contenant les listes décrites ci-dessous. |

`vigie-marche-mon-suivi` exporte la liste `watches`. Une entrée contient `market` (FR ou US), `issuer`, `side` (all, P ou S), `minimum`, `currency`, `since` (millisecondes Unix) et `seenIds` (identifiants des opérations lues). Les anciens champs manquants et les champs additionnels restent tels qu’enregistrés.

`finance-dashboard` fournit les listes suivantes.

| Liste | Champs |
|---|---|
| `favorites` | `id`, `ticker`, `name`, `added_at`. |
| `price_alerts` | `id`, `ticker`, `condition` (above ou below), `price`, `active` (0 ou 1), `created_at`. |
| `positions` | `id`, `ticker`, `quantity`, `buy_price`, `buy_currency`, `buy_date`, `notes`, `added_at`. |
| `trades` | `id`, `ticker`, `side`, `quantity`, `exec_price`, `exec_date`, `vwap`, `slippage_bps`, `notes`, `added_at`. Cette liste peut être absente des premiers exports v1. |

Les alertes de Vigie Marché portent sur les opérations déclarées. Celles de Finance Dashboard portent sur les seuils de cours. Une devise d’achat historique inconnue est représentée par `null`. `GBp` indique un prix par titre en pence sterling. Les fichiers contiennent des données personnelles et servent de support de vérification manuelle.

Dans **Portfolio**, utilisez **Renseigner une devise d’achat manquante** si vous connaissez la devise du prix d’achat enregistré. Le coût en euros devient calculable dès que la date et le taux nécessaires sont disponibles.
