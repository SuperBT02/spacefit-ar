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

## 10. Cible SaaS

> Section ajoutée le 24/12/2026. Elle décrit la cible, pas l'existant : les sections 1 à 9
> restent la référence du code en place. Rien ici n'est encore implémenté.

### 10.1 Décisions

| Sujet | Décision | Statut |
|---|---|---|
| Premier client visé | Artisans fabricants | Validé |
| AR sur iPhone | Quick Look et saisie manuelle des cotes ; application native plus tard si besoin | Validé |
| Cotes modifiées par IA | Meubles paramétriques seulement ; matières seules sur fichier importé | Validé |
| Région des données | UE, avec `dataRegion` par organisation | Validé |
| Pilote | Tunisie, vrais clients après formalités INPDP | Formalités à confirmer par un juriste |
| Démo portfolio | Conservée sur GitHub Pages, séparée | Proposé |
| Paiement | Paddle | Proposé, éligibilité à confirmer |
| Formats au lancement | GLB, STEP, OBJ, STL, FBX ; DWG exclu, DXF en calque 2D | Proposé |
| Tolérance de conversion | 0,5 mm | Proposé, à mesurer en phase 0 |
| Accès du client final | Code par e-mail, limité au projet | Proposé |

### 10.2 Vue système

```mermaid
flowchart TB
  subgraph Client["Navigateur"]
    WEB["Web app React 19 et R3F<br/>Studio, projets, admin"]
    AR["Session AR<br/>WebXR, Quick Look, caméra"]
  end
  subgraph Edge["Cloudflare"]
    HOST["Front statique et résolution du tenant<br/>par nom de domaine"]
    API["API Hono sur Workers<br/>droits, quotas, URLs signées, jobs"]
    GW["Module passerelle IA<br/>budget, validation de schéma, journal"]
    R2[("R2, juridiction UE<br/>originaux, GLB, USDZ, rendus")]
  end
  subgraph Supa["Supabase, région UE"]
    AUTH["Auth"]
    PG[("Postgres et RLS<br/>données et table jobs")]
    RT["Realtime<br/>statut des jobs"]
  end
  subgraph Work["Workers Modal"]
    CONV["Conversion CAD, CPU<br/>bac à sable sans réseau<br/>OpenCASCADE puis Blender"]
    REND["Rendu, GPU<br/>Blender Cycles"]
  end
  LLM["API LLM<br/>Claude"]
  PAY["Paiement<br/>Paddle ou Stripe"]

  WEB --> HOST
  AR --> HOST
  WEB --> API
  WEB --> AUTH
  WEB <-->|"upload et lecture par URL signée"| R2
  AR -->|"GLB ou USDZ"| R2
  API --> PG
  API --> GW
  GW --> LLM
  API -->|"lance un job"| CONV
  API -->|"lance un job"| REND
  CONV <--> R2
  REND <--> R2
  CONV -->|"rappel signé"| API
  REND -->|"rappel signé"| API
  PG --> RT
  RT --> WEB
  PAY -->|"webhook"| API
```

Isolation en quatre barrières : RLS Postgres, contrôle dans l'API, clés et URL signées R2,
workers sans accès à la base. L'API ne fait aucun calcul 3D lourd.

### 10.3 Stack

L'application actuelle est conservée en entier. Chaque ajout n’entre dans le dépôt qu’à la phase indiquée. Versions relevées sur npm et PyPI le 24/12/2026, à figer en phase 1.

**Déjà en place, conservé**

| Couche | Outils | Pourquoi les garder |
| --- | --- | --- |
| Interface | React 19, TypeScript strict, Vite 8, Tailwind CSS 4, lucide-react | Rapide, typé, thème par variables CSS prêt pour le white-label |
| 3D | three 0.187, React Three Fiber 9, drei 10 | Tout le rendu existant en dépend |
| Géométrie | three-bvh-csg, three-mesh-bvh | Découpes non destructives, exécutables hors React |
| AR | @react-three/xr 6, Quick Look (USDZ) | Android et iPhone sans application |
| État | zustand, immer | Historique et transactions déjà testés |
| Stockage local | idb-keyval | Démo et brouillons hors connexion |
| Routage | react-router 8 | Passe de `HashRouter` à `BrowserRouter` pour le SaaS |

**Front, à ajouter**

| Besoin | Choix | Pourquoi | Phase |
| --- | --- | --- | --- |
| Données serveur | TanStack Query 5 | Cache, relances et chargement gérés ; zustand garde l’état local | 1 |
| Validation | Zod 4 | Un seul schéma pour l’API, les formulaires et l’IA | 1 |
| Formulaires | React Hook Form 7 | Léger, compatible Zod | 1 |
| Langues | i18next, react-i18next | Français d’abord, autres langues sans réécriture | 1 |
| Session et temps réel | supabase-js 2 | Connexion et suivi des jobs | 1 |
| Envoi de gros fichiers | Uppy avec son module S3 | Envoi en parties et reprise, direct vers R2 | 3 |

**Backend et données**

| Besoin | Choix | Pourquoi | Phase |
| --- | --- | --- | --- |
| API | Hono 5 sur Cloudflare Workers | Léger, TypeScript partagé avec `core` | 1 |
| Base de données | Postgres (Supabase, UE) | Relationnel, isolation RLS | 1 |
| Migrations et types | Supabase CLI, SQL versionné | Politiques RLS relues comme du code ; pas d’ORM qui risquerait de les contourner | 1 |
| Connexion | Supabase Auth, code par e-mail | Fonctionne sur les domaines des artisans | 1 |
| Anti-robots | Cloudflare Turnstile | Protège l’inscription et l’envoi de codes | 1 |
| Fichiers | Cloudflare R2, aws4fetch pour signer les URL | Sortie gratuite, bibliothèque minuscule adaptée aux Workers | 1 |
| File de jobs | Table Postgres, tâche planifiée Workers | Pas de service en plus | 3 |
| E-mails | Resend | API simple, envoi depuis le domaine de l’artisan | 2 |
| Domaines clients | Cloudflare for SaaS | Certificats automatiques | 4 |
| Paiement | Paddle, sous réserve d’éligibilité | Gère la TVA ; Stripe ne liste pas la Tunisie | 4 |

**Pipeline 3D (Python, sur Modal)**

| Besoin | Choix | Pourquoi | Phase |
| --- | --- | --- | --- |
| STEP et IGES | OpenCASCADE via `cadquery-ocp` | Lit les solides exacts et leurs unités | 3 |
| Maillages et nettoyage | Blender 5.2 LTS sans interface | Version à support long, importe FBX, OBJ, STL et GLB | 3 |
| Contrôle des cotes | trimesh | Remesure chaque sortie face à l’original | 3 |
| Optimisation | glTF Transform, meshoptimizer | LOD, compression Meshopt, textures | 3 |
| USDZ | Export USD de Blender, `usd-core` | Fichier Quick Look généré côté serveur | 3 |
| DXF | ezdxf | Lit les plans 2D pour le calque | 5 |
| Rendu | Blender Cycles sur GPU L4 | Photoréaliste, repli possible sur CPU | 5 |
| Schémas Python | Pydantic 2 | Valide `RenderRecipe` et les rapports | 3 |

**IA**

| Besoin | Choix | Pourquoi | Phase |
| --- | --- | --- | --- |
| Plan d’édition et ambiance | Claude Opus 5.6 | Point de départ pour la qualité | 5 |
| Version moins chère | Claude Sonnet 5.6 | Deux fois moins cher, si le jeu de test est réussi | 5 |
| Appels | SDK Anthropic, depuis l’API seulement | Clé jamais exposée | 5 |
| Évaluation | Jeu de prompts versionné, lancé en CI à la demande | Détecte une régression avant la mise en ligne | 5 |

**Qualité, sécurité et exploitation**

| Besoin | Choix | Pourquoi | Phase |
| --- | --- | --- | --- |
| Tests unitaires | Vitest | Déjà en place | 1 |
| Tests de parcours | Playwright | Inscription, partage, approbation | 1 |
| Tests d’isolation | pgTAP sur Supabase local | Prouve qu’un tenant ne lit pas l’autre | 1 |
| CI et déploiement | GitHub Actions, Wrangler | Prolonge l’existant, avec une préproduction | 1 |
| Erreurs | Sentry | Front, API et workers au même endroit | 1 |
| Secrets | Secrets Cloudflare, Modal et GitHub | Aucun secret dans le dépôt | 1 |
| Monorepo | npm workspaces | Déjà fourni par npm, Turborepo seulement si la CI ralentit | 1 |

**Volontairement absents** : Next.js (rien à y gagner pour une application 3D), Kubernetes, Redis et microservices (trop lourds en solo), GraphQL (un seul client à servir), ORM (voir RLS), base vectorielle (aucune recherche sémantique prévue).

### 10.4 Modèle de données

```mermaid
classDiagram
  direction TB
  class Organization {
    +uuid id
    +string name
    +string slug
    +string customDomain
    +Branding branding
  }
  class User {
    +uuid id
    +string email
    +bool isSuperAdmin
  }
  class Membership {
    +uuid orgId
    +uuid userId
    +OrgRole role
  }
  class Subscription {
    +uuid orgId
    +string planId
    +SubStatus status
    +date periodEnd
  }
  class UsageEntry {
    +uuid orgId
    +UsageKind kind
    +decimal quantity
    +UsageState state
  }
  class Project {
    +uuid id
    +uuid orgId
    +string title
    +ProjectStatus status
  }
  class ProjectGuest {
    +uuid projectId
    +uuid userId
    +date expiresAt
  }
  class RoomModel {
    +uuid projectId
    +json walls
    +json obstacles
    +MeasureSource source
    +float uncertaintyM
  }
  class Variant {
    +uuid id
    +uuid projectId
    +string label
  }
  class DocumentVersion {
    +uuid id
    +uuid variantId
    +int number
    +SceneDocument document
    +string sha256
    +Origin origin
  }
  class SceneDocument {
    +int schemaVersion
    +NodeId[] rootIds
    +Record nodes
    +Record materials
  }
  class Asset3D {
    +uuid id
    +uuid orgId
    +SourceFormat format
    +Editability editability
    +string originalKey
    +float sourceToMeters
    +vec3 dimensionsM
    +AssetStatus status
  }
  class AssetDerivative {
    +uuid assetId
    +DerivativeKind kind
    +string key
    +int triangles
    +float maxDeviationM
  }
  class Job {
    +uuid id
    +uuid orgId
    +JobStatus status
    +int attempts
    +string idempotencyKey
    +decimal costUsd
  }
  class ConversionJob {
    +uuid assetId
    +json report
  }
  class RenderJob {
    +uuid versionId
    +RenderRecipe recipe
    +string outputKey
  }
  class AIPromptTask {
    +uuid versionId
    +uuid userId
    +string prompt
    +EditPlan plan
    +TaskStatus status
    +uuid resultVersionId
  }
  class Approval {
    +uuid versionId
    +uuid userId
    +Decision decision
    +string comment
    +date decidedAt
  }

  Organization "1" *-- "1..*" Membership
  User "1" -- "0..*" Membership
  Organization "1" *-- "1" Subscription
  Organization "1" *-- "0..*" UsageEntry
  Organization "1" *-- "0..*" Project
  Organization "1" *-- "0..*" Asset3D
  Project "1" *-- "0..*" ProjectGuest
  User "1" -- "0..*" ProjectGuest
  Project "1" *-- "0..*" RoomModel
  Project "1" *-- "1..*" Variant
  Variant "1" *-- "1..*" DocumentVersion
  DocumentVersion "1" *-- "1" SceneDocument
  SceneDocument "0..*" ..> "0..*" Asset3D : référence
  Asset3D "1" *-- "0..*" AssetDerivative
  DocumentVersion "1" -- "0..*" Approval
  Job <|-- ConversionJob
  Job <|-- RenderJob
  Asset3D "1" -- "0..*" ConversionJob
  DocumentVersion "1" -- "0..*" RenderJob
  DocumentVersion "1" -- "0..*" AIPromptTask
```

`DocumentVersion` est immuable et l'approbation vise une version. `UsageEntry` réserve le quota
au lancement, puis le confirme ou le rend.

Un fichier importé a un niveau d'édition (`Editability`) :

| Niveau | Source | Matière par pièce | Changer une cote | Découpe et fiche de débit |
| --- | --- | --- | --- | --- |
| A, paramétrique | Studio, catalogue, configurateur | Oui | Oui, exact | Oui |
| B, solide | STEP, IGES exporté en solides | Oui | Limité : pièces simples reconnues | Découpe oui, débit après reconnaissance |
| C, maillage | GLB, FBX, OBJ, STL, IGES en surfaces | Oui si les pièces sont séparées | Pas au début ; approché plus tard, par étirement de zone | Seulement si le maillage est fermé |
| D, plan 2D | DXF 2D | Non | Non | Sert de calque pour reconstruire en niveau A |

### 10.5 Flux principaux

**Import CAD vers AR 1:1**

```mermaid
sequenceDiagram
  autonumber
  actor A as Artisan
  participant W as Web app
  participant P as API
  participant D as Postgres
  participant S as R2
  participant C as Worker CAD
  actor K as Client

  A->>W: Dépose table.step
  W->>P: Demande d'upload (nom, taille)
  P->>D: Vérifie droits et réserve le quota
  P-->>W: URL signée d'écriture
  W->>S: Envoi direct en plusieurs parties
  W->>P: Upload terminé
  P->>D: Asset en analyse, job créé
  P->>C: Lance l'analyse (URLs signées)
  C->>S: Lit l'original
  C->>C: Vérifie le type réel, lit unité, axes et pièces
  C-->>P: Dimensions mesurées et niveau de confiance
  P-->>W: Statut via Realtime
  W->>A: Votre table mesure 180 x 90 x 75 cm ?
  alt Unité ou cote fausse
    A->>W: Corrige l'unité ou saisit une cote connue
  else Dimensions justes
    A->>W: Confirme
  end
  W->>P: Échelle validée
  P->>C: Lance la conversion
  alt STEP ou IGES
    C->>C: OpenCASCADE, tessellation à tolérance fixée
  else FBX, OBJ, STL, GLB
    C->>C: Blender, import et nettoyage
  end
  C->>C: Mètres, Y vers le haut, min.y à 0
  C->>C: LOD, textures, compression, USDZ
  C->>C: Remesure chaque sortie face à l'original
  alt Écart supérieur à la tolérance
    C-->>P: Échec avec rapport
    P->>D: Quota rendu
    P-->>W: Explication et solution proposée
  else Conforme
    C->>S: Écrit GLB, USDZ et vignette
    C-->>P: Rapport de fidélité
    P->>D: Asset prêt, version créée
    P-->>W: Aperçu 3D et écart maximal affiché
  end
  A->>W: Partage la version
  K->>W: Ouvre le lien sur son téléphone
  W->>P: Droits du client sur ce projet
  P-->>W: URL signée du GLB ou de l'USDZ
  W->>K: Meuble en AR, échelle 1:1 verrouillée
```

**Prompt vers modification et rendu**

```mermaid
sequenceDiagram
  autonumber
  actor A as Architecte
  participant W as Studio
  participant P as API
  participant G as Passerelle IA
  participant L as LLM
  participant K as core côté serveur
  participant B as Worker Blender
  participant S as R2

  A->>W: Écrit sa demande
  W->>P: Prompt et identifiant de version
  P->>P: Vérifie droits et réserve le quota IA
  P->>G: Contexte réduit (pièces, cotes, matières, niveau d'édition)
  G->>L: Demande un EditPlan au format imposé
  L-->>G: Plan JSON avec unités explicites
  G->>G: Valide schéma, identifiants et bornes
  alt Demande ambiguë
    G-->>W: Question, plateau seul ou table entière ?
    A->>W: Précise
  end
  G->>K: Exécute le plan sur une copie
  K->>K: Commandes pures, puis mesure avant et après
  alt Résultat incohérent
    K-->>G: Erreur précise
    G->>L: Une seule nouvelle tentative
  end
  K-->>W: Aperçu et différences
  W->>A: Profondeur 90 vers 80 cm, plateau verre vers chêne
  alt Refuse
    A->>W: Annule, le document reste intact
  else Accepte
    A->>W: Applique
    W->>P: Nouvelle version, une seule entrée d'historique
    opt Rendu demandé
      P->>B: RenderRecipe validée et GLB
      B->>B: Nos scripts bpy, rendu Cycles
      B->>S: Image
      B-->>P: Terminé et coût réel
      P-->>W: Rendu prêt via Realtime
    end
  end
```

**Cycle de vie d'une version**

```mermaid
stateDiagram-v2
  [*] --> Brouillon
  Brouillon --> Partagee : l'artisan partage
  Partagee --> Modification : le client demande un changement
  Modification --> Brouillon : nouvelle version
  Partagee --> Approuvee : le client approuve
  Approuvee --> ReleveConfirme : l'artisan mesure sur place
  ReleveConfirme --> EnFabrication : version verrouillée
  ReleveConfirme --> Modification : la cote réelle diffère
  EnFabrication --> [*]
```

### 10.6 Phases SaaS

| Phase | Contenu | Terminé quand | Taille |
| --- | --- | --- | --- |
| 0. Preuves | Essais ci-dessous, puis mise à jour de `ARCHITECTURE.md` et `CLAUDE.md` | Les critères sont chiffrés et tranchés | S |
| 1. Fondations | Déplacement en monorepo, API, Auth, organisations, RLS, synchronisation des créations | Deux tenants de test totalement étanches ; la démo GitHub Pages fonctionne à l’identique | L |
| 2. Métier | Projets, variantes, versions immuables, lien client, commentaires, approbation | Un vrai client approuve un meuble depuis son téléphone | M |
| 3. Import CAD | GLB, STEP, OBJ, STL, FBX ; confirmation d’échelle ; LOD ; USDZ ; nœud `asset` (document v2) | Le jeu de fichiers réels passe sous la tolérance fixée | L |
| 4. Commercialisation | Marque, sous-domaine, domaine client, paiement, quotas, console admin | Un premier abonnement payé sans intervention manuelle | M |
| 5. Rendu et IA | Rendu Cycles, `RenderRecipe`, `EditPlan`, IGES et DXF en calque | Le jeu de prompts atteint le taux fixé ; coût par tâche connu | L |
| 6. AR avancée | Mesure en direct, murs, distances et collisions sur Android ; application iOS si les pilotes la demandent | Erreur mesurée et affichée sur les appareils cibles | L |

Essais de la phase 0, à réussir avant tout code produit :

| Essai de phase 0 | Question tranchée | Critère proposé |
| --- | --- | --- |
| 10 fichiers CAD réels d’artisans | La fidélité tient-elle ? | 8 sur 10 convertis, écart sous 0,5 mm |
| 3 téléphones réels, dont un iPhone et un Android moyen | Murs et mesures sont-ils exploitables ? | Erreur sous la marge affichée dans 9 mesures sur 10 |
| 20 demandes d’architecte en français | L’`EditPlan` est-il fiable ? | 17 sur 20 correctes, aucune cote fausse acceptée |
| Domaine client et connexion de bout en bout | Le white-label fonctionne-t-il sur mobile ? | Connexion et caméra opérationnelles sur Safari et Chrome |
| 5 entretiens d’artisans | Paieraient-ils, et pour quoi ? | Au moins 2 pilotes engagés |

État au 2026-12-24 : l'essai CAD est passé sur des fichiers publics (13 STEP sur 13, écart de cotes 0,13 mm et
écart de surface 0,20 mm au pire). Il reste à refaire sur des fichiers réels d'artisans. Les règles qui en
sortent sont en 10.8.

### 10.7 Limites assumées

- iPhone : ni mesure en direct ni murs détectés dans Safari. Verdict par cotes saisies.
- Android : détection de murs à vérifier sur appareils réels ; toujours une saisie manuelle en repli.
- Une mesure AR sert à décider. La fabrication exige un relevé confirmé par l'artisan.
- Un maillage n'a pas de paramètres : pas de cote exacte modifiable sans reconstruction.
- Blender est sous GPL : les scripts `bpy` restent dans un worker séparé, non distribués.

### 10.8 Règles d'import issues de la phase 0

Ces règles viennent de l'essai 1 de la phase 0, mené sur 67 fichiers publics (STEP, STL, IGES, FBX, OBJ, GLB)
et 34 USDZ générés. Elles s'appliquent au worker `workers/cad` et au parcours d'import de 10.5.
Compte rendu et mesures : https://claude.ai/artifact/FaiXtMHdSjnrZtxeEHPDhm

| # | Règle | Constat qui la motive |
| --- | --- | --- |
| 1 | Les cotes affichées viennent de la géométrie exacte quand elle existe (STEP, IGES), jamais du maillage ni du nom du fichier. | Deux noms de fichier sur 13 contredisent la géométrie. |
| 2 | L'échelle se décide dans cet ordre : unité déclarée dans le fichier, alerte de vraisemblance (plus grande cote entre 0,25 m et 3,5 m), cote connue saisie par l'artisan. L'artisan confirme toujours. | STL sans unité ; FBX qui déclare le mètre pour une chaise de 4,70 m ; chaise OBJ de 47 cm, plausible mais fausse. |
| 3 | L'artisan choisit la face avant à l'import. Le pipeline l'aligne sur `+Z`. | Le haut est fiable, la façade non, même entre deux formats du même meuble. |
| 4 | Tout fichier importé est recentré en X et Z et posé à `min.y = 0`. | Jusqu'à 11,6 cm de décalage sur des GLB publics, origine dans un coin sur des FBX. |
| 5 | Les échelles et rotations propres à chaque pièce sont appliquées avant toute mesure. | Pièces étirées à 0,5 et 0,85 dans un FBX. |
| 6 | Pas d'allègement de maillage sous 150 000 triangles. Au-delà, allègement borné par l'erreur, bords verrouillés, puis remesure et rejet hors tolérance. | Allègement naïf à 50 % : jusqu'à 900 mm d'écart. Allègement borné à 0,5 mm : jusqu'à 1,38 mm mesuré. |
| 7 | Compression Meshopt avec positions sur 16 bits. | 0,18 mm d'écart de cotes en 14 bits, 0,03 mm en 16 bits, pour le même poids. |
| 8 | Révisée plus bas : un IGES en surfaces passe par un regroupement des faces. Sans lui, il serait de niveau C. | Après couture des surfaces, 5 assemblages sur 13 perdent des pièces et du volume. |
| 9 | Avant l'export USDZ, les textures sont converties en JPEG ou PNG. Chaque USDZ passe la validation OpenUSD avant d'être servi. | Blender recopie les textures WebP dans l'USDZ ; la validation le détecte. |
| 10 | Un fichier vide ou sans géométrie est refusé avant tout calcul, avec un message clair. | IGES public de 648 octets sans aucune face. |

Non couvert par cet essai : fichiers de production d'artisans, DXF et DWG, affichage des USDZ dans Quick Look
sur un iPhone réel, compression des textures, rendu Blender.

**Solutions testées** (même essai, mesures dans le compte rendu). Elles précisent les règles ci-dessus et
remplacent la règle 8.

| Limite | Solution retenue pour `workers/cad` | Résultat mesuré | Ce qui reste à l'artisan |
| --- | --- | --- | --- |
| Échelle absente ou fausse | Unité déclarée, puis taille plausible, puis gabarit du type de meuble, puis cote connue « accrochée » à l'unité standard si elle colle à 2 % près | 62 verdicts justes sur 64 ; unité exacte retrouvée 33 fois sur 33 depuis une cote arrondie au centimètre | Choisir le type de meuble, saisir une cote si une alerte s'affiche |
| Façade mal orientée | Plan de symétrie gauche-droite pour la largeur, puis côté du dossier pour l'avant | 20 meubles sur 27 orientés sans question ; 7 demandent un choix | Valider la vue de face proposée, toujours montrée |
| Allègement, source CAO | Remailler la géométrie exacte à chaque niveau de détail, jamais alléger un maillage | Écart toujours sous la flèche demandée (13 meubles, 4 niveaux) | Rien |
| Allègement, maillage | Essais à erreur décroissante (0,5, 0,25, 0,1, 0,05 mm), remesure, première version sous 0,5 mm, sinon l'original | 10 modèles sur 11 allégés de 5 à 95 %, 0,48 mm au pire | Rien |
| IGES en surfaces | Regrouper les faces par leurs bords communs sans se fier au fichier, coudre chaque groupe, refermer par leurs contacts les pièces qui se touchent | 260 pièces sur 260 dans 35 fichiers, aucune pièce fausse | Fournir un STEP pour les faces restées à part |
| Textures en USDZ | Conversion en JPEG ou PNG avant l'export | 4 fichiers sur 4 valides, 1,7 à 7 fois plus légers | Rien |

Règle 8 révisée : tout IGES en surfaces passe par ce regroupement. Si toutes ses faces finissent dans des
solides valides, il est de niveau B et le nombre de pièces trouvées est affiché. Sinon les pièces refermées
sont gardées, le reste est montré comme surface (niveau C) et un STEP est demandé. Ce qui n'est pas refermé
est signalé, jamais inventé.

Deux contraintes pour le pipeline : les cotes affichées restent celles de la géométrie exacte (un bord courbe
maillé grossièrement rentre de 2,7 mm), et **chaque fichier est converti dans son propre processus** (les
lecteurs d'OpenCASCADE gardent leurs réglages d'un fichier au suivant).

Réserve : ces réglages ont été ajustés sur les fichiers de l'essai. Les taux sont optimistes et sont à
revérifier sur des fichiers d'artisans jamais vus, en particulier des IGES écrits par SolidWorks, CATIA ou TopSolid.

À porter en phase 5 : l'exécuteur d'`EditPlan` ne peut pas arrêter une cote possible mais fausse. Chaque
cote modifiée par l'IA passe donc par un écran de confirmation avant/après, cote par cote.

### 10.9 Phase 1 : ce qui est en place

État au 2026-12-24, sur la branche `claude/project-thread-l0rubc`. Tout tourne en local ; aucun compte
ni service n'a été créé.

**Dépôt.** Monorepo npm workspaces : `apps/web`, `apps/api`, `packages/core`, `packages/contracts`,
`infra/db`. La section 2 décrit l'ancienne arborescence `src/` : son contenu est inchangé, déplacé sous
`apps/web/src` et `packages/core/src`.

**Cible de build.** `VITE_TARGET=saas` (mode Vite `saas`) ajoute les routes de compte. La condition porte
sur la variable de build dans `App.tsx` : la démo n'embarque ni ces écrans ni supabase-js, ce que la CI vérifie.

**Base** (`infra/db/supabase`). Tables `organizations`, `memberships`, `platform_admins`, `creations`.
RLS partout, refus par défaut, aucun droit pour `anon`, aucune suppression directe. Une organisation ne naît
que par `create_organization`, avec son propriétaire, dans la même transaction. `creations` a pour clé
`(org_id, id)` : le même identifiant de document peut exister dans deux organisations sans qu'elles se voient.

**API** (`apps/api`, Hono). L'API n'a aucun droit propre : chaque requête part vers Postgres avec le jeton
de l'utilisateur, donc sous RLS. L'organisation active est choisie parmi les adhésions lues en base ;
l'en-tête `x-spacefit-org` ne fait que désigner l'une d'elles. Les routes ne connaissent que des ports
(`ports.ts`) : Supabase en production, une base en mémoire dans les tests.

| Route | Rôle |
| --- | --- |
| `GET /v1/me` | Utilisateur et ses organisations |
| `POST /v1/organizations` | Crée une organisation, l'appelant en devient propriétaire |
| `GET /v1/creations` | Index des créations de l'organisation (sans les documents) |
| `GET /v1/creations/:id` | Une création et son document |
| `PUT /v1/creations/:id` | Écrit depuis `baseRevision` ; 409 avec l'état du serveur si elle est dépassée |

**Synchronisation des créations.** L'appareil reste la copie de travail (hors connexion d'abord).

- Le serveur compte les révisions ; une écriture n'est acceptée que depuis la révision courante (contrôle
  fait dans la base par la clause `where revision = …` et un déclencheur).
- `lib/sync/plan.ts` décide (pur), `lib/sync/run.ts` exécute à travers des ports, `lib/sync/syncStorage.ts`
  garde la mémoire de synchronisation **par organisation** (IndexedDB, base séparée).
- Double modification : la version locale devient une création « (copie en conflit) », celle du serveur est
  reprise. Rien n'est perdu.
- Une modification l'emporte sur une suppression. La suppression est douce (`deleted_at`).
- Une création déjà rattachée à une organisation n'est jamais envoyée à une autre depuis le même appareil.
- Les vignettes ne sont pas synchronisées : elles sont recalculées à la réception.

**Écrans de compte** (`features/account`, style propre : fond flou animé, verre, Host Grotesk) : connexion
par code e-mail, création de l'atelier, reprise des créations de l'appareil, créations avec leur état.
Textes regroupés dans `messages.ts`.

**Preuves d'étanchéité (EF-40).**

| Niveau | Outil | Commande |
| --- | --- | --- |
| Base seule | pgTAP, 34 assertions | `npm run db:test` |
| API avec base simulée | Vitest, 21 tests | `npm run test` |
| API sur Supabase local, y compris en contournant l'API | Vitest, 7 tests | `npm run test:integration` |
| Navigateur, deux comptes | Playwright, 3 parcours | `npm run test:e2e` |

**Écarts avec le tableau 10.3**, assumés pour l'instant : TanStack Query, React Hook Form, i18next,
Turnstile, R2 et Sentry ne sont pas installés. Les écrans actuels n'en ont pas besoin ; chacun entrera avec
la première fonction qui le demande (Turnstile et Sentry avant toute mise en ligne).

**Reste avant un environnement de test en ligne** : synchronisation déclenchée depuis le Studio, envoi après
coup d'une création gardée sur l'appareil, essai sur téléphones réels (fluidité du flou), invitations
d'équipe, création des comptes Supabase et Cloudflare par Rayen.

### 10.10 Phase 2 : ce qui est en place

État au 2026-12-28, sur la branche `claude/project-thread-nur6cd`. Tout tourne en local, avec des ateliers
et des clients fictifs ; aucun compte ni service n'a été créé.

**Décisions de produit** (validées par Rayen le 28/12/2026) : le client final entre par un lien et un code
reçu par e-mail, sans compte ni mot de passe, pour un seul projet et pendant 30 jours ; son approbation est
une preuve horodatée, pas une signature électronique. Aucun prix n'est montré au client : les devis ne sont
pas spécifiés.

**Base** (`infra/db/supabase/migrations/20261228120000_projects.sql`). Tables `projects`, `variants`,
`document_versions`, `project_guests`, `comments`, `approvals`, `site_surveys`, toutes avec `org_id` et la
RLS en refus par défaut.

- Un membre lit les tables de son organisation et n'écrit directement que le projet et ses variantes.
  Version, invitation, commentaire, relevé et fabrication passent par une fonction qui vérifie l'enchaînement.
- **Le client final n'a aucune politique sur les tables.** Il ne lit et n'écrit que par `guest_project`,
  `guest_add_comment` et `guest_decide`, qui vérifient son invitation : adresse confirmée lue dans
  `auth.users`, non expirée, non retirée, pour ce projet. Sans invitation valide, la réponse est vide.
- Une variante désigne une création de l'atelier. `share_version` en copie le document dans une version
  numérotée, avec son empreinte SHA-256 et ses cotes ; la version ne change plus (déclencheur), et une
  retouche de la création n'y touche pas. Partager une nouvelle version remet le projet en attente du client.
- `start_production` exige une version approuvée et un relevé de cette même version. Le statut du projet
  ne s'écrit pas directement, et un projet en fabrication est verrouillé.

**API** (`apps/api/src/projectRoutes.ts`).

| Route | Rôle |
| --- | --- |
| `GET`, `POST /v1/projects` ; `GET`, `PATCH /v1/projects/:id` | Projets de l'atelier, emplacement et porte (EF-01) |
| `POST /v1/projects/:id/variants` | Variante sur une création de l'atelier (EF-02) |
| `POST /v1/projects/:id/variants/:variantId/versions` | Fige et partage une version (EF-03) |
| `GET /v1/projects/:id/versions/:versionId` | Une version avec son document (fiche de débit, EF-07) |
| `POST`, `DELETE /v1/projects/:id/guests…` | Invite un client, retire son accès (EF-04) |
| `POST /v1/projects/:id/comments` | Message de l'atelier (EF-05) |
| `POST /v1/projects/:id/survey` | Relevé sur place (EF-06) |
| `POST /v1/projects/:id/production` | Passage en fabrication (EF-06) |
| `GET /v1/guest/projects/:id`, `POST …/comments`, `POST …/decision` | Ce que voit et décide le client (EF-04, EF-05) |

- Les cotes d'une version sont **mesurées par l'API** sur le document lu en base (`computeExactBounds`),
  jamais reprises de la requête. La base refuse le gel si la création a changé depuis la mesure.
- Le relevé est refusé si le meuble approuvé ne tient plus dans les cotes réelles (`core/fit`) : il faut une
  nouvelle version, que le client valide à son tour.
- Projet inconnu, lien expiré, accès retiré, autre adresse : même réponse 404, sans donnée.

**Écrans** (cible saas seulement). `features/projects` pour l'atelier : `/projets`, `/projets/nouveau`,
`/projets/:id`, `/projets/:id/releve`. `features/client` pour le client : `/client/:id`. Le verdict à trois
états (EF-11) est calculé par `features/projects/verdict.ts` sur les cotes de la version et l'emplacement du
projet. « Voir chez moi » et la fiche de débit réutilisent `/ar?doc=` et `/debit?doc=`.

**Preuves.**

| Niveau | Outil | Commande |
| --- | --- | --- |
| Base seule | pgTAP, 43 assertions de plus | `npm run db:test` |
| API avec base simulée | Vitest, même parcours que ci-dessous | `npm run test` |
| API sur Supabase local, y compris en contournant l'API | Vitest | `npm run test:integration` |
| Navigateur, artisan, client et inconnu | Playwright | `npm run test:e2e` |

**Invitation par e-mail.** `apps/api/src/mailer.ts` : un port `Mailer`, sans dépendance ajoutée. Avec
`RESEND_API_KEY`, `MAIL_FROM` et `WEB_APP_URL`, l'API envoie l'invitation par Resend ; sans eux, rien ne part
et l'artisan copie le lien ou ouvre son propre courrier. Le lien est construit par l'API, jamais reçu du
navigateur. La réponse dit ce qu'il est advenu de l'e-mail (`sent`, `skipped`, `failed`) ; un refus du service
n'annule pas l'invitation. Dix invités au plus par projet. Le code de connexion, lui, part par Supabase Auth.

Deux limites de Resend, relevées dans sa documentation le 28/12/2026 :

- sans domaine vérifié, seul l'expéditeur `onboarding@resend.dev` est accepté, et seulement vers l'adresse
  du compte Resend. Écrire à un client exige un domaine dont on gère les DNS ;
- la région d'envoi peut être l'Irlande (`eu-west-1`), mais les données du compte (adresses, journaux)
  restent aux États-Unis. C'est un écart avec « données en UE » : à trancher avant tout vrai client.

**Ce qui reste hors de cette phase.** La page d'accès ne montre ni le nom de l'atelier ni le meuble avant le
code, puisque rien n'est lisible sans session. Non vérifié : un envoi réel par Resend (aucun compte créé), et
l'essai en AR depuis la page du client sur un vrai téléphone.

### 10.11 Phase 3 : ce qui est en place

État au 2026-12-28, sur la branche `claude/project-thread-vbcalj`. Tout tourne en local, avec des
fichiers fictifs ou publics ; aucun compte ni service n'a été créé pour cette phase.

**Décisions de produit** (validées par Rayen le 28/12/2026) : formats STEP, GLB, OBJ et STL ; FBX
refusé pour l'instant, DWG refusé, DXF reporté en phase 5 ; tolérance de 0,5 mm avec refus au-delà ; 200 Mo par fichier ;
compte Modal utilisé seulement quand l'API sera en ligne.

**Parcours** (EF-20 à EF-24).

```
dépôt ─► envoi par lien signé ─► analyse ─► l'artisan confirme cotes et face avant ─► conversion ─► rapport
                                  (aucune conversion avant la confirmation)            └► refus expliqué, quota rendu
```

**Base** (`infra/db/supabase/migrations/20261228180000_assets.sql`). Tables `assets`,
`asset_derivatives`, `jobs`, `usage_entries`, toutes avec `org_id` et la RLS en refus par défaut.

- Un membre lit ces tables et n'y écrit **jamais** directement : `create_asset`, `asset_uploaded`,
  `confirm_asset` tiennent l'enchaînement. Les clés de stockage sont calculées par la base, sous
  `org/{org_id}/assets/{asset_id}/` ; celle de l'original est fixée à la création (EF-24).
- **Résultat d'un job** : `job_report` est la seule écriture faite sans session. Le droit vient du
  secret à usage unique du job, tiré par la base ; elle n'en garde que l'empreinte, illisible même
  pour un membre. Un secret faux, celui d'un autre job ou un second envoi n'écrivent rien.
- Un job a une clé d'idempotence, une échéance (10 min pour l'analyse, 20 min pour la conversion)
  et, pour une conversion, un quota réservé puis confirmé ou rendu. Refus, panne et échéance
  dépassée rendent le quota (EF-34). Limite provisoire : 50 conversions par atelier et par mois.
- Un fichier prêt ne se reconvertit pas : des versions partagées en dépendent.
- `guest_asset` : le client final lit un fichier seulement s'il est invité au projet **et** si une
  version partagée de ce projet le contient.

**API** (`apps/api/src/assetRoutes.ts`).

| Route | Rôle |
| --- | --- |
| `POST /v1/assets` | Déclare un fichier, rend le lien signé d'envoi. DWG refusé avec son conseil (EF-20) |
| `POST /v1/assets/:id/uploaded` | Vérifie que l'original est arrivé en entier, lance l'analyse |
| `POST /v1/assets/:id/confirm` | Échelle et face avant confirmées (EF-21), lance la conversion |
| `GET /v1/assets`, `GET /v1/assets/:id` | Fichiers de l'atelier, quota du mois |
| `GET /v1/assets/:id/files/:kind` | Lien signé de 10 min vers l'original ou un modèle |
| `GET /v1/guest/projects/:id/assets/:assetId/files/:kind` | Modèles convertis, pour le client invité. Jamais l'original |
| `PUT`, `GET /files/:token` | Sert un fichier sur présentation d'un lien signé, sans session |
| `POST /jobs/:token/report` | Résultat d'un job : lien signé du job et secret du job |

- **Stockage** (`files.ts`) : bucket privé derrière l'interface `FileStore`. Les liens sont signés
  par l'API (HMAC-SHA-256), valables pour une clé, une opération et une durée courte. En local, le
  bucket est le R2 simulé de `wrangler dev`, sans compte.
- **La tolérance est appliquée par l'API**, quoi qu'annonce le convertisseur ; la taille d'une
  sortie est celle du stockage ; l'échelle et les cotes confirmées sont calculées par l'API sur
  les cotes analysées (`core/import`), jamais reprises de la requête.
- À la mise en partage d'une version, chaque fichier importé du document est confronté à la base
  (prêt, mêmes cotes, même empreinte) : les cotes d'un nœud `asset` ne se reprennent pas de l'appareil.
- **Lanceur de job** (`jobs.ts`) : même interface pour le convertisseur local, Modal, et le mode
  simulé (`JOBS_MODE=mock`, `mockConverter.ts`), qui rend un bloc aux cotes annoncées et sait jouer
  les refus par le nom du fichier (`vide`, `illisible`, `hors-tolerance`).

**Convertisseur** (`workers/cad`, Python ; détail dans son `README.md`). OpenCASCADE lit les STEP
(solides exacts, noms des pièces, unité), trimesh les GLB, OBJ et STL. Un fichier = un processus.
Le convertisseur n'a ni base ni clé de stockage : seulement les liens signés de son job.
Chaque sortie est **relue et remesurée** ; au-delà de la tolérance, rien n'est envoyé au stockage.

| Règle de 10.8 | État |
| --- | --- |
| 1, 2, 4, 5 : cotes exactes, échelle confirmée, recentrage, transformations appliquées | Fait |
| 3 : face avant proposée par symétrie, toujours montrée | Fait |
| 6 : allègement gardé par remesure ; source exacte remaillée | Fait |
| 7 : compression Meshopt en 16 bits | **Pas fait** : les GLB ne sont pas compressés |
| 8 : IGES en surfaces | Phase 5 |
| 9 : USDZ validé par OpenUSD | Fait, sans texture (matières neutres) |
| 10 : fichier vide refusé avant tout calcul | Fait |

**Document v2** (`packages/core/src/scene`). Nouveau nœud `asset` : référence du fichier,
empreinte SHA-256 du modèle web et cotes mesurées, jamais le contenu. Il compte pour sa boîte
englobante, ne s'étire pas, ne se coupe pas, ne s'évide pas. `setAssetPartMaterial` choisit une
matière par pièce ; une pièce sans choix est en gris neutre (EF-23). `migrateDocument` passe un
document v1 en v2 sans le modifier ; la v1 reste lisible. Un document qui contient un fichier
importé ne voyage pas dans un lien public (`UnshareableDocumentError`).

**Affichage** (`apps/web/src/three/assets`). Cache borné des modèles (160 Mo, 12 modèles), clé =
empreinte du modèle web. Les octets reçus sont vérifiés contre l'empreinte avant lecture ; un
modèle évincé est libéré strictement. `buildSceneObject` rend les pièces à l'échelle 1:1, et la
boîte englobante tant que le modèle n'est pas là (ou dans la démo, qui n'a pas de source).

**Écrans** (cible saas, `features/assets`) : `/import` et `/import/:assetId`. Un fichier prêt
devient une création de l'atelier, utilisable comme variante d'un projet et en réalité augmentée.

**Preuves.**

| Niveau | Outil | Commande |
| --- | --- | --- |
| Base seule | pgTAP, 43 assertions de plus | `npm run db:test` |
| API avec base simulée | Vitest, 21 tests | `npm run test` |
| API sur Supabase local, y compris en contournant l'API | Vitest, 2 parcours | `npm run test:integration` |
| Cœur : échelle, document v2, migration | Vitest, 23 tests | `npm run test` |
| Affichage : empreinte, échelle 1:1, libération | Vitest, 8 tests | `npm run test` |
| Convertisseur, sur fichiers fabriqués | pytest, 18 tests | `npm run worker:cad:test` |
| Navigateur, convertisseur simulé | Playwright, 2 parcours | `npm run test:e2e` |

**Essai sur fichiers publics** (28/12/2026, convertisseur réel, un processus par fichier) :
13 STEP de FreeCAD-library (CC-BY 3.0) et 3 GLB de Khronos glTF-Sample-Assets. 16 convertis sur 16,
écart maximal 0,24 mm (tiroirs, modèle téléphone), 1 à 36 pièces, moins de 3 s par fichier. Deux
d'entre eux ont aussi fait le parcours complet API, stockage, convertisseur, base. Ces fichiers ne
sont pas dans le dépôt. **Aucun fichier d'artisan n'a encore été essayé** : le critère de fin de
phase de 10.6 (« le jeu de fichiers réels passe sous la tolérance ») reste ouvert.

**Écarts et restes.**

- FBX : **refusé à l'envoi** avec le conseil d'exporter en STEP ou en GLB (décision de Rayen du
  28/12/2026). Sa lecture demande Blender ; il reviendra avec le convertisseur sur Modal.
- Envoi en un seul `PUT` par l'API, pas encore en plusieurs parties directement vers R2 (Uppy) :
  cela viendra avec le compte Cloudflare. Un Worker en ligne limite la taille d'une requête.
- Suivi par relecture toutes les deux secondes, pas encore par Realtime.
- Modal : `workers/cad/modal_app.py` est écrit, jamais déployé. Il faut une API joignable depuis
  Internet pour que le convertisseur lui rende son résultat.
- Les noms de pièces viennent du STEP quand il en porte ; sinon « Pièce 1, 2… ». Le haut est
  supposé : `Z` pour STEP et STL, `Y` pour GLB et OBJ.
- Pas de suppression d'un fichier importé, ni de fiche de débit pour un meuble importé (l'original
  reste la référence de fabrication). Le choix de matière se fait par groupe de pièces de même nom.
- Non vérifié sur un vrai téléphone : l'affichage et l'essai en AR d'un meuble importé.

### 10.12 Phase 4 : ce qui est en place

État au 2026-12-29, sur la branche `claude/project-thread-khoc3v`. Tout tourne en local, avec des
ateliers et des clients fictifs. Rien n'a été déployé sur la version de test en ligne pour cette phase.

**Décisions de produit** (Rayen, 29/12/2026).

- **Phase de test : aucune offre d'abonnement.** Ni formule, ni prix, ni paiement. EF-43 (« un premier
  abonnement payé sans intervention ») est reportée. Vérifié ce jour-là pour plus tard : Stripe n'ouvre
  pas de compte en Tunisie ; Paddle ne liste pas la Tunisie parmi les pays refusés, sans confirmer le
  versement ; Polar la liste parmi ses pays de versement.
- **Les ateliers sont créés et activés par l'administrateur.** L'inscription libre est fermée.
- **Trois niveaux d'accès** dans la cible saas : le visiteur sans compte voit les meubles en 3D, change de
  matière, saisit ses cotes pour le verdict et peut demander un devis ; le client invité a en plus l'essai
  à taille réelle, les photos, les variantes et l'approbation ; l'artisan a les outils de métier. La démo
  du portfolio garde tout.
- **Aucun prix fixe.** Le seul montant que voit un client est celui que l'artisan écrit dans son devis.
- **Accès admin** : code e-mail, puis code d'une application d'authentification (TOTP).

**Base** (`infra/db/supabase/migrations/2026122912…` à `…19…`).

| Migration | Contenu |
| --- | --- |
| `platform` | État d'un atelier (`pending`, `active`, `suspended`), limites par atelier, invitations, crochet d'inscription, fonctions `admin_*`, journal en ajout seul, accès motivé au contenu, compteurs d'activité par jour |
| `showcase` | Meubles publiés (copie figée), demandes de devis, fonctions `public_*` |
| `branding` | Deux couleurs et clé du logo, marque jointe à tout ce que lit un visiteur |
| `domains` | Domaine propre demandé par le propriétaire, mis en service par l'administrateur |

- **Inscription fermée, côté serveur.** `create_organization` n'est plus appelable par un utilisateur. Le
  crochet `hook_before_user_created` de Supabase Auth ne laisse naître un compte que pour une adresse
  connue : propriétaire ou membre invité par l'administrateur, client invité à un projet, ou adresse posée
  à la main dans `private.signup_allowlist`. L'adhésion d'un invité naît à sa première connexion, dans
  `my_organizations`, une fois son adresse confirmée.
- **Un atelier en attente ou suspendu ne donne aucun droit** : `private.is_org_member` l'exclut, donc
  toutes les politiques et toutes les fonctions d'un coup. Le client invité et la vitrine suivent. Rien
  n'est supprimé.
- **Administrateur** : inscrit à la main dans `platform_admins` ; chaque fonction `admin_*` exige aussi une
  session `aal2` dont le code d'application date de moins d'une heure (`private.has_fresh_second_factor`).
  Pour tout autre appelant, la réponse est « introuvable ». L'API n'a toujours aucune clé de service.
- **Journal** (`admin_audit_log`) : ajout seul, déclencheurs contre la modification, la suppression et le
  vidage. Ouvrir le contenu d'un atelier exige un motif, dure 30 minutes, ne rend que des listes (noms,
  états, tailles : ni document ni fichier) et s'inscrit au journal, que le propriétaire lit par
  `content_access_log` (EF-44).
- **Limites** réglées à la main : conversions par mois, stockage, meubles publiés, projets actifs. Une
  limite atteinte bloque l'action (`SF010`, `SF011`) ; une conversion en échec ne compte pas (EF-34).
- **Vitrine** : `anon` n'a toujours aucun droit sur une table. Il appelle `public_showcase`,
  `public_showcase_item`, `public_showcase_asset`, `public_request_quote`, `public_quote`,
  `public_showcase_logo` et `public_showcase_host`, qui ne rendent que ce qu'un atelier actif a publié.
  Un meuble publié est une copie figée du document, avec son empreinte et ses cotes mesurées par l'API.
- **Devis** : la demande enregistre la matière RÉSOLUE par partie, pas un indice ; cinq demandes par
  adresse et par jour, deux cents par atelier. Le demandeur relit sa demande par un jeton dont la base ne
  garde que l'empreinte, renouvelé à chaque réponse.
- **Domaine propre** : il s'ajoute au sous-domaine et ne le remplace jamais. Un propriétaire le demande ;
  seul l'administrateur le met en service. `public_showcase_host` ne répond que pour un domaine en service.

**Mesures.** Conversions, durée de calcul, stockage, projets et invités viennent des tables métier, depuis
le premier jour. Connexions, ouvertures de l'AR, vues de vitrine et demandes de devis sont comptées par
jour dans `activity_daily` : leur historique commence avec cette migration. Les connexions et l'AR sont
déclarées par l'application (`POST /v1/activity`), donc indicatives. Le coût estimé est un calcul de
l'écran admin à partir de ces compteurs et des tarifs du cahier des charges, pas une facture.

**API.**

| Routes | Rôle |
| --- | --- |
| `GET /v1/me` | Ateliers de l'utilisateur avec leur état, et sa situation d'administrateur |
| `/v1/admin/…` | Vue d'ensemble, consommation par jour, semaine ou mois, ateliers, limites, états, invitations, contenu motivé, journal, domaines |
| `/v1/showcase`, `/v1/quotes` | Publication, retrait, demandes reçues, réponse par un devis, invitation |
| `/v1/workshop/…` | Marque, logo, adresse, lecture du DNS, journal des accès au contenu |
| `/public/…` | Vitrine, meuble, modèles d'un fichier importé publié, logo, demande de devis, devis par jeton, atelier d'un nom d'hôte. Sans session |

- La réponse par un devis peut inviter le demandeur : projet à son nom, variante sur la création du meuble,
  première version figée, invitation de 30 jours, par les mêmes fonctions que l'écran des projets.
- Logo : PNG, JPEG ou WebP reconnus à leurs octets, 512 ko au plus, pas de SVG. Sa clé est calculée par la
  base ; il est servi par une redirection vers un lien signé.
- DNS : lu à l'instant par DNS sur HTTPS (`domainRoutes.ts`). La lecture informe, elle ne décide rien.
- E-mails nouveaux, par le port `Mailer` : « Votre atelier est prêt », « Nouvelle demande de devis »,
  « Votre devis ». Aucun montant dans un e-mail.

**Cœur.** `packages/core/src/brand` : contraste WCAG et correction d'une teinte (EF-41). Une teinte trop
peu contrastée est gardée pour les aplats ; une version plus sombre de la même nuance sert au texte.

**Écrans** (cible saas). `features/admin` : `/admin`, `/admin/consommation`, `/admin/comptes`,
`/admin/comptes/:orgId`, `/admin/journal`. `features/showcase` : `/vitrine`, `/demandes`,
`/atelier/marque` pour l'atelier ; `/v/:slug`, `/v/:slug/:itemId`, `/devis/:token` pour tous. `/atelier`
n'offre plus de créer un atelier : il dit ce qui manque. `stores/accessStore` et `app/RequireAccess`
portent la répartition des accès ; ils ne protègent aucune donnée, la base et l'API le font.

**Preuves.**

| Niveau | Outil | Commande |
| --- | --- | --- |
| Base seule | pgTAP, 106 assertions de plus (`platform`, `showcase`) | `npm run db:test` |
| API avec base simulée | Vitest : `admin`, `showcase`, `brand`, `domains` | `npm run test` |
| API sur Supabase local, avec un vrai code TOTP | Vitest | `npm run test:integration` |
| Cœur : contraste | Vitest | `npm run test` |
| Navigateur : comptes sur invitation, projets, import, espace admin, vitrine et devis | Playwright, 11 parcours, en CI | `npm run test:e2e` |

Essayé dans un vrai navigateur sur la pile locale, par un script hors dépôt : l'espace admin, puis le
parcours complet vitrine, demande de devis, réponse avec invitation, lecture du devis, marque et logo.

**Écarts et restes.**

- **Parcours Playwright** (`e2e/`) : 11 parcours, tous verts en CI. `admin.spec.ts` couvre l'inscription
  fermée, l'entrée de l'administrateur avec ses deux preuves (vrai code TOTP), la création d'un atelier et
  sa suspension ; `showcase.spec.ts` la publication, la demande de devis d'un visiteur, la réponse avec
  invitation et l'espace du client aux couleurs de l'atelier. Ils ne tournent pas sur le poste de
  développement tant que Windows y réserve le port 54324 de la boîte d'e-mails locale
  (`E2E_MAILBOX_URL` la déplace pour les deux nouveaux fichiers).
- **Sous-domaines et domaines propres** : la résolution par nom d'hôte, la demande, la lecture du DNS et
  la mise en service sont codées et testées, mais rien n'est servi sous un vrai nom tant que la plateforme
  n'a pas de nom de domaine (`VITE_BASE_DOMAIN`, `BASE_DOMAIN`, `DOMAIN_CNAME_TARGET`) ni Cloudflare for SaaS.
  D'ici là, une vitrine s'ouvre par `/#/v/<identifiant>`.
- **E-mails** : sans domaine vérifié, Resend n'envoie qu'à l'adresse de son compte. Un artisan créé par
  l'administrateur ne reçoit donc ni invitation ni code. L'écran rend le lien à transmettre soi-même.
- **Contrôle anti-robots** (Turnstile) : pas encore branché. La demande de devis a un champ piège et des
  plafonds par jour.
- **Marque** : appliquée à la vitrine, au meuble, au devis et à l'espace du client invité (`guest_project`
  rend l'adresse et la marque de l'atelier, migration `20261230100000_guest_brand`). Pas encore aux e-mails.
- **Matières** : le client choisit parmi les options de l'artisan, prises pour l'instant dans les dix
  matières du moteur. La palette de l'atelier et les nouvelles matières sont un autre travail.
- Vignettes de la vitrine : un meuble fait d'un fichier importé y apparaît par sa boîte ; sa fiche, elle, charge le modèle.
- Version de test en ligne : ni les migrations, ni le crochet d'inscription, ni le TOTP n'y sont posés.

### 10.13 Bibliothèque de matières : ce qui est en place

Ajoutée le 29 décembre 2026, sur la branche de la phase 4.

**Cœur** (`packages/core/src/scene`). `MaterialPresetId` réunit les dix matières d'origine et 55
matières de bibliothèque en six familles (bois, laques et panneaux, pierres, métaux, tissus et cuirs,
verres). `MaterialSpec` gagne un champ optionnel `finish` (bois : brut, huilé, verni satiné, verni
brillant). Le document ne change pas de version : un document sans matière de bibliothèque reste
lisible par une application plus ancienne ; un document qui en contient une y est refusé par
`isSceneDocument`, comme tout document inconnu.

**Rendu** (`apps/web/src/three/materials`).

| Fichier | Rôle |
| --- | --- |
| `proceduralTextures.ts`, première moitié de `createMaterial.ts` | Les dix matières d'origine, inchangées |
| `patternNoise.ts` | Bruits périodiques (valeur, fractal, cellules de Worley) |
| `libraryPatterns.ts` | Un générateur par matière générée : couleur, hauteur, rugosité par texel |
| `libraryTextures.ts` | Cuisson en trois cartes à la taille du profil de qualité, chargement des scans, cache |
| `scans/` | Cinq marbres et un placage, CC0, en 512 et 1024 px (1,9 Mo), avec `LICENCES.md` |

Mesures sur un poste à carte graphique intégrée : cuisson de 0,2 à 0,5 s par matière en 512 px, de
1,2 à 2,5 s en 1024 px, sur le fil principal. Mémoire graphique : environ 4 Mo par matière en 512 px,
16 Mo en 1024 px.

**Exports AR.** `USDZExporter` (three 0.187) écrit la carte de normales et le vernis, pas le velouté
des tissus. `GLTFExporter` écrit tout. L'affichage réel dans Scene Viewer (Android) et Quick Look
(iPhone) n'a pas été vérifié sur appareil.

**Palette et publication.** Migration `20261229210000_materials.sql`, test `materials.test.sql`
(17 assertions entre deux ateliers). Routes `GET` et `PUT /v1/workshop/materials`. Écran
`/atelier/matieres`.

**Ce qui reste.**

- Cuire les textures à la fabrication de l'application (fichiers WebP chargés à la demande : 62 Ko par
  matière en moyenne en 512 px) au lieu de les calculer dans le navigateur, et passer en 1024 px pour la
  seule partie vue en gros plan.
- Vignettes rendues à la place des pastilles de couleur dans les sélecteurs.
- Le nom qu'un atelier donne à une matière ne sort pas encore de son atelier : la vitrine affiche le
  nom de la bibliothèque.
- Olivier veiné (aucune texture libre convenable), marbre vert, cannage, jacquard à motifs.
- Nœuds du bois ; noyer et sapelli encore trop réguliers ; écart entre finitions satinée et brillante
  peu visible sous l'éclairage actuel.
- Parcours Playwright de la palette et du zoom ; essai sur téléphone réel.
- Finition et teinte par option dans l'écran de publication (le contrat les porte déjà).

### 10.14 Guide de première connexion : ce qui est en place

État au 2026-12-29, sur la branche `claude/project-thread-khoc3v`. Maquettes et textes validés par
Rayen le même jour. Cible saas seulement : la démo n'a pas de compte, donc pas de guide.

**Parcours.** À la première connexion d'un artisan, un accueil liste les pages de l'atelier. La page
qu'il choisit s'ouvre et montre ce qu'elle contient, en 2 à 4 étapes courtes, avant qu'il s'en serve.
Chaque autre page fait de même à sa première ouverture, même des jours plus tard. « Ignorer », la croix
et Échap ferment le guide de la page ; « Ne plus afficher le guide » l'arrête partout ; « Revoir le
guide », dans les créations de l'atelier, le relance depuis l'accueil. Le client invité a une seule
carte, à sa première ouverture du projet.

**Base** (`20261229230000_guide.sql`, test `guide.test.sql`, 24 assertions).

- `guide_states (org_id, user_id, seen, stopped)` : l'état suit l'adhésion, donc le compte, sur tous ses
  appareils. Chacun ne lit que sa ligne ; elle ne s'écrit que par `update_guide` (`seen`, `stop`,
  `restart`). `my_guide` la lit. La base tient la forme d'une clé ; la liste des pages est dans les
  contrats (`GUIDE_PAGES`).
- Les adhésions qui existaient à la migration reçoivent un guide arrêté : un compte déjà créé ne le voit pas.
- Client invité : `project_guests.guide_seen_at`, lu et écrit par `guest_guide`, qui vérifie l'invitation
  comme les autres fonctions `guest_*`.

**API.** `GET` et `POST /v1/workshop/guide` ; `GET` et `POST /v1/guest/projects/:id/guide`.

**Écrans** (`apps/web/src/features/guide`).

| Fichier | Rôle |
| --- | --- |
| `content.ts` | Tous les textes, et pour chaque étape l'élément qu'elle montre |
| `pages.ts` | Adresse → guide de la page, et ce qu'il faut montrer (`guideToShow`), fonctions pures |
| `placement.ts` | Place de la carte : en bas sur téléphone, à côté de l'élément sur ordinateur |
| `guideStore.ts` | État lu une fois par session ; l'écran change tout de suite, l'envoi suit |
| `GuideHost.tsx` | Monté une fois au-dessus des routes : accueil ou guide de la page ouverte |
| `GuideGate.tsx` | Essai à la caméra : le guide s'affiche AVANT que la page, donc la caméra, démarre |
| `StepGuide.tsx`, `WelcomeGuide.tsx`, `GuestGuide.tsx` | Les trois boîtes de dialogue |

- Une étape désigne son élément par un sélecteur CSS sur ce que la page expose déjà (rôle, libellé, lien).
  Les pages ne portent aucun marqueur du guide. Si rien ne correspond, l'étape s'affiche sans rien entourer.
- La carte attend que l'élément soit affiché (2,5 s au plus), par `setTimeout` et événements.
- Clavier : le focus entre dans la carte et y reste, les flèches changent d'étape, Échap ignore, le focus
  revient à la page. Animations réduites : pas de défilement doux, entrées neutralisées par la règle globale.
- Dans le doute (API injoignable), le guide ne s'affiche pas.
- `localStorage['spacefit.guide'] = 'off'` coupe le guide sur un appareil. Les parcours Playwright le
  posent (`playwright.config.ts`), sauf celui du guide lui-même.

**Preuves.** pgTAP entre deux ateliers et un client ; tests de l'API en mémoire (`guide.test.ts`) et sur
Supabase local ; tests purs des pages et du placement ; essai dans Chrome, téléphone et ordinateur, avec
un compte fictif local : accueil, choix d'une page, étapes, Échap, flèches, piège à Tab, rechargement,
second appareil, arrêt, reprise, passage avant la caméra.

**Ce qui reste.**

- Le parcours Playwright du guide est écrit mais n'a pas tourné sur ce poste (boîte d'e-mails locale
  indisponible) : la CI le dira.
- La carte du client invité n'a pas été vue à l'écran, seulement testée par l'API et la base.
- Essai sur un vrai téléphone, et avec un lecteur d'écran.
- Les pages « Demandes », « Marque » et les détails d'un projet ou d'un fichier n'ont pas de guide.

### 10.15 Phase 5 : ce qui est en place

État au 2026-12-31, sur la branche `claude/project-thread-hw1usb`, partie de la tête de la phase 4. Tout
tourne en local, avec des ateliers fictifs. Rien n'est déployé sur la version de test en ligne. Plan et
décisions : https://claude.ai/artifact/RYdHMiDXZ8HcxhnS4eKsvR.

**Décisions de produit** (Rayen, 31/12/2026).

- Modèle de l'assistant : **Claude Sonnet 5.6**, le moins cher qui réussit le jeu des 20 demandes trois
  fois de suite (20 sur 20, aucune cote fausse ; Opus 5.6 aussi ; Haiku 5.5 échoue). Environ 0,007 $ par demande.
- Rendu : **Blender Cycles sur Modal**, GPU en région UE. Un service d'images par IA redessine le meuble : écarté.
- Les demandes à l'assistant partent **hors UE** (l'API Claude n'a pas de région européenne) : accepté pour
  la phase de test, avec des données fictives ; à trancher avant les vrais clients.
- Le client invité ne déclenche jamais l'assistant ni un rendu. Sa demande écrite reste un commentaire du projet.
- Limites par défaut d'un atelier : 50 demandes et 20 rendus par mois. Plafond de dépense : 50 $ par mois,
  commun à tous les ateliers, pour l'assistant et les rendus.
- L'assistant ne change les cotes que sur les modèles réglables ; ailleurs, les matières seulement.

**Modification par une demande écrite** (EF-30 à EF-33).

| Où | Quoi |
| --- | --- |
| `packages/contracts/src/editPlan.ts` | `EditPlan`, fiche du meuble, fiche d'un fichier importé, contrats de l'API |
| `packages/core/src/editplan` | `applyEditPlan` : vérifie puis applique en entier, ou rejette en entier |
| `apps/api/src/assistant` | Consigne et format de réponse (ceux de l'essai), port `Assistant`, Claude, mode simulé |
| `apps/api/src/assistantRoutes.ts` | `/v1/workshop/assistant`, `/edit`, `/materials` : réserver, interroger, solder |
| `apps/web/src/features/assistant` | Fiches, proposition « avant, après », panneaux du configurateur et du fichier importé |

- L'IA ne modifie rien : elle rend un plan. L'exécuteur n'arrondit jamais au pas et ne rabat jamais dans
  les bornes ; un réglage non touché devenu impossible fait rejeter tout le plan.
- Les noms des champs du plan (`set_param`, `finish_id`…) sont ceux de l'essai : en changer impose de le rejouer.
- Le plan n'est jamais appliqué par le serveur. Le navigateur le passe à l'exécuteur sur le vrai modèle,
  mesure l'avant et l'après sur les deux modèles construits (`computeExactBounds`), et l'artisan confirme.
- Fichier importé : le format de réponse ne contient aucune opération sur une cote ; l'API traite toute
  réponse qui en porterait une comme illisible, et l'exécuteur la rejette encore.
- Ce qui part chez le fournisseur : la phrase de l'artisan et la fiche (réglages, bornes, règles, finitions ;
  ou groupes de pièces et matières permises). Ni compte, ni atelier, ni client, ni fichier.
- Le texte d'une demande n'est jamais gardé en base : seulement l'état, le modèle, les jetons et le coût.

**Rendu photoréaliste** (EF-34).

| Où | Quoi |
| --- | --- |
| `packages/contracts/src/renders.ts` | `RenderRecipe` (trois listes), rendu, demande du worker, rapport |
| `apps/api/src/renderRoutes.ts` | `/v1/renders`, `/start`, `/file`, `/version`, routes du client, rappel du worker, rendu simulé |
| `workers/blender` | `spacefit_render` (demande, cadrage, scène Cycles, job) et `modal_app.py` |
| `apps/web/src/features/render` | Panneau de rendu, images pour le client, galerie du client invité |

- Trois temps : `create_render` réserve l'unité et rend la clé du modèle ; le navigateur envoie le GLB par
  lien signé ; `start_render` tire le secret du worker. Le résultat ne s'écrit que par `render_report`.
- Le worker importe le GLB tel quel, le remesure, et ne sort aucune image si les cotes diffèrent de plus
  de 1 mm ou si le modèle n'est pas posé au sol. L'API refait ce contrôle sur les cotes signées dans le
  lien de rappel, et vérifie que l'image a bien été écrite.
- Tout échec rend l'unité : moteur injoignable, calcul interrompu, cotes différentes, image absente,
  échéance dépassée. Le coût réel reste compté dans la dépense du mois.
- La caméra est celle de l'application (`frameBounds`, champ vertical de 30°). Repères : un point three
  `(x, y, z)` devient `(x, -z, y)` dans Blender.
- Un rendu réussi se joint à une version figée aux mêmes cotes (`attach_render`). Le client invité ne
  voit, par `guest_renders` et `guest_render`, que ceux de la dernière version figée de son projet.
- Plusieurs cartes graphiques acceptées : le 31/12/2026, aucun L4 n'a été disponible en région UE pendant 25 minutes.

**Base.** Migrations `20261231100000_assistant`, `20261231150000_renders`, `20261231170000_render_versions`.

- `ai_tasks` et `renders` ne s'écrivent que par des fonctions ; l'empreinte du secret ne se lit pas.
- Codes : `SF015` limite de demandes, `SF016` plafond atteint, `SF017` limite de rendus, `SF018` rendu
  aux autres cotes que la version.
- Une réservation jamais soldée est rendue : 5 minutes pour une demande, l'échéance pour un rendu.
- La réponse à une question de l'assistant n'est pas décomptée, une fois par question.
- `private.platform_budget` porte le plafond ; `admin_set_ai_ceiling` exige un motif et l'inscrit au journal.

**Admin.** `/admin/consommation` : dépense réelle du mois face au plafond, usage et limites par atelier.
Routes `/v1/admin/ai`, `/v1/admin/ai/ceiling`, `/v1/admin/organizations/:id/ai-limits`.

**Réglages de l'API.** `ASSISTANT_MODE` (`mock` ou `claude`), `ANTHROPIC_API_KEY`, `ASSISTANT_MODEL`,
`RENDER_MODE` (`mock` ou `http`), `RENDER_WORKER_URL`, `RENDER_WORKER_TOKEN`. `npm run env:local` met
les deux modes à `mock` et garde la clé.

**Preuves.**

| Niveau | Outil | Commande |
| --- | --- | --- |
| Base seule | pgTAP, 101 assertions de plus (`assistant`, `renders`, `render_versions`) | `npm run db:test` |
| Cœur : exécuteur | Vitest | `npm run test` |
| Web : jeu des 20 demandes sur les vrais modèles, 12 réponses piégées | Vitest | `npm run test` |
| API avec base simulée | Vitest : `assistant`, `assistantRoutes`, `renderRoutes` | `npm run test` |
| API sur Supabase local | Vitest : assistant, rendus, admin | `npm run test:integration` |
| Worker de rendu, sans Blender | pytest | `npm run worker:render:test` |

Essais réels : 20 demandes × 3 passes × 3 modèles (1,20 $) ; 7 demandes de matières (0,03 $) ; 3 meubles
rendus par Cycles et comparés au moteur (cotes identiques, aucun pixel au-delà de 1 px sur 1 600 × 1 200,
6 s par image) ; 4 rendus avec le worker (`scene.py`). Dans un navigateur, sur la pile locale : la demande
écrite sur un modèle réglable, et le panneau de rendu avec le rendu simulé.

**Écarts et restes.**

- **Le worker de rendu n'est pas déployé.** Il ne sert qu'une API en ligne : le vrai rendu ne marchera
  dans l'application qu'avec la phase 5 sur la version de test (secret Modal `spacefit-render`).
- **La question de l'assistant se répond dans un champ libre**, pas par des boutons de choix comme sur la
  maquette : des boutons demandent un champ de plus dans le format de réponse, donc de rejouer l'essai.
- **Une version de projet ne garde pas les réglages du modèle** : l'assistant n'y change pas de cote, et
  un rendu se lance depuis le modèle réglable. La page du projet propose les rendus aux cotes de la version.
- Les cotes d'un rendu sont mesurées par le navigateur, pas par l'API : le worker et l'API vérifient
  que le modèle envoyé a ces cotes, pas qu'il est la version.
- Écrans non vus dans un navigateur : le bloc admin, le panneau du fichier importé, « Images pour le
  client » et la galerie du client invité. Parcours Playwright : écrit pour l'assistant, non lancé sur
  ce poste ; aucun pour les rendus.
- L'éclairage des trois ambiances est à affiner : le bois sort plus terne que dans le moteur.
- Le temps d'attente d'un GPU et de démarrage du conteneur n'est pas mesuré.
- IGES et DXF en calque, cités pour la phase 5 en 10.6, ne sont pas faits.
