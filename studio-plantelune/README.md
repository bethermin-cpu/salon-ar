# Studio de Plantelune : visite 3D, VR et AR

Maquette interactive du projet de studio bioclimatique en bois (esquisse v2, 6,20 x 3,20 m) dans le Morvan.

- **Écran** (ordinateur ou téléphone) : vue d'ensemble, points de vue intérieurs et extérieurs, soleil d'été, d'hiver et soirée, plan coupé.
- **VR** : bouton « Casque VR » (WebXR, Cardboard ou casque autonome). Regarder le sol et toucher pour se téléporter.
- **AR** : bouton « Réalité augmentée » (Chrome Android avec ARCore). Poser le studio à l'échelle 1 dans le jardin, ou en maquette 1/25 sur une table.

Page statique : three.js r170 (inclus dans `lib/`), modèles glTF compressés (meshopt) dans `modeles/`.
Pour tester en local : `python -m http.server` dans ce dossier, puis http://localhost:8000. WebXR exige le https (GitHub Pages le fournit).
