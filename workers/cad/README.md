# Convertisseur CAO (`workers/cad`)

Python, hors du build web. Il analyse un fichier d'atelier, le convertit à l'échelle 1:1, **remesure
chaque sortie face à l'original** et rend un rapport de fidélité (EF-20 à EF-24,
`docs/ARCHITECTURE.md` §10.8 et §10.11).

| Format | Lecteur | Cotes | Niveau d'édition |
| --- | --- | --- | --- |
| STEP | OpenCASCADE (`cadquery-ocp`) | géométrie exacte | solide |
| GLB, OBJ, STL | trimesh | maillage | maillage |
| FBX | Blender, **absent ici** : l'API le refuse à l'envoi | | |

```bash
npm run worker:cad:setup   # environnement Python 3.12 isolé dans workers/cad/.venv
npm run worker:cad:test    # pytest : fichiers fabriqués par les tests, cotes connues
npm run worker:cad         # http://127.0.0.1:8790/jobs
```

Pour que l'API locale s'en serve, dans `apps/api/.dev.vars` :

```
JOBS_MODE=http
CAD_WORKER_URL=http://127.0.0.1:8790/jobs
```

## Ce qu'il fait, dans l'ordre

1. Vérifie le type réel du fichier sur son contenu (`formats.py`). Vide ou mal étiqueté : refus.
2. **Analyse** (`pipeline.analyse`) : unité déclarée, cotes hors-tout, pièces, face avant proposée,
   et un aperçu réduit. Rien n'est converti à ce stade.
3. **Conversion** (`pipeline.convert`), une fois l'échelle confirmée par l'artisan : mètres, `Y` vers
   le haut, face avant vers `+Z`, centré, `min.y = 0` (`place.py`).
4. Niveaux de détail. Source exacte : on **remaille la géométrie**, on n'allège jamais un maillage.
   Maillage : allègement essayé puis remesuré, gardé seulement sous la tolérance (`simplify.py`).
5. Écrit un GLB par niveau (un nœud `part-<i>` par pièce) et un USDZ validé par OpenUSD
   (`outputs.py`), **relit ce qu'il a écrit** et le mesure (`measure.py`).
6. Au-delà de la tolérance, tout est refusé et rien n'est envoyé au stockage.

## Règles

- Un fichier = un processus (`job.py`) : les lecteurs d'OpenCASCADE gardent leurs réglages d'un
  fichier au suivant.
- Le convertisseur n'a ni accès à la base ni clé de stockage. Il ne connaît que les liens signés de
  son job et rend son résultat avec le secret de ce job.
- Un fichier client est non fiable : il est lu depuis un flux, sans suivre aucune référence à un
  autre fichier ou à une adresse. Aucun script embarqué n'est exécuté.
- Les matières d'origine ne sont pas reprises : l'artisan choisit les siennes (EF-23).
- Aucun fichier tiers dans le dépôt : les tests fabriquent leurs fichiers.

## Pas encore fait

- FBX (demande Blender) ; compression Meshopt des GLB ; déploiement Modal (`modal_app.py` est écrit
  mais n'a jamais tourné : il faut d'abord une API joignable depuis Internet).
