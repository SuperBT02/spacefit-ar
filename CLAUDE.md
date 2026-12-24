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

## Règle d'échelle (non négociable)

- **1 unité Three.js = 1 mètre**, partout : core, scène, catalogue, AR, exports GLB/USDZ.
- L'UI affiche et saisit en **cm** (1 décimale) ou mm. Toute conversion passe par
  `src/core/units` (`cm()`, `mm()`, `toCm()`, `formatCm()`…). Jamais de `* 100` / `/ 100` épars.
- Axes : **Y vers le haut**, sol à `y = 0`, face avant vers `+Z`.
  Dimensions produit : **L = X (largeur), P = Z (profondeur), H = Y (hauteur)**.
- Un objet posé a `boundingBox.min.y === 0`. Aucune mise à l'échelle n'est appliquée en AR.
- La règle vaut aussi pour **tout fichier importé** : le pipeline convertit en mètres, `Y` vers
  le haut, `min.y = 0`, puis remesure chaque sortie. Un format sans unité (OBJ, STL) exige une
  confirmation des cotes par l'utilisateur.
- Une mesure AR est affichée avec sa marge et ne déclenche jamais seule une fabrication.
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
npm run test         # vitest run (core : unités, document, historique, CSG)
```

Sur smartphone : même réseau Wi-Fi, ouvrir `https://<ip-du-pc>:5173`, accepter le certificat
auto-signé. La caméra et WebXR exigent HTTPS.

## Organisation du code

```
src/app        shell, routes, layout, providers
src/core       TypeScript pur, sans React : units, scene, commands, history, csg, geometry, fit, cutlist
src/three      briques R3F partagées : stage, materials, dimensions, SceneNodeRenderer
src/features   catalog | configurator | fit | cutlist | studio | ar | capture | gallery
src/stores     stores zustand transverses (creations, gallery, prefs)
src/lib        persistance IndexedDB, utilitaires navigateur
src/ui         design system (Button, Sheet, NumberInputCm…)
```

Dépendances autorisées : `core` ← `three` ← `features` ← `app`, et `ui` utilisable partout.
**`src/core` n'importe jamais React, R3F ni un fichier de `features`.**

### Cible monorepo (à partir de la phase SaaS 1)

```
apps/web            l'actuel src/ (app, features, three, stores, lib, ui)
apps/api            Hono sur Cloudflare Workers
packages/core       l'actuel src/core, mêmes règles
packages/contracts  schémas Zod partagés : API, jobs, EditPlan, RenderRecipe
workers/cad         Python : OpenCASCADE, contrôle dimensionnel
workers/blender     Python : scripts bpy versionnés
infra/db            migrations SQL, politiques RLS, tests d'isolation
```

Le passage au monorepo est un déplacement pur : aucun changement de comportement, mêmes tests
verts avant et après. Tant qu'il n'est pas fait, l'arborescence `src/` ci-dessus fait foi.

## Modèle de scène, CSG et historique

- Tout objet (catalogue ou création) est un `SceneDocument` : JSON pur, normalisé
  (`nodes: Record<NodeId, SceneNode>`), versionné (`schemaVersion`).
- Nœuds : `primitive` | `group` | `boolean` (union/subtract/intersect) | `shell` (Vider).
  Couper / Vider / Attacher **ajoutent un nœud** : jamais de modification destructive.
- Chemin de rendu unique : `src/three/buildSceneObject.ts` (document → graphe Three.js),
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
- **À venir, document v2** (phase SaaS 3) : nœud `asset` (référence et empreinte d'un fichier
  importé, jamais son contenu) et matières par pièce. Migration v1 → v2 pure et testée ; la v1
  reste lisible (créations locales, liens partagés).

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
- `tools/render-harness/` : banc de rendu de développement (visuels de maquette / README),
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
  générées une fois et mises en cache). Un modèle client n'entre que par le pipeline d'import
  et n'est lu que par URL signée.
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
- Tailwind v4, tokens dans `@theme` (`src/styles/index.css`) ; pas de couleurs en dur.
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
  permet de le forcer. Voir `resolveBase` dans `vite.config.ts`.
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
