# CarbonScope

Application web qui mesure une page dans un vrai navigateur, estime ses émissions de CO₂ par vue avec le modèle **Sustainable Web Design v4**, traduit l’empreinte annuelle en **arbres à planter** et propose des optimisations chiffrées.

## Fonctionnement

1. **Mesurer** : la page est ouverte dans Chromium (le moteur de Chrome) sans cache, défilée jusqu’en bas, et tous les octets transférés sont comptés (HTML, CSS, JavaScript, images, polices, vidéos, scripts tiers).
2. **Convertir** : `CO₂e par vue = octets ÷ 1 073 741 824 × 0,30 kWh/Go × 494 g CO₂e/kWh`.
   - 0,30 kWh/Go = centres de données 0,067 + réseaux 0,072 + appareils des visiteurs 0,161.
   - 494 g CO₂e/kWh : moyenne mondiale de l’électricité (Ember).
   - Hébergeur vert (annuaire de la Green Web Foundation) : l’énergie de fonctionnement des centres de données (0,055 kWh/Go) compte à 33,4 g CO₂e/kWh.
   - Note de A+ (≤ 0,040 g) à F (> 0,359 g).
   - Exemple vérifié par les tests : 1 Mo donne 0,145 g.
3. **Recommander** à partir de ce qui a été mesuré :
   - code JavaScript/CSS jamais exécuté (couverture de code Chromium) ;
   - fichiers non compressés (taille gzip réelle) ;
   - images plus grandes que leur affichage ;
   - vidéos chargées sans clic ;
   - polices anciennes, services tiers, hébergeur non vert.
4. **Arbres** : émissions annuelles ÷ 60 kg. Un jeune arbre urbain planté et cultivé 10 ans capte 60 kg de CO₂ (US EPA, Greenhouse Gas Equivalencies Calculator).

Une seule page est analysée par mesure, comme sur Website Carbon et Ecograder. Un résultat de moins de 7 jours est réutilisé pour la même adresse ; « Relancer » force une nouvelle mesure.

L’onglet **Méthode de calcul** de l’application détaille la formule avec les chiffres de la page analysée.

## Choix techniques et justification

| Besoin | Choix | Pourquoi |
| --- | --- | --- |
| Interface | **React 19** + **TypeScript** | React est la bibliothèque d’interface la plus utilisée. TypeScript détecte les erreurs de types avant l’exécution, et les mêmes types sont partagés entre le serveur et l’interface (`shared/`). |
| Outil de développement et serveur | **Vite** | C’est l’outil standard des projets React, imposé par Figma Make. Le service d’analyse est ajouté à Vite par un plugin, donc une seule commande lance l’interface et l’API. |
| Style | **CSS** (feuille unique) + Tailwind CSS v4 fourni par Figma Make | La charte graphique d’origine est conservée dans `src/index.css`. |
| Mesure | **Playwright** + **Chromium** | C’est le principe des outils de référence : la page est chargée dans un vrai navigateur. Le JavaScript s’exécute et les images chargées au défilement sont comptées. Playwright est l’outil de pilotage de navigateur de Microsoft, très utilisé pour les tests. Il fournit aussi la couverture de code des recommandations, comme Lighthouse. |
| Calcul | Formule Sustainable Web Design v4 dans `shared/carbon.ts` (≈ 60 lignes, sans dépendance) | Le calcul est transparent et facile à expliquer. Des tests le vérifient avec un exemple calculé à la main (1 Mo = 0,145 g). |
| Hébergement vert | **API Green Web Foundation** | C’est la référence utilisée par Website Carbon et Ecograder. |
| Icônes | Fichiers SVG de **Lucide** (licence ISC) et un arbre de **Google Material Symbols** (Apache 2.0), dans `src/assets/icons/` | Bibliothèques d’icônes libres très connues. Ce sont des images, pas du code : une icône se remplace en changeant un fichier. Elles sont affichées en masque CSS pour prendre la couleur du texte. |
| Enregistrement des résultats | **SQLite** (module `node:sqlite` intégré à Node.js) | C’est la base de données la plus répandue : un seul fichier, aucun serveur à installer. Elle permet l’historique, les liens de partage `/r/<id>` et le cache de 7 jours. |
| Graphiques | **SVG** dessiné par React | Une barre, un anneau et des arbres ne justifient pas une bibliothèque de graphiques. |
| Export PDF | Impression du navigateur (`window.print()` + règles `@media print`) | Le PDF reproduit exactement l’écran affiché, sans bibliothèque supplémentaire. |
| Tests | **node:test** (intégré à Node.js) + **tsx** | Aucun framework de test à apprendre. Les tests lancent un vrai Chromium sur des pages locales. |
| Sécurité | Proxy local qui bloque les adresses privées | Le serveur ouvre les adresses saisies par les utilisateurs. Sans ce blocage, il pourrait atteindre le réseau interne (attaque SSRF). |

Dépendances d’exécution : `react`, `react-dom` et `playwright`, rien d’autre.

## Organisation du code

```
shared/                     Code commun au serveur et à l’interface
  carbon.ts                 Formule Sustainable Web Design, note A+ à F, arbres
  types.ts                  Forme des données échangées
  format.ts                 Formatage français des nombres
server/                     Service d’analyse (plugin Vite)
  api.ts                    Routes HTTP /api/*
  analyze.ts                Étapes d’une analyse : mesure, calcul, recommandations
  measure.ts                Chromium et proxy de sécurité
  recommendations.ts        Optimisations chiffrées
  store.ts                  Base SQLite : résultats, historique, cache
  analyze.test.ts           Tests
src/                        Interface React
  App.tsx                   Barre latérale, formulaire, progression, onglets
  api.ts                    Appels au service d’analyse
  ui.tsx                    Icônes, logos, cartes d’indicateur
  tabs/Overview.tsx         Vue d’ensemble et dessin des arbres
  tabs/Details.tsx          Détail de la page mesurée
  tabs/Recommendations.tsx  Plan d’action
  tabs/History.tsx          Historique des analyses
  tabs/Method.tsx           Méthode de calcul
  index.css                 Apparence
```

## API

| Route | Rôle |
| --- | --- |
| `POST /api/analyze` `{ url, force? }` | Lance une analyse ; la réponse arrive ligne par ligne (étapes, puis résultat) |
| `GET /api/analyses/:id` | Renvoie une analyse enregistrée |
| `DELETE /api/analyses/:id` | Supprime une analyse de l’historique |
| `GET /api/history` | Liste les analyses enregistrées, de la plus récente à la plus ancienne |

## Installation sous Windows

1. Installer Node.js 22.13 ou plus récent.
2. Dans ce dossier, installer pnpm, les dépendances, puis Chromium :

   ```powershell
   npm.cmd install --global pnpm@10.34.3
   ```

   ```powershell
   pnpm.cmd install
   ```

   ```powershell
   pnpm.cmd browser:install
   ```

3. Démarrer l’application, puis ouvrir **http://localhost:8443** :

   ```powershell
   pnpm.cmd dev
   ```

Aucune clé API n’est nécessaire. Les résultats sont enregistrés dans `.carbonscope/carbonscope.db`.

## Vérifier

```powershell
pnpm.cmd check
```

```powershell
pnpm.cmd test
```

```powershell
pnpm.cmd build
```

- `check` vérifie les types.
- `test` lance les tests dans Chromium.
- `build` génère `dist`.

L’analyse s’exécute côté serveur : `pnpm.cmd preview` sert `dist` avec l’API. Le déploiement statique de Figma Make ne contient pas l’API.

## Variables d’environnement (facultatives)

| Variable | Effet |
| --- | --- |
| `CARBONSCOPE_ALLOW_PRIVATE_HOSTS=1` | Autorise localhost et les réseaux privés (tests locaux uniquement) |
| `CARBONSCOPE_GREEN_CHECK=0` | Désactive la vérification Green Web Foundation |
| `CARBONSCOPE_DB` | Emplacement de la base SQLite |

## Limites

- Une page par analyse, en première visite sans cache, sans connexion, clic ni acceptation des cookies.
- Les flux continus (WebSocket, streaming) ne sont pas comptés.
- L’intensité carbone est la moyenne mondiale, quel que soit le pays des visiteurs.
- Un hébergeur vert ne réduit que la part « fonctionnement des centres de données » : environ 17 % de moins par vue.
- Ce sont des estimations pour comparer et prioriser, pas un bilan carbone réglementaire.

## Sources

- Sustainable Web Design, modèle v4 : https://sustainablewebdesign.org/estimating-digital-emissions/
- Green Web Foundation, API Greencheck : https://developers.thegreenwebfoundation.org/api/greencheck/v3/check-single-domain/
- US EPA, Greenhouse Gas Equivalencies Calculator : https://www.epa.gov/energy/ghg-equivalencies-calculator-calculations-and-references
