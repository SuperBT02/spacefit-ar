# CLAUDE.md — SpaceFit AR

Application web de fit mobilier 3D & AR (catalogue fabricants, studio CAO sur-mesure,
test caméra à l'échelle 1:1, capture photo multi-angles). Le projet évolue d'un portfolio
local vers un **SaaS pour artisans** (premier client visé) et leurs clients finaux. Le code
doit être propre, modulaire, typé strictement, et de qualité « SaaS en production ».

Deux cibles issues du même code :
- **démo** : portfolio public, sans compte, données locales, GitHub Pages ;
- **saas** : comptes, organisations, données en région UE, Cloudflare.

Architecture détaillée : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — à relire avant toute
modification structurelle (modèle de scène, historique, AR, données, jobs). Cible SaaS : §10.

Référence fonctionnelle : **Cahier des charges du 24 décembre 2026**
(https://claude.ai/artifact/VFEEwq2EozW1MxiCL9KZck). Ses exigences sont numérotées `EF-xx` ;
un commit ou un test qui en réalise une la cite. En cas d'écart entre ce fichier et le cahier
des charges, le signaler à Rayen au lieu de trancher seul.

**Le cœur existant (`packages/core`, ancien `src/core`) ne se réécrit pas sans validation de
phase.** On l'étend par ajout (nouvelle commande, nouveau nœud, migration de schéma testée) ;
toute refonte d'un module existant se propose d'abord à Rayen.

## Règle d'échelle (non négociable)

- **1 unité Three.js = 1 mètre**, partout : core, scène, catalogue, AR, exports GLB/USDZ.
- L'UI affiche et saisit en **cm** (1 décimale) ou mm. Toute conversion passe par
  `packages/core/src/units` (`cm()`, `mm()`, `toCm()`, `formatCm()`…). Jamais de `* 100` / `/ 100` épars.
- Axes : **Y vers le haut**, sol à `y = 0`, face avant vers `+Z`.
  Dimensions produit : **L = X (largeur), P = Z (profondeur), H = Y (hauteur)**.
- Un objet posé a `boundingBox.min.y === 0`. Aucune mise à l'échelle n'est appliquée en AR.
- La règle vaut aussi pour **tout fichier importé** : le pipeline convertit en mètres, `Y` vers
  le haut, `min.y = 0`, puis remesure chaque sortie. Un format sans unité (OBJ, STL) exige une
  confirmation des cotes par l'utilisateur.
- Une mesure AR est affichée avec sa marge et ne déclenche jamais seule une fabrication :
  il faut une **version figée approuvée** et un **relevé sur place confirmé par l'artisan**
  (EF-06). Le passage « en fabrication » est impossible sans les deux.
- L'**original CAO est conservé intact** et reste la référence de fabrication (EF-24) ; tout
  ce que l'application affiche en est dérivé.
- **DWG refusé** à l'import, avec le conseil d'exporter en STEP ou en DXF (EF-20).
- Chaque conversion produit un **rapport de fidélité** : écart maximal, nombre de pièces,
  éléments ignorés ; rejet au-delà de la tolérance (EF-22).
- Rotations stockées en radians, affichées en degrés (snap 15° par défaut).

## Stack

React 19 · Vite 8 · TypeScript 6.0 strict · Tailwind CSS v4 · lucide-react · three ·
@react-three/fiber · @react-three/drei · three-bvh-csg · @react-three/xr · zustand + immer ·
idb-keyval · react-router (HashRouter, imposé par GitHub Pages) · fflate · qrcode-generator. Pas d'autre dépendance (ni service cloud) sans la justifier : taille, maintenance, licence, coût.

Stack SaaS retenue et phase d'arrivée de chaque outil : `docs/ARCHITECTURE.md` §10.3. Ne pas
installer un outil avant sa phase.

Versions épinglées volontairement (stabilité) :
- `three` et `@types/three` à la **même** version exacte (0.187.0) — les monter ensemble.
- `typescript` ~6.0 : typescript-eslint ne supporte pas encore TS 7.

## Commandes

```bash
npm install
npm run dev          # serveur local http://localhost:5173
npm run dev:host     # HTTPS + exposé sur le LAN (test caméra/AR sur smartphone)
npm run build        # tsc -b && vite build — doit passer sans erreur à la fin de chaque phase
npm run preview      # sert le build
npm run typecheck    # tsc -b --noEmit
npm run lint         # eslint
npm run test         # vitest run dans chaque workspace (core, web, api, contracts)
npm run db:start     # Postgres Supabase local (Docker requis), migrations appliquées
npm run db:test      # tests d'isolation pgTAP entre deux organisations
npm run db:reset     # rejoue toutes les migrations sur une base vide
npm run db:stop
npm run db:start:full    # base + connexion + REST, pour l'API et les parcours
npm run env:local        # écrit les réglages locaux (ignorés par git)
npm run admin:local -- adresse   # désigne l'administrateur de la plateforme, sur la base locale
npm run test:integration # API sur Supabase local, deux ateliers
npm run test:e2e         # parcours Playwright de la cible saas
npm run dev:saas -w @spacefit/web   # front avec comptes ; API : npm run dev -w @spacefit/api
npm run worker:cad:setup # installe le convertisseur CAO (Python 3.12, dans workers/cad/.venv)
npm run worker:cad       # convertisseur local sur http://127.0.0.1:8790/jobs
npm run worker:cad:test  # ses tests (pytest)
npm run worker:render:test # tests du worker de rendu, sans Blender (pytest)
npm run code:local -- adresse   # code de connexion sur la base locale, sans e-mail
npm run deploy:test      # publie la version de test en ligne (API puis front ; `-- api` ou `-- web` pour un seul)
```

Sur smartphone : même réseau Wi-Fi, ouvrir `https://<ip-du-pc>:5173`, accepter le certificat
auto-signé. La caméra et WebXR exigent HTTPS.

## Organisation du code

Monorepo npm workspaces (depuis la phase SaaS 1). Les commandes se lancent à la racine.

```
apps/web            application React : src/{app,features,three,stores,lib,ui}, tools/render-harness
apps/api            Hono sur Cloudflare Workers
packages/core       TypeScript pur, sans React : units, scene, commands, history, csg, geometry, fit, cutlist, import, brand
packages/contracts  schémas Zod partagés : API, puis jobs, EditPlan, RenderRecipe
infra/db            Supabase : migrations SQL, politiques RLS, tests d'isolation pgTAP
workers/cad         Python : OpenCASCADE et trimesh, conversion et remesure (local ; Modal quand l'API sera en ligne)
workers/blender     Python sur Modal : rendu Cycles, scripts bpy versionnés (pas encore déployé)
```

Dans `apps/web/src` :

```
app        shell, routes, layout, providers
three      briques R3F partagées : stage, materials, dimensions, SceneNodeRenderer
features   catalog | configurator | fit | cutlist | studio | ar | capture | gallery
           account | projects | client | assets | showcase | admin | assistant | render (cible saas seulement)
stores     stores zustand transverses (creations, gallery, prefs)
lib        persistance IndexedDB, utilitaires navigateur
ui         design system (Button, Sheet, NumberInputCm…)
```

Imports : `@/…` désigne `apps/web/src` ; le cœur s'importe par `@spacefit/core/<module>`
(alias Vite, Vitest et `paths` TypeScript vers `packages/core/src`).

Dépendances autorisées : `core` ← `three` ← `features` ← `app`, et `ui` utilisable partout.
`contracts` ne dépend que de Zod ; `api` dépend de `core` et `contracts`, jamais de `web`.
**`packages/core` n'importe jamais React, R3F, le DOM ni un fichier de `apps`.**

## Modèle de scène, CSG et historique

- Tout objet (catalogue ou création) est un `SceneDocument` : JSON pur, normalisé
  (`nodes: Record<NodeId, SceneNode>`), versionné (`schemaVersion`).
- Nœuds : `primitive` | `group` | `boolean` (union/subtract/intersect) | `shell` (Vider) |
  `asset` (fichier importé, document v2).
  Couper / Vider / Attacher **ajoutent un nœud** : jamais de modification destructive.
- Chemin de rendu unique : `apps/web/src/three/buildSceneObject.ts` (document → graphe Three.js),
  utilisé par la visionneuse, les vignettes hors écran, et plus tard l'AR, les exports et
  la capture. Géométries (`getPrimitiveGeometry`) et matières (`getMaterial`) viennent de
  caches partagés : ne jamais les `dispose()` depuis un composant.
- Catalogue : chaque meuble est décrit en cm par étendues min/max (`FurnitureBuilder`) ; un
  test vérifie que la boîte englobante du modèle égale les cotes de la fiche.
- La géométrie est **dérivée** : `core/csg/evaluate` (three-bvh-csg) avec cache par hash de
  sous-arbre. On ne stocke jamais de BufferGeometry dans le document ni dans l'historique.
- Toute mutation du document passe par une commande pure de `core/commands`, exécutée via
  `produceWithPatches` (immer). L'historique stocke les patches / inversePatches.
- Les interactions continues (gizmo, slider) sont regroupées en **transaction**
  (`beginTransaction` / `commitTransaction`) = une seule entrée d'historique.
- Sélection, caméra, outil actif : état UI, non historisé.
- **Document v2** : nœud `asset` (référence et empreinte d'un fichier importé, jamais son
  contenu) et matières par pièce (`setAssetPartMaterial`). `migrateDocument` passe de v1 à v2 sans
  toucher l'original ; la v1 reste lisible (créations locales, liens partagés). Un document ne
  passe en v2 qu'au moment où un fichier importé y entre.

## Studio (Phase 2) — points d'attention

- `core/commands` : toute modification du document est une « recette » pure ; `core/history`
  l'exécute via immer (`applyCommand`) et gère annuler/rétablir. Les réglages continus
  (curseurs, flèches clavier) passent un `coalesceKey` pour fusionner en une seule étape.
- Le gizmo ne touche PAS le document pendant le geste : seul l'objet Three.js bouge, la
  commande part au relâchement (`applyGizmoTransform`). Une mise à l'échelle devient de
  vraies dimensions (`scale` reste à 1), y compris pour un volume évidé.
- Une opération (`boolean`, `shell`) adopte la transformation de sa pièce principale
  (`adoptTransform`) ; un groupe a son pivot au centre de son contenu.
- `core/csg/evaluate` rend la géométrie dans le repère local du nœud. three-bvh-csg exprime
  son résultat dans le repère de l'opérande A : on « cuit » donc chaque opérande (clone +
  matrice) avant d'opérer. Les primitives n'ont aucun groupe de géométrie (`clearGroups`).
- Dimensions hors-tout affichées : `computeExactBounds` (CSG compris), jamais `computeBounds`
  seul dès qu'il peut y avoir une découpe.
- La vue Blueprint est en SVG (`core/geometry/outline`), pas en WebGL.
- Qualité : `three/quality.ts` et `three/stage/ambiances.ts` n'importent pas Three.js
  (utilisés par l'interface) ; tout canvas 3D passe par `QualityCanvas` + `StudioStage`.
- Persistance : `lib/persistence/creations.ts` (IndexedDB, sauvegarde automatique du Studio).
- `apps/web/tools/render-harness/` : banc de rendu de développement (visuels de maquette / README),
  hors build.

## Lots 2 et 3 — points d'attention

- **Verdict « Ça rentre »** : `core/fit` (pur, en mètres) ; l'emplacement saisi vit dans
  `stores/fitStore` (cm, persistant) ; les textes français sont dans `features/fit/fitMessages`.
- **Fiche de débit** : `core/cutlist` dérive les pièces du document (jamais stockées). Un
  `shell` sur un bloc devient ses panneaux ; un `boolean` de soustraction est listé à la boîte
  englobante du résultat, avec une remarque si la matière ne la remplit pas. `nesting.ts`
  place les panneaux sur des plaques (algorithme par étagères). Page : `/debit`.
- **Modèles réglables** : `features/configurator/models.ts`. Chaque modèle déclare ses
  réglages (cm), ses bornes croisées (`range`) et sa construction ; `normalizeValues` ramène
  toute valeur dans le domaine. Les réglages vivent dans l'adresse (`?l=160&h=200…`) : un test
  vérifie que la boîte englobante égale les cotes demandées. Pages : `/sur-mesure[/:id]`.
- **Partage par lien** : `core/scene/share.ts` (`packDocument` / `unpackDocument`, fflate).
  Tout document décodé est validé par `isSceneDocument` et reçoit un identifiant neuf.
  `?doc=` est compris par l'AR, le Studio et la fiche de débit (`features/ar/subject.ts`).
- **Mise en situation** : `three/stage/RoomContext` (mur, sol, silhouette de 1,75 m dessinée
  au canvas). La visionneuse garde l'angle de vue quand l'objet change.
- **Plusieurs meubles en AR** : `arStore` garde le meuble manipulé (`subject`, `placement`)
  et les autres (`others`). Chevauchement : `core/geometry/footprint` (axes séparateurs).
- **AR native, fonctions optionnelles** : `webxr/depthOccluder.ts` (occlusion, profondeur
  lue côté processeur) et `webxr/xrPhoto.ts` (photo via `camera-access`). Écrites d'après la
  spécification, NON vérifiables sur ordinateur : toute modification se teste sur Android.
- **Accessibilité** : `prefers-reduced-motion` neutralise animations et transitions
  (`styles/index.css`) ; le guidage du scan est annoncé (`aria-live`) et peut être dit à voix
  haute (`useVoice`, préférence `voiceGuidance`).

## AR (Phase 3) — points d'attention

- `features/ar/ArPage.tsx` est en plein écran, HORS de `AppShell`. Trois modes, choisis par
  `capabilities.ts` : `webxr` (Chrome Android), `camera` (getUserMedia + calibration),
  `preview` (fond neutre, sans caméra).
- Échelle 1:1 : `PlacedObject` n'applique aucune mise à l'échelle ; il recentre seulement
  l'objet sur son emprise au sol.
- Mode caméra : caméra virtuelle = hauteur + inclinaison + champ de vision (`arStore`
  `calibration`). Le gyroscope et les gestes écrivent directement sur la caméra Three.js
  via `SceneBridge` (pas de rendu React à 60 Hz). Lumière estimée depuis l'image vidéo
  (`useVideoLight`).
- WebXR : `webxr/XrView.tsx` (`@react-three/xr` v6). L'interface passe par `XRDomOverlay` ;
  `ArHud` n'utilise donc ni le routeur ni un contexte React de la page. Non testable sur
  ordinateur : vérifier sur un Android compatible ARCore après toute modification.
- WebXR, pose : seules les surfaces horizontales sont acceptées (normale du hit-test) ;
  l'objet est tenu par une ancre WebXR (`anchors`, optionnel) recréée après chaque glisser.
  Les gestes passent par `GestureLayer` (DOM) et le pont `interaction` de `XrView`.
- Quick Look : toujours `allowsContentScaling=0` dans le fragment du lien (`quickLookFragment`),
  sinon l'utilisateur peut agrandir le meuble et l'échelle 1:1 est fausse.
- Vignettes du catalogue : images statiques `features/catalog/thumbnails/<id>.webp` (première
  finition). Après modification d'un modèle ou d'une matière, les régénérer avec
  `renderCatalogThumbnails` du banc de rendu ; un test échoue si une vignette manque.
- Créations : fichier `.spacefit.json` (export / import validé par `isSceneDocument`).
- Exports : `exportModel.ts` (USDZ pour AR Quick Look iOS, GLB). Les maillages multi-matières
  issus du CSG sont éclatés par matière avant export.

## Environnements et parité dev / prod

La même pile sert de la phase 0 à la phase 6 : on ne développe pas sur une technologie pour
en déployer une autre.

| Environnement | Front | API | Base et connexion | Fichiers | Calcul CAO et rendu |
| --- | --- | --- | --- | --- | --- |
| **Démo portfolio** | GitHub Pages, statique, publique, sans compte | aucune | aucune (IndexedDB) | aucun | aucun |
| **Développement** | Vite local | `wrangler dev` | Supabase local (CLI, Docker) | simulé en local | mode simulé, puis Modal |
| **Test / MVP** | hébergement HTTPS gratuit (Cloudflare Pages ou Workers ; Vercel possible) | Hono sur Workers, qui sert aussi de proxy vers l'API Claude | Supabase UE, offre Free | R2 UE | Modal |
| **Production** | Cloudflare | Hono sur Cloudflare Workers | Supabase UE, offre Pro au passage en charge | Cloudflare R2 UE, liens signés de courte durée | Modal |

- **Supabase (UE) de bout en bout** pour la base et la connexion : mêmes migrations, mêmes
  politiques RLS et mêmes tests d'isolation dans tous les environnements. Les quatre
  barrières (base, API, fichiers, workers) existent dès le développement.
- **Modal est la seule cible de calcul** pour OpenCASCADE et Blender Cycles : conteneurs
  isolés, sans réseau, coût nul au repos. **Aucun worker GPU local n'est requis** sur le poste
  de développement. Phases 0 à 2 : mode simulé ou léger (`JOBS_MODE=mock`, réponses
  enregistrées) derrière la même interface de job ; les jobs Modal réels s'activent en phase 3
  (CAO) et en phase 5 (rendu).
- **La démo portfolio n'est jamais utilisée pour le service commercial** (GitHub Pages
  l'interdit). Elle reste publique, sans compte et sans appel serveur.
- Un environnement ne lit jamais les données ni les secrets d'un autre. Le choix de la cible
  se fait au build (`VITE_TARGET=demo | saas`), jamais par un test du nom de domaine.
- Aucun compte, service payant ou projet cloud n'est créé sans l'accord de Rayen.

## SaaS : données et sécurité

- Chaque table porte `org_id` et une politique RLS, refus par défaut. **Toute migration ajoute
  ou met à jour son test d'isolation entre deux organisations.**
- L'API déduit l'`org_id` de l'adhésion en base, jamais de la requête.
- Rôles à trois niveaux : plateforme (`super_admin`), organisation (`owner`, `member`), projet
  (`client`). Un client final n'est jamais membre d'une organisation.
- Fichiers : bucket privé, clés `org/{orgId}/…`, URL signées de courte durée.
- Aucun secret dans le dépôt ni dans le bundle web. Aucun appel LLM depuis le navigateur.
- Une `DocumentVersion` est immuable ; une approbation vise une version précise.
- Pas de données de vrais clients avant les formalités INPDP (Tunisie), ni de clients UE avant
  la conformité RGPD. En développement : données fictives uniquement.

## Projets clients (phase SaaS 2) — points d'attention

État détaillé : `docs/ARCHITECTURE.md` §10.10.

- **Le client final n'a aucune politique RLS sur les tables.** Il passe uniquement par les fonctions
  `guest_*` de la base, qui vérifient son invitation pour un projet. Ne jamais lui ouvrir une table.
- Version, invitation, commentaire, relevé et fabrication s'écrivent par des fonctions de la base, pas par
  un `insert` direct : c'est elles qui tiennent l'enchaînement (EF-03, EF-06).
- Les cotes d'une version sont mesurées par l'API sur le document lu en base, jamais reprises de la requête.
- Toute longueur est en mètres dans la base, l'API et les contrats ; l'interface saisit en cm par
  `features/projects/format.ts` (`fromField`, `toField`), qui passe par `core/units`.
- Aucun prix sur les écrans du client tant que les devis ne sont pas spécifiés.
- E-mails : uniquement par le port `Mailer` de l'API (`apps/api/src/mailer.ts`). La clé Resend vit dans
  `apps/api/.dev.vars` (ignoré par git), jamais dans une variable `VITE_`. Sans clé, rien ne part.
- Le serveur de développement de Rayen tourne souvent déjà : `E2E_WEB_URL=http://localhost:5173 npm run test:e2e`.

## Import de fichiers CAO (phase SaaS 3) — points d'attention

État détaillé : `docs/ARCHITECTURE.md` §10.11.

- **Aucune table de l'import ne s'écrit directement**, même par un membre : `create_asset`,
  `asset_uploaded`, `confirm_asset`. Le résultat d'un job s'écrit par `job_report`, sans session,
  avec le secret à usage unique de ce job. Ne jamais donner de clé de service à l'API ni au convertisseur.
- Les clés de stockage sont calculées par la base (et par `files.ts`, à l'identique) : elles ne
  viennent jamais de la requête ni du convertisseur.
- La tolérance (`CONVERSION_TOLERANCE_M`) est appliquée par l'API, pas seulement par le convertisseur.
- L'échelle et la face avant passent par `core/import` (`proposeScale`, `scaleFromKnownDimension`,
  `scaledSize`). Convention de face : `FRONT_QUARTER_TURNS`, la même que `workers/cad/spacefit_cad/place.py`.
- Un nœud `asset` a son origine au centre de sa boîte, comme une primitive ; le modèle, lui, est
  posé à `y = 0`. Il ne s'étire, ne se coupe ni ne s'évide : les commandes le refusent.
- Modèles importés : `three/assets/assetModels` (cache borné, octets vérifiés contre l'empreinte,
  `dispose` strict à l'éviction). Tout ce qui appelle `buildSceneObject` hors de `SceneObject`
  passe par `useAssetModels` ou `ensureAssetModels`.
- Un document qui contient un fichier importé ne se met pas dans un lien : tester `isShareable`
  avant `packDocument`. Pour l'AR, `arPath` (`features/ar/subject`).
- Convertisseur : un fichier = un processus ; chaque sortie est relue et remesurée avant d'être
  envoyée ; aucun fichier tiers dans le dépôt (les tests fabriquent les leurs).
- En développement : `JOBS_MODE=mock` (défaut de `npm run env:local`) ou `JOBS_MODE=http` avec
  `npm run worker:cad`. Après un changement de `.dev.vars`, relancer l'API.

## Plateforme, vitrine et marque (phase SaaS 4) — points d'attention

État détaillé : `docs/ARCHITECTURE.md` §10.12.

- **Phase de test : aucune offre d'abonnement, aucun prix fixe.** Ni formule ni paiement à l'écran. Le seul
  montant qu'un client voit est celui que l'artisan écrit dans son devis.
- **L'inscription libre est fermée.** Un atelier n'existe que par `admin_create_organization` ; un compte ne
  naît que pour une adresse invitée (`hook_before_user_created`). Dans un test, poser l'atelier directement
  (`seedOrganization`, `orgFor`, `inviteWorkshop`, `pg_temp.make_org`), jamais par une route publique.
- **Trois niveaux d'accès** (`stores/accessStore`, `app/RequireAccess`) : visiteur (3D, verdict, devis),
  client invité (en plus : AR, photos), artisan (outils de métier). Ils n'ont rien d'une barrière : la
  base et l'API en restent les seules. La démo garde tout.
- **Administrateur** : inscrit à la main dans `platform_admins` (`npm run admin:local -- adresse` en local),
  jamais par un écran. Toute fonction `admin_*` vérifie la table ET une deuxième preuve de moins d'une heure.
- **L'espace admin ne montre que des compteurs.** Tout accès au contenu d'un atelier passe par
  `admin_open_content` : motif, 30 minutes, lecture seule, journal (EF-44). Ne jamais ajouter une fonction
  admin qui rend un document ou un fichier.
- **Le rôle `anon` n'a aucun droit sur une table** : un visiteur passe par les fonctions `public_*`, qui ne
  rendent que ce qu'un atelier ACTIF a publié. Toute nouvelle fonction publique se teste dans `showcase.test.sql`.
- **Un atelier en attente ou suspendu** est exclu par `private.is_org_member` : ne pas contourner cette
  fonction par un test direct sur `memberships`.
- Marque : deux couleurs `#rrggbb` et un logo matriciel, rien d'autre. Le contraste se calcule dans
  `core/brand`, à l'affichage ; aucune valeur CSS venue d'un atelier n'atteint la page.
- Matières d'un meuble publié : `materialOptionsSchema` (`packages/contracts/src/materials.ts`). Une demande
  de devis enregistre la matière résolue, pas un indice.
- Le domaine propre s'ajoute au sous-domaine, il ne le remplace jamais (EF-42). Seul l'administrateur le met en service.
- Local : le crochet d'inscription et le TOTP sont réglés dans `infra/db/supabase/config.jsonc` ; après un
  changement, `npm run db:stop` puis `npm run db:start:full`.

## Bibliothèque de matières (depuis le 29/12/2026) — points d'attention

État détaillé : `docs/ARCHITECTURE.md` §10.13.

- **Les dix matières d'origine ne changent ni d'identifiant ni de rendu** (`oak`, `walnut`…) : des
  créations, des liens et des versions figées les utilisent. La bibliothèque (55 matières, clés en
  français : `hetre`, `marbre-beige-veine`…) s'étend par ajout dans `core/scene/materials.ts`. Changer le
  rendu d'une matière existante impose d'augmenter `MATERIAL_LIBRARY_VERSION`.
- Une matière de la bibliothèque a trois cartes à l'échelle réelle : couleur, **normales** (pas de `bump`,
  que l'export USDZ ignore) et rugosité. Générées : `three/materials/libraryPatterns.ts`, un générateur
  par matière, **périodique** (un test vérifie le raccord bord à bord). Scannées : `three/materials/scans`.
- **Matière teintable** (tissus, laques, acier thermolaqué) : la texture est en nuances autour du blanc
  et `material.color` porte la teinte. Les autres ont leur couleur dans la texture ; `color` n'y sert
  qu'à poser une teinte sur un bois. La finition (`finish`, bois seulement) règle la brillance.
- **Textures scannées : seule exception à « aucun asset externe »**, validée par Rayen le 29/12/2026
  pour les marbres veinés. Licence CC0 uniquement, fichiers copiés dans le dépôt, jamais chargés depuis
  un site tiers, source et licence consignées dans `scans/LICENCES.md`. Elles portent un nom d'aspect
  (« Marbre beige veiné »), jamais un nom de carrière.
- Une texture scannée arrive après le premier rendu. Tout rendu unique (vignette, export AR, capture)
  attend `ensureMaterialTextures(doc)` ; les vues R3F se redessinent seules (`StudioStage`).
- **Palette de l'atelier** : table `org_materials`, écrite par `set_workshop_materials` seulement. Sur un
  meuble publié, la première option d'une partie est la matière du meuble ; les autres doivent venir de
  la palette (`publish_showcase_item`, code `SF014`). Une palette vide ne restreint rien.
- **Zoom automatique** : `core/geometry/closeUp.ts` choisit UNE pièce de la partie modifiée (jamais le
  centre de quatre pieds) ; `ProductViewer` y mène la caméra. Un geste l'arrête, les animations
  réduites le remplacent par un changement de cadrage sans mouvement.
- L'éclairage studio éclaircit beaucoup les surfaces claires : les teintes de la bibliothèque sont
  calées en conséquence (`albedoGamma`). Juger une couleur sur un rendu, pas sur son code.

## Version de test en ligne (depuis le 29/12/2026) — points d'attention

Offres gratuites, comptes fictifs seulement, séparée de la démo publique. Non indexée, mais ouverte
à qui a l'adresse.

- Front : Worker `spacefit-test` (`apps/web/wrangler.test.jsonc`). API : Worker `spacefit-api-test` (`env.test` de
  `apps/api/wrangler.jsonc`). Base, connexion et fichiers : projet Supabase `spacefit-test` (Paris).
  Convertisseur : application Modal `spacefit-cad` (`workers/cad/modal_app.py`, déployée depuis `workers/cad`).
- **Le dépôt est public : aucune adresse de cet environnement n'y figure**, ni dans un commit, ni dans un
  commentaire. Le front lit les siennes dans `apps/web/.env.test.local` (ignoré par git) ; l'API garde les
  siennes dans les secrets du Worker, listés en tête de `env.test`.
- **Fichiers sans R2** : le stockage Supabase, par le protocole S3 (`apps/api/src/s3Bucket.ts`), derrière
  la même interface `Bucket` que R2, qui reste la cible de production. Plafond de 50 Mo par fichier sur
  cette offre : `MAX_ASSET_MB` (API) et `VITE_MAX_ASSET_MB` (front) doivent rester égaux.
- `CAD_WORKER_TOKEN` de l'API est le même jeton que le secret Modal `spacefit-cad`.
- Le même compte Supabase porte un autre projet, sans rapport : vérifier la référence avant toute
  commande distante. `supabase db push` vise la base LOCALE sans `--remote`. Ne pas lier `infra/db` au
  projet distant : travailler depuis une copie du dossier.
- Réglages de connexion distants : `supabase config push`, avec l'adresse du site à la place de
  `localhost`. Le modèle d'e-mail du code exige un SMTP personnalisé sur l'offre gratuite (Resend ; sans
  domaine vérifié, les codes n'arrivent qu'à l'adresse du compte Resend).
- Toute requête du convertisseur vers l'API porte un `user-agent` : Cloudflare refuse celui d'urllib (erreur 1010).

## Guide de première connexion (depuis le 29/12/2026) — points d'attention

État détaillé : `docs/ARCHITECTURE.md` §10.14.

- `features/guide`, cible saas seulement. L'état (pages vues, guide arrêté) suit le compte : table
  `guide_states`, écrite par `update_guide` seulement ; la carte du client invité par `guest_guide`.
- Tous les textes sont dans `features/guide/content.ts`. Une étape montre un élément par un sélecteur CSS
  sur ce que la page expose déjà (rôle, libellé, lien) : après avoir renommé un `aria-label` ou déplacé un
  lien d'une page guidée, relire son guide.
- Une page nouvelle n'a un guide que si sa clé est ajoutée à `GUIDE_PAGES` (contrats), à `pages.ts` et à
  `PAGE_GUIDES`.
- L'essai à la caméra passe par `GuideGate` : le guide s'affiche avant que la caméra démarre, jamais dessus.
- Les parcours Playwright coupent le guide (`spacefit.guide = off` dans `playwright.config.ts`).

## Assistant et rendu (phase SaaS 5) — points d'attention

État détaillé : `docs/ARCHITECTURE.md` §10.15.

- **L'IA rend un plan, elle ne modifie rien.** `applyEditPlan` (`core/editplan`) le vérifie puis l'applique en
  entier, ou le rejette en entier : jamais d'arrondi au pas, jamais de rabat dans les bornes. Le plan n'est
  jamais appliqué par le serveur ; l'artisan confirme l'avant et l'après, mesurés sur les deux modèles.
- **La consigne, la fiche et les noms des champs du plan sont ceux de l'essai des 20 demandes** (Sonnet 5.6,
  20 sur 20 à trois passes). Toute modification se rejoue sur ce jeu avant d'être mise en service.
- Sur un fichier importé, l'assistant ne change que les matières, dans la palette de l'atelier.
- **Ne part chez le fournisseur que la phrase de l'artisan et la fiche du meuble.** Ni compte, ni atelier,
  ni client, ni fichier. Le texte d'une demande n'est jamais gardé en base.
- `ai_tasks` et `renders` ne s'écrivent que par leurs fonctions : réserver, puis solder avec le secret à
  usage unique. **Tout échec rend l'unité** (EF-34) ; le coût réel reste compté dans la dépense du mois.
- Un rendu ne redimensionne, ne déplace ni ne retouche le meuble. Le worker ET l'API vérifient que le modèle
  rendu a les cotes annoncées, à 1 mm près. Aucune étape générative ne passe sur l'image.
- `RenderRecipe` : des choix dans des listes, lus par nos scripts `bpy` (`workers/blender`). Aucun code généré.
- Aucun prix côté atelier ni côté client : des nombres de demandes et de rendus. Les montants sont à l'admin.
- En développement : `ASSISTANT_MODE=mock` et `RENDER_MODE=mock` (défauts de `npm run env:local`). Le worker
  de rendu ne sert qu'une API en ligne. Après un changement de `.dev.vars`, relancer l'API.
- Appliquer une migration nouvelle sans vider la base locale : `npx supabase migration up --workdir infra/db`.
  `npm run db:reset` efface les comptes locaux : demander à Rayen avant.
- Connexion locale sans e-mail : `npm run code:local -- adresse`.

## SaaS : IA et workers

- L'IA produit un `EditPlan` JSON validé, exécuté par les commandes de `core/commands`. Elle ne
  modifie jamais le document ni la géométrie directement.
- Changement de cotes par IA : **meubles paramétriques seulement**. Sur un fichier importé, l'IA
  ne change que les matières.
- Les longueurs venant de l'IA portent leur unité (`{ value, unit }`) ; `core/units` convertit.
  Les cotes affichées sont mesurées sur le résultat, jamais reprises de la réponse.
- Rendu : l'IA produit une `RenderRecipe`, lue par nos scripts `bpy`. **Aucun code généré n'est
  exécuté**, sauf future voie expérimentale en microVM jetable, sans réseau ni secret.
- Un fichier client est non fiable : conversion en bac à sable, scripts intégrés désactivés.
- Tout job a une clé d'idempotence, une durée maximale et un quota réservé puis confirmé ou rendu.
  **Un rendu ou une conversion en échec ne débite pas le quota** (EF-34).

### API Claude : test et garde-fous

- La clé vit **uniquement côté serveur** (secret Cloudflare, `.dev.vars` non commité en
  local). **Jamais de variable `VITE_`**, jamais dans le bundle, jamais dans le dépôt. Le
  navigateur appelle notre API, qui appelle Claude.
- En test : crédits API mensuels inclus dans l'abonnement Max (100 $ par mois, vérifié le
  24/12/2026). Ils sont distincts de l'usage de Claude Desktop et de Claude Code, se réclament
  en liant une organisation Claude Console, ne se reportent pas d'un mois à l'autre, et les
  appels s'arrêtent quand ils sont épuisés si aucun crédit n'a été acheté. Les conditions de
  ces crédits (« Supplemental Credit Terms ») restent à lire avant d'y brancher de vrais
  clients : en production, prévoir une organisation Console facturée à l'usage.
- **Plafond avant revenus : 50 $ par mois**, appliqué deux fois : limite de dépense de
  l'espace de travail dans la Console, et budget tenu par notre passerelle IA (refus poli une
  fois atteint, par organisation et au total).
- Plan d'édition structuré (`EditPlan`) uniquement : **aucune exécution de code arbitraire en
  production**.

## Conventions TypeScript

- `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`.
- Interdit : `any`, `@ts-ignore`, `as unknown as`. `@ts-expect-error` seulement avec commentaire.
- Unions discriminées (`kind`, `type`) + `switch` exhaustif (`assertNever`).
- Ids typés par « brand » (`NodeId`, `MaterialId`, `ProductId`).
- Composants : fonctions nommées, un composant exporté par fichier, `PascalCase.tsx` ;
  hooks `useXxx.ts` ; modules non React `camelCase.ts`.
- Pas d'export par défaut (sauf pages lazy-loadées si nécessaire).

## Conventions 3D / R3F

- **Aucun asset non maîtrisé** (modèle, HDRI, texture ou police venant d'un CDN tiers).
  Interface, catalogue et démo restent **procéduraux** (géométries et textures PBR canvas,
  générées une fois et mises en cache). Seule exception : les textures scannées CC0 de la
  bibliothèque de matières, copiées dans le dépôt (voir « Bibliothèque de matières »). Un modèle client n'entre que par le pipeline d'import
  et n'est lu que par URL signée.
- **Nuance en mode SaaS** : les assets externes autorisés sont ceux de l'organisation, sortis
  de notre pipeline. Ils passent par un cache borné (clé = empreinte du dérivé), et tout ce
  qui en sort est libéré strictement (`dispose` des géométries, matières et textures) : un
  GLB client peut peser 20 Mo, une fuite se paie sur mobile. Les caches partagés procéduraux
  gardent leur règle : jamais de `dispose` depuis un composant.
- Libérer géométries, matériaux et textures créés manuellement (`dispose`) au démontage.
- Ne jamais créer d'objets Three dans le corps d'un rendu sans `useMemo`.
- Pas de `setState` React dans `useFrame` : muter les refs.
- Recalcul CSG au relâchement d'un gizmo, pas à chaque frame.
- Canvas AR/capture : `preserveDrawingBuffer: true`, `alpha: true`.
- Ombres : `PCFShadowMap` (`shadows="percentage"` en R3F) — `PCFSoftShadowMap` a été retiré
  de three. Pas de `<Text>` drei (police chargée depuis un CDN) : étiquettes en sprites canvas.
- Aucun travail périodique hors écran ne doit dépendre de `requestAnimationFrame`
  (suspendu en arrière-plan) : utiliser `setTimeout`.
- Routes AR et Studio chargées en lazy (`React.lazy`).

## UI / UX

- Mobile-first pour l'AR et le catalogue, ergonomie desktop pour le Studio.
- Langue de l'interface : **français**. Code, noms de variables et commits : anglais.
- Tailwind v4, tokens dans `@theme` (`apps/web/src/styles/index.css`) ; pas de couleurs en dur.
- Style validé le 28/12/2026 : fond de halos flous, verre, gris/blanc/noir et un seul accent orange,
  Host Grotesk. Il vit dans `apps/web/src/styles/atmosphere.css` (classes `sf-*` : `sf-scene`,
  `sf-glass`, `sf-glass-strong`, `sf-glass-dark`, `sf-card`, `sf-title`, `sf-rise`…) et le composant
  `Halos`. Une grille de cartes répétées utilise `sf-card` (sans flou d'arrière-plan), le verre
  flouté est réservé aux barres et aux panneaux : trop de surfaces floutées coûtent cher sur téléphone.
- White-label : la marque d'une organisation surcharge les variables CSS à l'exécution, avec
  contraste AA vérifié. Aucun CSS libre.
- Accessibilité : boutons icône avec `aria-label`, focus visible, cibles tactiles ≥ 44 px.
- Toujours gérer : permission caméra refusée, HTTPS absent, WebXR non supporté.

## Hébergement de la démo : GitHub Pages

Cette section ne concerne que la **démo**. GitHub Pages n'autorise pas un SaaS commercial : la
cible `saas` est servie par Cloudflare, avec `BrowserRouter` et une préproduction.

La démo est un site 100 % statique publié sur GitHub Pages (HTTPS natif, requis pour
la caméra et WebXR sur smartphone).

- **`base` Vite** : `/` en dev ; en build de production, `/<nom-du-dépôt>/`, déduit de
  `GITHUB_REPOSITORY` (CI) ou de `git remote get-url origin` (build local). `VITE_BASE`
  permet de le forcer. Voir `resolveBase` dans `apps/web/vite.config.ts`.
- **Aucun chemin absolu** vers un asset dans le code (`/image.png` casserait sous
  `/<dépôt>/`) : importer l'asset ou utiliser `import.meta.env.BASE_URL`.
- **Routage (démo)** : `HashRouter` uniquement (`/#/studio`). Jamais de `BrowserRouter` ni de route
  qui dépende d'une réécriture serveur : un rafraîchissement donnerait un 404 sur Pages.
- **Déploiement** : `.github/workflows/deploy.yml` (lint + tests + build puis
  `actions/deploy-pages`) se déclenche **uniquement sur un push vers `prod`**.
  Réglage unique côté GitHub : Settings › Pages › Source = « GitHub Actions ».

## Git : deux branches, `dev` et `prod`

- **`dev`** — branche de travail par défaut : fonctionnalités, prototypes, correctifs,
  étapes intermédiaires. Tout le développement se fait ici.
- **`prod`** — version en ligne, strictement stable (celle que voient les recruteurs).
  **On ne code jamais directement sur `prod`** : elle ne reçoit que des fusions de `dev`.

Règles de commit et de push :

1. **Travail en cours, sous-étape, correctif** : commit au format Conventional Commits
   (`feat:`, `fix:`, `refactor:`, `chore:`, `docs:`, `test:`…), en anglais, puis push sur `dev`.
2. **Fin de phase / version stable** : seulement après (a) `npm run build` sans erreur
   TypeScript/Vite, et (b) la validation explicite de Rayen — fusionner `dev` dans `prod`
   (`git checkout prod && git merge --no-ff dev`), pousser `prod` (ce qui met en ligne),
   puis revenir sur `dev`.
3. **Avant CHAQUE `git push`** : annoncer à Rayen la branche visée (`dev` ou `prod`) et
   résumer en 2 lignes l'avancement inclus.
4. Ne jamais pousser sur `prod` sans validation, ne jamais forcer (`--force`) une branche
   partagée, ne jamais committer `node_modules`, `dist` ou des secrets.

## Workflow

- Phases 0 → 4 du portfolio, puis phases SaaS 0 → 6 (`docs/ARCHITECTURE.md` §10.6). **À la fin de chaque phase : `npm run build` sans erreur
  TypeScript, puis attendre la validation de Rayen avant la phase suivante.**
- Toute logique du core est couverte par des tests Vitest (`*.test.ts` à côté du fichier).
- Commits : Conventional Commits en anglais (`feat(studio): add hollow tool`).
