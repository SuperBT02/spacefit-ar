# SpaceFit AR — Architecture (Étape 0)

> Document de conception validé avant toute écriture de code applicatif.
> Règle d'or : **1 unité Three.js = 1 mètre**. L'UI affiche en cm (ou mm).

---

## 1. Stack retenue (versions vérifiées le 21/12/2026)

| Domaine | Paquet | Version | Note |
|---|---|---|---|
| UI | `react` / `react-dom` | 19.x | R3F 9 exige React 19 (compatible avec « React 18+ ») |
| Build | `vite` | 8.x | + `@vitejs/plugin-react`, `@vitejs/plugin-basic-ssl` (HTTPS en LAN pour la caméra) |
| Langage | `typescript` | strict | `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes` |
| Style | `tailwindcss` | 4.x | via `@tailwindcss/vite`, tokens dans `@theme` |
| Icônes | `lucide-react` | latest | |
| 3D | `three` | 0.188 | + `@types/three` |
| R3F | `@react-three/fiber` / `@react-three/drei` | 9.x / 10.x | |
| CSG | `three-bvh-csg` | 0.0.x | **utilisé en impératif** (voir §3), pas `@react-three/csg` |
| WebXR | `@react-three/xr` | 6.x | hit-test, anchors, session `immersive-ar` |
| État | `zustand` + `immer` | 5.x / 11.x | patches immer pour l'Undo/Redo |
| Persistance | `idb-keyval` | 6.x | IndexedDB (créations + photos), `localStorage` pour les préférences |
| Routage | `react-router` | 7.x | ajout léger, hors stack imposée : à valider |
| Tests | `vitest` | latest | tests unitaires du cœur (unités, document, historique, CSG) |

Pourquoi `three-bvh-csg` en direct plutôt que `@react-three/csg` : le composant JSX recalcule la
géométrie à chaque rendu React et vit dans l'arbre de rendu. Nous voulons au contraire un
**document de scène pur (JSON)**, évalué hors React, mis en cache, sérialisable, et réutilisable
tel quel par l'AR, les exports GLB/USDZ et la capture. `@react-three/csg` utilise de toute façon
`three-bvh-csg` en interne.

---

## 2. Arborescence des dossiers

```
spacefit-ar/
├─ CLAUDE.md                     # conventions projet (lu par Claude)
├─ README.md                     # orienté recruteurs (Phase 4)
├─ docs/ARCHITECTURE.md          # ce document
├─ index.html
├─ vite.config.ts
├─ tsconfig*.json
├─ public/                       # favicon, manifest — aucun modèle 3D externe
└─ src/
   ├─ main.tsx
   ├─ app/                       # shell applicatif
   │  ├─ App.tsx, routes.tsx
   │  ├─ layout/                 # AppShell, NavBar (desktop), BottomTabBar (mobile)
   │  └─ providers/              # ErrorBoundary, Toasts, Theme
   │
   ├─ core/                      # TypeScript pur — AUCUN import React (testable en Node)
   │  ├─ units/                  # m ↔ cm ↔ mm, formatage, arrondis, snap
   │  ├─ scene/                  # SceneDocument : types, fabrique de nœuds, requêtes, validation
   │  ├─ commands/               # commandes métier (addPrimitive, cut, hollow, attach, …)
   │  ├─ history/                # moteur Undo/Redo à base de patches immer + transactions
   │  ├─ csg/                    # évaluation SceneDocument → BufferGeometry (three-bvh-csg), cache
   │  ├─ geometry/               # primitives paramétriques, bounding box, snap aux faces
   │  └─ export/                 # GLTF/GLB, USDZ, PNG composite
   │
   ├─ three/                     # briques R3F partagées entre modules
   │  ├─ stage/                  # StudioStage (lumières, ombres, sol), Environment procédural
   │  ├─ materials/              # bibliothèque PBR procédurale (textures canvas générées)
   │  ├─ dimensions/             # DimensionLines L×P×H (cotes 3D)
   │  └─ SceneNodeRenderer.tsx   # rend un SceneDocument (catalogue OU création) en <mesh>
   │
   ├─ features/
   │  ├─ catalog/
   │  │  ├─ data/                # manufacturers.ts, products.ts (dimensions exactes en cm)
   │  │  ├─ models/              # générateurs procéduraux → SceneDocument (sofa, bookshelf…)
   │  │  ├─ components/          # CatalogGrid, Filters, ProductCard, ProductSheet, Viewer3D
   │  │  └─ hooks/               # useCatalogFilters
   │  ├─ studio/
   │  │  ├─ store/               # studioStore (document + sélection + historique)
   │  │  ├─ blueprint/           # vues ortho dessus/face/profil, grille graduée, cotes
   │  │  ├─ viewport/            # vue 3D perspective, TransformControls, gizmos
   │  │  ├─ panels/              # Calques, Inspecteur (cm), Matériaux, Outils
   │  │  └─ tools/               # Couper, Vider, Attacher, Transformer (UI des commandes core)
   │  ├─ ar/
   │  │  ├─ capabilities.ts      # détection WebXR / iOS / getUserMedia
   │  │  ├─ webxr/               # session immersive-ar, Reticle, hit-test, ancrage, ombre
   │  │  ├─ fallback/            # CameraFeed, calibration sol, gestes tactiles
   │  │  ├─ quicklook/           # export USDZ + lien rel="ar"
   │  │  └─ overlay/             # HUD : rotation, cotes, changement d'article/matière
   │  ├─ capture/                # capture composite, assistant 4 angles, planche auto
   │  └─ gallery/                # galerie, filigrane, export individuel / ZIP
   │
   ├─ stores/                    # stores transverses : creationsStore, galleryStore, prefsStore
   ├─ lib/persistence/           # wrappers IndexedDB, migrations de schéma versionné
   ├─ ui/                        # design system : Button, Sheet, Slider, NumberInputCm, Tabs…
   └─ styles/                    # index.css (Tailwind v4 @theme)
```

Règle de dépendances (à faire respecter par la revue) :
`ui` ← `three` ← `features` ← `app` ; `core` ne dépend de **rien** de React ni de `features`.

---

## 3. Le modèle de scène : SceneDocument (arbre CSG non destructif)

### 3.1 Principe

Chaque objet (meuble du catalogue **ou** création perso) est un `SceneDocument` : un arbre
**de données JSON pures**, normalisé (table `nodes` indexée par id). La géométrie n'est jamais
stockée : elle est **recalculée** à partir de l'arbre (comme un historique paramétrique de CAO).
Les opérations Couper / Vider / Attacher ne détruisent rien : elles **ajoutent un nœud
opération** au-dessus des opérandes. On peut donc toujours éditer une pièce après l'avoir coupée.

```ts
type NodeId = string & { readonly __brand: 'NodeId' };
type Meters = number;          // convention : toutes les longueurs du core sont en mètres
type Radians = number;

interface Transform { position: Vec3; rotation: Euler; /* radians */ scale: Vec3 }

type SceneNode =
  | PrimitiveNode   // feuille : géométrie paramétrique
  | GroupNode       // assemblage parent-enfant (Attacher sans fusion)
  | BooleanNode     // union / subtract / intersect (Attacher fusion, Couper)
  | ShellNode;      // Vider : évidement avec épaisseur de paroi

interface BaseNode {
  id: NodeId;
  name: string;
  parentId: NodeId | null;
  transform: Transform;        // relatif au parent
  visible: boolean;
  locked: boolean;
}

interface PrimitiveNode extends BaseNode {
  kind: 'primitive';
  shape:
    | { type: 'box';      width: Meters; depth: Meters; height: Meters; bevel?: Meters }
    | { type: 'panel';    width: Meters; depth: Meters; thickness: Meters }
    | { type: 'cylinder'; radius: Meters; height: Meters; segments: number }
    | { type: 'sphere';   radius: Meters }
    | { type: 'tube';     profile: 'round' | 'square'; outer: Meters; wall: Meters; length: Meters };
  materialId: MaterialId;
}

interface GroupNode   extends BaseNode { kind: 'group';   childIds: NodeId[] }

interface BooleanNode extends BaseNode {
  kind: 'boolean';
  op: 'union' | 'subtract' | 'intersect';
  baseId: NodeId;              // opérande A (porte le matériau du résultat)
  toolIds: NodeId[];           // opérandes B… (cachés dans le rendu final)
}

interface ShellNode   extends BaseNode {
  kind: 'shell';
  sourceId: NodeId;
  wall: Meters;                // épaisseur de paroi (saisie en cm dans l'UI)
  openFaces: Array<'top' | 'bottom' | 'front' | 'back' | 'left' | 'right'>;
}

interface SceneDocument {
  schemaVersion: 1;
  id: string;
  name: string;
  rootIds: NodeId[];
  nodes: Record<NodeId, SceneNode>;
  materials: Record<MaterialId, MaterialSpec>;   // overrides couleur/rugosité/métal
  meta: { source: 'catalog' | 'studio'; productId?: string; createdAt: number; updatedAt: number };
}
```

### 3.2 Les outils comme transformations de l'arbre

```
Avant                         Couper (plan ou volume)          Vider (paroi 1,8 cm, face avant ouverte)
─────                         ───────────────────────          ────────────────────────────────────────
root                          root                             root
└─ Bloc A                     └─ ⊖ subtract  (nouveau)          └─ ▢ shell wall=0.018 open=[front]
                                 ├─ base: Bloc A                   └─ source: Bloc A
                                 └─ tool: Coupeur (caché)

Attacher — fusion             Attacher — groupement
───────────────────           ─────────────────────
└─ ⊕ union                    └─ ▣ Groupe "Caisson"
   ├─ base: Plateau              ├─ Plateau
   └─ tool: Pied                 └─ Pied   (aligné bord-à-bord par snap aux faces)
```

- **Couper par plan** : le plan devient un `PrimitiveNode` box « demi-espace » de grande taille,
  orienté par le plan, utilisé comme `tool` d'un `subtract`. Une seule mécanique CSG pour tout.
- **Vider** : évalué comme `source − inset(source, wall)` ; les faces ouvertes prolongent le
  volume intérieur au-delà de la face concernée. Paramètre éditable après coup.
- **Dégrouper / Défaire une opération** : commande `unwrapOperation` qui remet les opérandes à la
  racine (l'arbre étant non destructif, c'est trivial et réversible).

### 3.3 Évaluation et cache (`core/csg`)

```
SceneDocument ──► evaluate(nodeId) ──► BufferGeometry (+ groupes de matériaux)
                       │
                       ├─ primitive : générateur paramétrique (core/geometry)
                       ├─ boolean   : three-bvh-csg Evaluator (ADDITION / SUBTRACTION / INTERSECTION)
                       └─ shell     : SUBTRACTION(source, inset)
cache : Map<hash(sous-arbre + transforms + params), Brush>
```

- Le hash d'un nœud dépend uniquement de son sous-arbre : modifier une pièce ne recalcule que
  la branche concernée (les nœuds frères restent en cache).
- Pendant un drag `TransformControls`, on affiche les opérandes en aperçu wireframe et on ne
  relance le CSG qu'au relâchement (debounce) → 60 fps garantis.
- Si l'évaluation devient lourde (> ~30 ms), elle pourra être déplacée dans un Web Worker sans
  changer l'API : l'entrée est du JSON, la sortie des `Float32Array` transférables.

### 3.4 Catalogue = même format

Les générateurs procéduraux du catalogue (`features/catalog/models`) produisent eux aussi un
`SceneDocument`. Conséquences : un seul `SceneNodeRenderer`, une seule fonction de bounding box,
un seul chemin d'export GLB/USDZ, et **« Personnaliser ce meuble dans le Studio »** devient
gratuit (on ouvre une copie du document).

---

## 4. Undo / Redo

### 4.1 Choix : patches immer + transactions

```
UI (Inspecteur, gizmo, outil) ──► command(doc, args)   // fonction pure du core
                                     │ produceWithPatches
                                     ▼
                       { nextDoc, patches, inversePatches }
                                     │
                    history.push({ label, patches, inversePatches })
                                     │
         undo() = applyPatches(doc, inversePatches) ; redo() = applyPatches(doc, patches)
```

- Chaque commande métier (`core/commands`) est une **fonction pure** `(draft, args) => void`
  exécutée via `produceWithPatches`. Pas de classes « Command » à maintenir avec un `undo()`
  écrit à la main → impossible d'avoir un undo désynchronisé.
- **Transactions** : un glisser de gizmo génère des dizaines de mises à jour ; on ouvre une
  transaction au `mouseDown`, on fusionne les patches, on la ferme au `mouseUp` → **une seule**
  entrée « Déplacer Plateau » dans l'historique. Même chose pour les sliders.
- Mémoire : on stocke des patches (quelques octets) et non des copies du document ; limite à
  200 entrées. La géométrie CSG n'est jamais dans l'historique (elle est dérivée et cachée).
- Ce qui n'est **pas** historisé : sélection, caméra, vue active, outil courant.
- Raccourcis : `Ctrl/Cmd+Z`, `Ctrl/Cmd+Shift+Z`, `Ctrl+Y` ; boutons dans la barre d'outils mobile.
- L'historique est en mémoire (session) ; le document est sauvegardé en IndexedDB avec
  autosave debouncé.

### 4.2 Store Zustand du Studio (forme)

```ts
interface StudioState {
  doc: SceneDocument;
  selection: NodeId[];
  history: { past: HistoryEntry[]; future: HistoryEntry[]; pending: Transaction | null };
  dispatch<A>(command: Command<A>, args: A, label: string): void;
  beginTransaction(label: string): void;
  commitTransaction(): void;
  undo(): void; redo(): void;
}
```

---

## 5. WebAR : détection et stratégies

### 5.1 Arbre de décision

```
Bouton « Tester dans ma pièce »
        │
        ▼
navigator.xr?.isSessionSupported('immersive-ar') ── oui ──► MODE A : WebXR natif (Android Chrome)
        │ non
        ▼
iOS / iPadOS Safari ? ── oui ──► MODE B : Caméra Live + bouton « Voir en AR (Quick Look) » (.usdz)
        │ non
        ▼
getUserMedia disponible ? ── oui ──► MODE B : Caméra Live (desktop, Android sans ARCore)
        │ non / permission refusée
        ▼
MODE C : Studio 3D « pièce virtuelle » + message d'aide (HTTPS, permissions)
```

### 5.2 Mode A — WebXR natif (`@react-three/xr`)
- Session `immersive-ar` avec features `hit-test`, `anchors` (optionnel), `dom-overlay`
  (HUD React par-dessus la caméra), `light-estimation` (optionnel), `camera-access` (optionnel,
  pour la capture composite — voir §6).
- Réticule de placement suivant le hit-test ; tap = ancrage de l'objet à l'échelle 1:1 (aucune
  mise à l'échelle n'est appliquée : le document est déjà en mètres).
- Ombre de contact : plan `ShadowMaterial` sous l'objet + lumière directionnelle avec shadow map.
- Gestes : 1 doigt = glisser sur le sol (re-hit-test), 2 doigts = rotation autour de Y.

### 5.3 Mode B — Caméra Live universelle
- `<video>` plein écran alimenté par `getUserMedia({ video: { facingMode: 'environment' } })`,
  canvas WebGL transparent par-dessus (`alpha: true`, `preserveDrawingBuffer: true`).
- **Calibration** : la caméra virtuelle est placée à une hauteur `h` (défaut 1,40 m, réglable
  par slider) et inclinée selon l'orientation du téléphone (`DeviceOrientationEvent`, avec la
  demande de permission explicite exigée par iOS). FOV vertical estimé depuis le ratio vidéo
  (préréglage ~60°) et ajustable.
- Calibration « par référence » optionnelle : l'utilisateur aligne une feuille A4 virtuelle
  (21 × 29,7 cm) sur une vraie feuille posée au sol → on en déduit `h` et le FOV.
- Grille de sol 3D réglable, déplacement par raycast doigt → plan y = 0.
- Limite assumée et affichée : sans SLAM, l'objet « glisse » si l'utilisateur se déplace ;
  c'est un mode d'aperçu, le vrai 1:1 ancré passe par le Mode A ou Quick Look.

### 5.4 Quick Look iOS
- `USDZExporter` de Three.js sur le mesh évalué (matériaux PBR convertis : couleur, rugosité,
  métal ; textures procédurales bakées en PNG via canvas).
- Lien `<a rel="ar" href={blobUrl}><img …/></a>` : Safari ouvre AR Quick Look natif, avec
  ancrage au sol, échelle 1:1 et capture photo native.
- Export `.glb` (GLTFExporter) proposé en parallèle (Scene Viewer Android / partage).

---

## 6. Capture photo & galerie

| Mode | Méthode | Remarque |
|---|---|---|
| Caméra Live (B) | `drawImage(video)` puis `drawImage(glCanvas)` sur un canvas 2D | fiable partout |
| WebXR (A) | `camera-access` → texture caméra composée dans le rendu | si la feature n'est pas accordée : capture du rendu 3D seul + message, l'utilisateur peut faire une capture d'écran système |
| Planche auto | 4 caméras virtuelles (Face, 3/4 G, 3/4 D, Profil) rendues hors écran → grille 2×2 avec cotes incrustées | fond studio ou dernière photo de la pièce |

- **Assistant 4 angles** : on mesure l'azimut caméra → objet (position de l'utilisateur
  autour de l'ancre) et on valide chaque angle cible à ±20° ; anneau de progression 0/4 → 4/4.
- **Filigrane** : nom du produit, L × P × H en cm, date, logo SpaceFit — dessiné au moment de
  l'export (la photo brute reste intacte en base).
- Stockage : `Blob` JPEG en IndexedDB + vignette ; export individuel ou pack `.zip`
  (petite lib `fflate`, ~8 ko, à valider).

---

## 7. Unités & conventions géométriques

- Core et scène : **mètres**. Repère Three.js : **Y vers le haut**, sol à `y = 0`, objet posé
  sur le sol (bounding box min.y = 0), face avant vers `+Z`.
- Dimensions produit : **L = axe X (largeur), P = axe Z (profondeur), H = axe Y (hauteur)**.
- UI : saisie et affichage en cm (1 décimale), mm en option ; conversions uniquement via
  `core/units` (`cm(80)` → `0.8`, `formatCm(0.8)` → `"80 cm"`). Aucun `* 100` épars.
- Rotations stockées en radians, affichées en degrés, snap 15° par défaut.
- Snap grille : 1 cm (fin) / 5 cm / 10 cm ; snap faces : alignement bord-à-bord par AABB.

---

## 8. Risques identifiés

| Risque | Mitigation |
|---|---|
| iOS Safari ne supporte pas WebXR `immersive-ar` | Quick Look USDZ + Caméra Live (prévu dès la conception) |
| Caméra bloquée hors HTTPS sur mobile | `vite --host` + `@vitejs/plugin-basic-ssl` ; doc README |
| CSG lent sur mobile | cache par sous-arbre, recalcul au relâchement, Worker possible |
| Capture composite impossible en WebXR sans `camera-access` | fonction demandée en option ; le déclencheur n'apparaît que si la session l'accorde |
| Occlusion et photo AR non testables sur ordinateur | code isolé (`webxr/depthOccluder`, `webxr/xrPhoto`), erreurs interceptées, occlusion désactivée par défaut |
| Textures procédurales coûteuses | génération unique par matériau, mise en cache, 512 px sur mobile |
| Poids du bundle (three + xr + csg) | lazy-loading par route (`React.lazy`) : AR et Studio chargés à la demande |

## 9. Lots 2 et 3 (décembre 2026)

| Besoin | Où | Principe |
|---|---|---|
| Verdict « Ça rentre » | `core/fit` | Comparaison des hors-tout à l'emplacement ; quart de tour et six façons de présenter le meuble à une porte. |
| Fiche de débit | `core/cutlist` | Parcours du document : primitives → pièces, `shell` sur bloc → panneaux, `boolean` → boîte englobante du résultat évalué. |
| Plan de découpe | `core/cutlist/nesting` | First-fit decreasing height sur plaques 250 × 122 cm, trait de scie 4 mm. |
| Modèles réglables | `features/configurator` | Paramètres → `FurnitureBuilder` → `SceneDocument` ; bornes croisées ; état dans l'adresse. |
| Partage par lien | `core/scene/share` | JSON compact (défauts retirés, identifiants courts) + deflate + base64url ; validation à la lecture. |
| Plusieurs meubles en AR | `features/ar/arStore`, `core/geometry/footprint` | Un meuble manipulé + les autres ; chevauchement par axes séparateurs. |
| Occlusion | `features/ar/webxr/depthOccluder` | Carte de profondeur écrite dans le tampon de profondeur avant la scène (aucune matière modifiée). |
| Photo AR native | `features/ar/webxr/xrPhoto` | Image caméra de la session + rendu des meubles dans le tampon du canvas, puis copie. |
