# Terrain — plusieurs millions de points à 60+ fps

Banc de mesure autonome (Three.js r185 / WebGL2 / Electron) qui affiche un terrain de
**10 000 000 de points** en **un seul draw call** et le navigue à **164 fps médian**
(p95 15,2 ms) sur un portable RTX 4090 — sans WebGPU, sans WebAssembly et sans code natif.

Implémentation réalisée le 29/11/2026 pour prouver qu'un terrain de plusieurs millions
de points tient 60 fps dans une application CAD.

![Résultat du banc](docs/bench-result.png)

## Ce que fait le code

Tout tient dans [`index.html`](index.html) (≈ 800 lignes, modules ES, aucune dépendance
hors Three.js copié dans [`vendor/`](vendor/)) :

1. **Champ de hauteurs** (`buildField`, `terrainHeight`) — 1025 × 513 flottants
   (`Float32Array`), relief déterministe par bruit de valeur fBm + ridged, graine
   paramétrable, généré en ~130 ms.
2. **Deux représentations du même champ**, chacune un unique `BufferGeometry` :
   - **Nuage de points** (`buildPoints`) — `THREE.Points` + `PointsMaterial`
     (`size: 1.6`, `sizeAttenuation: false`, `vertexColors`), un sommet par point,
     couleurs RGB dans un `Uint8Array` normalisé (3 octets par point).
   - **Surface maillée** (`buildSurface`) — maillage indexé, 2 triangles par cellule,
     index en `Uint32Array`, normales calculées par `computeVertexNormals()`,
     `MeshLambertMaterial` à couleurs par sommet.
3. **Courbes de niveau** (`buildContourSet`) — marching squares sur le champ aux pas
   50 / 25 / 10 / 5 / 1 m : lignes mineures en `LineSegments` (`LineBasicMaterial`),
   lignes maîtresses (tous les 250 m) en `LineSegments2` + `LineMaterial` épaisses,
   étiquettes en sprites `CanvasTexture` espacées le long des niveaux.
   Les courbes sont **préconstruites une fois** ; seule la visibilité change.
4. **LOD des contours** (`pickStep`, `updateContours`, `updateLabels`) — l'espacement
   affiché suit la distance caméra↔cible, le nombre d'étiquettes aussi. À 1 m et de
   loin, les lignes se fondent en un aplat : le LOD les remplace par un pas plus large.
5. **Mesure honnête** (`animate`, `runOne`, `stats`) — vsync et plafond de fréquence
   décrochés, échauffement 3 s, mesure 8 s en orbite automatique, `gl.finish()` avant
   chaque horodatage (fin réelle du travail GPU), médiane / p95 / p99.

## Résultats mesurés

Machine : RTX 4090 Laptop, fenêtre 1586 × 963, canvas 1982 × 1203 (DPR 1,25),
Electron 43, Three.js r185, 29/11/2026.

| Test | Éléments | Gén. ms | FPS médian | p95 ms | p99 ms | Draw |
|---|---:|---:|---:|---:|---:|---|
| Points | 1 000 000 | 54 | 1428,6 | 1,40 | 2,20 | 1 |
| Points | 5 000 000 | 260 | 277,8 | 7,90 | 8,70 | 1 |
| Points | **10 000 000** | 509 | **163,9** | 15,20 | 15,20 | 1 |
| Surface | 2 000 000 vtx | 390 | 2000,0 | 1,30 | 2,00 | 1 |
| Surface | 5 000 000 vtx / 10 M tri | 922 | 769,2 | 3,10 | 3,90 | 1 |

Contours de niveau (marching squares), coût mesuré **nul** en plus de la surface :

| Test | Niveaux | Segments | Gén. ms | FPS médian | p95 ms |
|---|---:|---:|---:|---:|---:|
| Surface 5 M vtx + contours 50 m | 15 | 35 236 | 66 | 769,2 | 3,10 |
| Surface 5 M vtx + contours 10 m | 77 | 179 772 | 41 | 909 | 2,90 |
| Surface 5 M vtx + contours 1 m | 777 | 1 798 613 | 291 | 526 | 4,50 |

![Contours à 1 m](docs/contours-1m.png)

## Lancer

```bash
npm install
npm start
```

La fenêtre Electron exécute la batterie par défaut (1 M / 5 M / 10 M points, puis
surfaces 2 M / 5 M, ~1 min) et écrit la capture du tableau dans `out/bench-result.png`.

### Navigation libre (mode manuel)

```bash
npm start -- "?manual=1&mode=surface&n=5000000&contours=auto"
```

| Touche | Effet |
|---|---|
| Glisser / molette | orbite / zoom |
| `C` | contours on/off |
| `↑` / `↓` | espacement des contours (50 / 25 / 10 / 5 / 1 m) |
| `0` | retour à l'espacement automatique (LOD) |

### Paramètres d'URL

| Paramètre | Défaut | Rôle |
|---|---|---|
| `tests` | `points:1000000,points:5000000,points:10000000,surface:2000000,surface:5000000` | liste `mode:n` séparée par des virgules |
| `manual` | `0` | `1` = navigation libre, pas de batterie |
| `mode` | `surface` | mode du mode manuel (`points` ou `surface`) |
| `n` | `5000000` | éléments en mode manuel |
| `contours` | `0` | `auto` (LOD 50/25/10/5/1 m) ou un pas fixe (`1`, `10`, `50`…) |
| `seed` | `1337` | graine du relief |
| `warmup` / `measure` | `3000` / `8000` | durées en ms par test |
| `dist` | `0` | distance caméra initiale en mode manuel |

Le banc tourne aussi dans un navigateur, depuis n'importe quel serveur statique
(`npx serve .` puis `http://localhost:3000/`) : `index.html` charge
`vendor/three.module.js` par importmap, aucun bundler.

## Structure

```
terrain-millions-points/
├── index.html      # tout le banc : relief, points, surface, contours, LOD, mesure
├── main.js         # hôte Electron : serveur statique local + fenêtre + capture
├── vendor/         # Three.js r185 (MIT) + OrbitControls + LineSegments2
├── docs/           # captures du banc
├── LICENSE         # MIT
└── package.json
```

## Limites (à lire avant de citer les chiffres)

- Les FPS ci-dessus sont un **plafond** : un seul draw call, scène nue, pas d'ombres,
  pas de bâtiments, pas d'interface. Dans un CAD complet, re-mesurer.
- Les chiffres dépendent de la GPU et de la résolution ; le banc affiche la GPU
  réellement utilisée en haut de la fenêtre.
- Un nuage de points n'occulte pas les lignes fines : les contours se dessinent sur la
  **surface maillée**, pas sur le nuage brut.
- À pas fin et de loin, les contours saturent l'écran : le LOD par distance est
  nécessaire.
- Une hauteur est un champ 2D régulier ici ; pour des données brutes irrégulières
  (LiDAR, XYZ), il faut d'abord les projeter sur une grille (ou adapter la source).

## Licence

MIT — voir [`LICENSE`](LICENSE). Three.js est sous licence MIT (Three.js Authors).
