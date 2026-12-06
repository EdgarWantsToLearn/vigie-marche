# Vigie Marché unifié

L’application locale regroupe les déclarations AMF et SEC, les idées PEA, les positions 13F et les outils d’analyse de Finance Dashboard. Le site et l’API de calcul Python écoutent uniquement sur l’adresse locale.

## Démarrer

Depuis la racine du dépôt, avec Node.js 24, pnpm et Python 3.12.

```sh
pnpm install --frozen-lockfile
python -m pip install -r finance-dashboard/requirements.txt
python finance-dashboard/start_unified.py
```

Ouvrez [Vigie Marché](http://127.0.0.1:4178/). Le lanceur compile le site, lance l’API Python sur un port local et relie les deux services. Il accepte `--port 4179`. Les données du navigateur dépendent de l’adresse et du port utilisés. Garder la même adresse permet de retrouver son suivi.

## Utiliser le site

- **Explorer** propose le screener et une comparaison en base 100 sur une sélection du référentiel de titres vérifiés. Le filtre PEA dépend d’une confirmation de la source.
- **Mon suivi** regroupe les déclarations suivies, les seuils de cours, la valorisation en euros du portefeuille et le journal des opérations exportable en CSV. Pour reprendre des données existantes, utilisez les [exports locaux](EXPORTS-LOCAUX.md), puis ouvrez le fichier dans l’import et vérifiez l’aperçu avant de confirmer.
- **Outils** propose le backtest de stratégies techniques, le pricer d’options, le calcul des références VWAP et TWAP, un relevé d’anomalies de marché et les rapports de backtest CSV ou PDF. Une anomalie signale une observation de prix ou de volume à examiner. Les hypothèses de calcul figurent avec les résultats.

Les positions, le journal, les seuils et les règles de suivi restent dans le navigateur. Les demandes de valorisation sont traitées par le service Python local. Les historiques publics sont stockés dans `.vigie-data/`. Le collecteur continue de tourner toutes les deux minutes tant que le serveur fonctionne.

## Hébergement

Le site unifié utilise un serveur Node.js et un service Python local. La version privée hébergée par Sites utilise un Worker. Une mise en production de la version unifiée implique un hébergement Python et une connexion authentifiée au service, avec vérification des droits sur les données de cours.
