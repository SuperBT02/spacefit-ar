# SpaceFit AR

**Essayez un meuble chez vous avant de l'acheter — ou de le fabriquer.**
Application web de « fit » mobilier : catalogue de fabricants aux cotes réelles, atelier de
création sur-mesure (CAO grand public), essai en situation par la caméra du téléphone à
l'échelle 1:1, et photos multi-angles exportables.

> Projet personnel orienté PropTech / aménagement intérieur.
> 100 % front-end, sans serveur ni asset externe : tout — modèles 3D, matières, textures —
> est généré par le code.

**Démo :** https://superbt02.github.io/spacefit-ar/ — publiée depuis la branche `prod` ; le lien n'est actif qu'une fois cette branche mise en ligne.

![Canapé du catalogue rendu dans une pièce, avec ses cotes réelles](docs/images/piece-canape.jpg)

## Ce que fait l'application

| Module | En bref |
|---|---|
| **Catalogue** | 10 meubles de 5 fabricants fictifs, modélisés de façon procédurale à leurs dimensions exactes. Filtres par catégorie, fabricant et **dimensions maximales de l'emplacement**, recherche, finitions, visionneuse 3D avec cotes. |
| **Studio sur-mesure** | Double vue synchronisée 3D + plan coté (dessus / face / profil). Primitives, **Couper**, **Vider** (épaisseur de paroi en cm), **Attacher** (fusion ou groupe, alignement bord à bord), rotation par pas de 15°, 10 matières PBR, annuler / rétablir, sauvegarde automatique. |
| **Modèles réglables** | Bibliothèque, buffet et table à vos cotes : largeur, hauteur, travées, tablettes, portes. Le modèle applique seul ses règles de fabrication (portée maximale d'une tablette, écart minimal entre niveaux). L'adresse contient les réglages : elle se partage et s'ouvre en AR. |
| **Verdict « Ça rentre »** | On saisit la place disponible et la porte à franchir : réponse immédiate, marges restantes, quart de tour ou basculement nécessaire. Sans caméra, donc sur tout appareil. |
| **Fiche de débit** | Liste des pièces à faire couper (un caisson évidé est débité en panneaux, une pièce recoupée est à sa cote finale), plan de découpe sur plaques 250 × 122 cm, export CSV, impression / PDF. |
| **Essai en situation** | AR native WebXR sur Android (détection du sol, ancrage 1:1, guidage du scan selon ce qui bloque), caméra en direct calibrable ailleurs, export **AR Quick Look** (.usdz) pour iPhone. Plusieurs meubles dans la même scène, avec alerte de chevauchement. L'éclairage de l'objet suit la lumière de la pièce. |
| **Capture & galerie** | Photo composite caméra + 3D, guide en 4 points de vue, planche automatique de 4 rendus cotés, comparaison, filigrane, export à l'unité ou en pack ZIP. |
| **Partage sans serveur** | Une création est encodée dans son lien (JSON compact, compressé) : QR code ou lien, elle s'ouvre à l'identique sur un autre appareil, sans compte. |

![Étagère créée dans le Studio : caisson évidé, cotes et poignées de déplacement](docs/images/studio-etagere.png)

## Stack

React 19 · TypeScript strict · Vite · Tailwind CSS v4 · Three.js · React Three Fiber / drei ·
`three-bvh-csg` (opérations booléennes) · `@react-three/xr` (WebXR) · Zustand + Immer ·
IndexedDB (`idb-keyval`) · Vitest.

## Architecture

```
src/
├─ core/        TypeScript pur, sans React — testable en Node
│  ├─ units/      mètres ↔ cm / mm (1 unité Three.js = 1 mètre, partout)
│  ├─ scene/      SceneDocument : l'arbre de scène, en JSON pur
│  ├─ commands/   toutes les modifications du document (fonctions pures)
│  ├─ history/    annuler / rétablir par patches Immer
│  ├─ csg/        document → géométrie (Couper, Vider, Fusionner), avec cache
│  └─ geometry/   primitives, boîtes englobantes, magnétisme, contours 2D
├─ three/       moteur de rendu : matières procédurales, éclairage, qualité, cotes
├─ features/    catalog · studio · ar · capture · gallery
├─ lib/         persistance IndexedDB
└─ ui/          composants d'interface
```

**Un seul modèle de données.** Un meuble du catalogue et une création du Studio sont le même
objet : un `SceneDocument`, arbre JSON de primitives, groupes, opérations booléennes et
évidements. Un seul chemin de rendu sert donc la visionneuse, le Studio, l'AR, les vignettes,
les exports GLB/USDZ et les planches photo.

**Modélisation non destructive.** Couper, Vider et Attacher n'altèrent jamais une pièce : ils
ajoutent un nœud au-dessus d'elle. La géométrie est recalculée à partir de l'arbre, comme un
historique paramétrique de CAO — on peut donc toujours modifier une pièce après l'avoir coupée.

Détails : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Défis techniques résolus

- **Échelle réelle de bout en bout.** Une seule convention (1 unité = 1 m) et un seul module de
  conversion. Un test vérifie, pour chaque meuble, que la boîte englobante du modèle 3D égale
  les cotes de sa fiche au dixième de millimètre.
- **Annuler / rétablir sans code d'annulation.** Chaque action est une fonction pure exécutée
  par Immer, qui produit les patches aller et retour. L'historique stocke ces patches (quelques
  octets), jamais des copies du document ; les réglages continus fusionnent en une étape.
- **CSG fluide sur mobile.** Pendant un glisser, seul l'objet Three.js bouge ; l'opération
  booléenne n'est recalculée qu'au relâchement, et mise en cache par contenu de sous-arbre —
  déplacer une découpe ne recalcule rien.
- **Aucun asset externe.** Textures de bois, marbre, béton, tissu générées sur canvas par bruit
  périodique (raccordables), UV recalculés en mètres pour que le fil du bois garde la même
  taille sur toutes les pièces.
- **AR sur tous les appareils.** iOS Safari n'a pas WebXR : l'application détecte les capacités
  et choisit entre AR native, caméra calibrable (hauteur, inclinaison, champ de vision,
  gyroscope) et export USDZ pour la visionneuse AR d'Apple.
- **Intégration lumineuse.** En mode caméra, l'image vidéo est échantillonnée pour estimer la
  luminosité et la teinte de la pièce, appliquées à l'éclairage 3D ; en WebXR, l'estimation
  native du système est utilisée.
- **Machines modestes.** Préréglages de qualité (Auto / Éco / Moyen / Haut) agissant sur la
  densité de pixels, les ombres, les textures et le facettage ; en Auto, la netteté baisse
  d'elle-même si la fluidité chute. Le plan 2D est en SVG, sans WebGL. Le moteur 3D est chargé
  à la demande, et les vignettes du catalogue sont pré-rendues : la page d'accueil s'affiche sans
  télécharger Three.js.

## Lancer le projet

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # vérification TypeScript + build de production
npm run test       # tests unitaires du cœur (Vitest)
npm run lint
```

### Tester la caméra et l'AR sur un smartphone

La caméra et WebXR exigent **HTTPS**. Deux possibilités :

1. **Site en ligne** (GitHub Pages, HTTPS natif) : ouvrir la démo sur le téléphone.
2. **En local**, téléphone et ordinateur sur le même Wi-Fi :

   ```bash
   npm run dev:host
   ```

   Ouvrir sur le téléphone l'adresse `https://<ip-de-l-ordinateur>:5173` affichée dans le
   terminal, et accepter le certificat auto-signé.

| Appareil | Mode proposé |
|---|---|
| Android + Chrome (ARCore) | AR native : sol détecté, objet ancré à l'échelle 1:1 |
| iPhone / iPad (Safari) | Caméra en direct, puis « Voir en AR (Quick Look) » pour l'ancrage natif |
| Ordinateur | Webcam ou aperçu sans caméra |

## Déploiement

Site statique sur GitHub Pages. Le workflow
[`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) lance lint, tests et build,
puis publie — **uniquement lors d'un push sur `prod`**. Le chemin de base Vite est déduit du
nom du dépôt, et le routage par hash évite toute erreur 404 au rafraîchissement.

Deux branches : `dev` (travail en cours) et `prod` (version en ligne, alimentée uniquement
par fusion de `dev`). Commits au format Conventional Commits.

## Limites connues

- Les modèles sont procéduraux : volumes francs et arêtes adoucies, sans plis ni coutures.
- En mode caméra (sans WebXR), l'objet n'est pas ancré dans l'espace : il suit la rotation du
  téléphone (gyroscope) mais pas ses déplacements. L'ancrage réel passe par WebXR ou Quick Look.
- En AR native, la photo composite (`camera-access`) et l'occlusion par les objets réels
  (`depth-sensing`) dépendent de ce que le navigateur accorde à la session ; elles sont
  écrites d'après la spécification WebXR et restent à valider sur un téléphone compatible.
  L'occlusion est une option « bêta », désactivée par défaut.
- Le verdict « Ça rentre » ne modélise pas les virages de couloir ni les escaliers.
- Le plan de découpe est un calepinage simple par étagères, sans optimisation poussée, et
  garde le fil du bois dans la longueur de la plaque.
- Les créations et les photos sont stockées sur l'appareil (IndexedDB), sans synchronisation.
