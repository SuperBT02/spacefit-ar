# workers/blender

Rendu photoréaliste (EF-34) : Blender Cycles sur Modal. Les scripts `bpy` restent ici, séparés
de l'application et non distribués (Blender est sous GPL).

## Worker

| Fichier | Rôle |
| --- | --- |
| `spacefit_render/recipe.py` | Lit la demande de l'API : tout ce qui sort des listes est refusé. Ambiances. |
| `spacefit_render/camera.py` | Cadrage identique à celui de l'application, dans le repère de Blender. |
| `spacefit_render/scene.py` | Seul module qui importe `bpy` : import du GLB, remesure, rendu Cycles, fond uni. |
| `spacefit_render/job.py` | Télécharge le modèle, rend, vérifie les cotes, envoie l'image, rappelle l'API. |
| `modal_app.py` | Déploiement sur Modal : GPU en région UE, plusieurs cartes acceptées. |

Le worker ne redimensionne, ne déplace ni ne retouche le meuble. Si les cotes relues diffèrent
des cotes annoncées de plus de la tolérance, ou si le modèle n'est pas posé au sol, aucune image
ne sort. L'API refait ce contrôle de son côté.

Tests sans Blender : `npm run worker:render:test`. Le rendu lui-même se vérifie sur Modal.

Le worker n'est pas encore déployé : il ne sert qu'une API en ligne, et son déploiement se fait
avec celui de la phase 5 sur la version de test (secret Modal `spacefit-render`, puis
`RENDER_MODE=http`, `RENDER_WORKER_URL` et `RENDER_WORKER_TOKEN` côté API).

Vérifié le 31/12/2026 sur Modal avec `scene.py` : quatre rendus (trois ambiances, trois angles),
cotes relues identiques, 8 secondes environ par image sur un GPU A10.

## Essai du 31/12/2026

Question : Cycles déforme-t-il le meuble ? Critère : même modèle GLB et même caméra que le
moteur de l'application, écart de contour d'un pixel au plus sur une image de 1 600 × 1 200.

| Meuble | Cotes relues dans Blender | Pixels au-delà de 1 px | Calcul | Job complet |
| --- | --- | --- | --- | --- |
| Bibliothèque 180 × 34 × 210 cm | identiques | 0 | 6,0 s | 8,1 s |
| Table 200 × 95 × 75 cm | identiques | 0 | 6,3 s | 8,2 s |
| Buffet 160 × 45 × 80 cm | identiques | 0 | 6,2 s | 8,1 s |

Conditions : `bpy` 5.2.6 (Python 3.13), GPU NVIDIA A10 en région UE, 128 échantillons, débruitage.

Ce que l'essai a appris, à garder dans le worker :

- **Repères** : glTF et three.js ont Y vers le haut, Blender Z. Une position three `(x, y, z)`
  devient `(x, -z, y)`. La caméra reprend `frameBounds` (`apps/web/src/three/stage/framing.ts`) :
  champ vertical de 30°, `sensor_fit = 'VERTICAL'`.
- **Remesure** : la boîte des maillages importés est comparée aux cotes attendues avant de
  rendre. `minZ` doit valoir 0.
- **GPU** : aucun L4 n'a été disponible en région `eu` pendant 25 minutes. Accepter plusieurs
  cartes (`gpu=["L4", "A10", "T4", "L40S", "A100"]`) et annoncer une attente possible.
- **Aspect** : l'éclairage de l'essai est minimal (fond clair, un soleil, sol récepteur
  d'ombre). Le bois sort plus terne que dans le moteur : les ambiances restent à régler.
- Le temps d'attente d'un GPU et de démarrage du conteneur n'a pas été mesuré.

## Rejouer l'essai

Le front doit tourner (`npm run dev`), et Modal doit être connecté dans `workers/cad/.venv`.

```bash
mkdir /tmp/essai-rendu
node workers/blender/essai/export.cjs /tmp/essai-rendu
cd workers/blender/essai && ../../cad/.venv/Scripts/python -m modal run trial.py --folder /tmp/essai-rendu
```

`export.cjs` écrit pour chaque meuble le GLB, le rendu du moteur et la caméra. `trial.py` rend
chaque meuble par Cycles, compare les silhouettes et écrit `resultats.json` et les images.
