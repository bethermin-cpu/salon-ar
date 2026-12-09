// Studio de Plantelune : visite 3D, VR (WebXR immersive-vr) et AR (WebXR immersive-ar).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { Sky } from 'three/addons/objects/Sky.js';

const $ = (id) => document.getElementById(id);
const EYE = 1.6;
// Repère Blender (x, y, z haut) vers glTF / three.js (x, z, -y)
const B2G = (p) => new THREE.Vector3(p[0], p[2], -p[1]);

// Moments de la journée (azimut compté depuis le nord, vers l'est)
const MOMENTS = [
  { name: 'Après-midi', elev: 30, az: 215, sun: 2.4, hemi: 0.45, env: 0.5, expo: 0.85, lamps: false },
  { name: 'Midi, 21 juin', elev: 66.6, az: 180, sun: 2.6, hemi: 0.5, env: 0.5, expo: 0.8, lamps: false },
  { name: 'Midi, 21 décembre', elev: 19.7, az: 180, sun: 2.1, hemi: 0.4, env: 0.45, expo: 0.9, lamps: false },
  { name: 'Soirée', elev: -4, az: 285, sun: 0.0, hemi: 0.08, env: 0.12, expo: 1.2, lamps: true },
];
const NORTH_OFFSET = 15; // le nord est à +15° de l'axe +Y Blender (façade sud orientée à 165°)

// ---------------------------------------------------------------- rendu
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.xr.enabled = true;
$('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.05, 8000);
const rig = new THREE.Group(); // porte la caméra en VR (téléportation)
rig.add(camera);
scene.add(rig);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

// Ciel physique + environnement pour les reflets
const sky = new Sky();
sky.scale.setScalar(5000);
const su = sky.material.uniforms;
su.turbidity.value = 4; su.rayleigh.value = 1.4; su.mieCoefficient.value = 0.004; su.mieDirectionalG.value = 0.8;
scene.add(sky);
const pmrem = new THREE.PMREMGenerator(renderer);
const skyScene = new THREE.Scene();
const skyForEnv = new Sky(); skyForEnv.scale.setScalar(1000); skyScene.add(skyForEnv);
let envRT = null;

const hemi = new THREE.HemisphereLight(0xcfe0ff, 0x5a5440, 0.9);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff1dc, 3);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const sc = sun.shadow.camera; sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 200;
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
scene.fog = new THREE.Fog(0xb8c8d8, 250, 2500);

// ---------------------------------------------------------------- matériaux procéduraux
const NOISE_GLSL = /* glsl */`
varying vec3 vWPos;
uniform vec3 uGrain; uniform float uAmp; uniform float uPlank;
float h31(vec3 p){ p = fract(p*0.3183099 + .1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float vnoise(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x), mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x), mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y), f.z); }
float fbm(vec3 p){ return 0.55*vnoise(p) + 0.3*vnoise(p*2.03) + 0.15*vnoise(p*4.1); }
`;
// uGrain : facteurs d'échelle (petit selon le fil du bois). uPlank : largeur de lame (0 = sans lames).
function texturize(mat, grain, amp, plank = 0) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uGrain = { value: grain };
    s.uniforms.uAmp = { value: amp };
    s.uniforms.uPlank = { value: plank };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\n' + NOISE_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 q = vWPos * uGrain;
        float n = fbm(q) * 0.7 + fbm(q * 3.7 + 11.0) * 0.3;
        float lane = 0.0;
        if (uPlank > 0.0) { vec3 a = vWPos / uPlank; lane = h31(floor(vec3(uGrain.x > 10.0 ? a.x : 0.0, 0.0, uGrain.z > 10.0 ? a.z : 0.0))) - 0.5; }
        diffuseColor.rgb *= 1.0 + uAmp * ((n - 0.5) * 2.0 + lane * 0.8);`);
  };
  mat.customProgramCacheKey = () => 'tex' + grain.toArray().join(',') + amp + plank;
}
const MAT_FX = {
  'Bardage Douglas': [new THREE.Vector3(40, 1.2, 40), 0.28],
  'Douglas clair': [new THREE.Vector3(30, 1.0, 30), 0.18],
  'Douglas clair fil X': [new THREE.Vector3(1.0, 30, 30), 0.18],
  'Douglas clair fil Y': [new THREE.Vector3(30, 30, 1.0), 0.18],
  'Bois fonce': [new THREE.Vector3(30, 1.0, 30), 0.2],
  'Parquet chene': [new THREE.Vector3(1.0, 30, 30), 0.22, 0.14],
  'Lambris plafond': [new THREE.Vector3(1.0, 30, 30), 0.15, 0.12],
  'Terrasse chataignier': [new THREE.Vector3(1.0, 30, 30), 0.25, 0.146],
  'Enduit terre clair': [new THREE.Vector3(6, 6, 6), 0.07],
  'Crepi maison': [new THREE.Vector3(9, 9, 9), 0.08],
  'Briques de terre crue': [new THREE.Vector3(8, 8, 8), 0.12],
  'Pierre du Morvan': [new THREE.Vector3(5, 5, 5), 0.25],
  'Orthophoto IGN': [new THREE.Vector3(3, 3, 3), 0.18],
  'Ecorce': [new THREE.Vector3(12, 1.5, 12), 0.35],
};

const glowMats = [];
const vegMeshes = [];
const walkables = []; // surfaces pour la marche et la téléportation
function prepare(root, { shadows = true } = {}) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.material?.name || '';
    if (shadows) { o.castShadow = !/Orthophoto|Collines/.test(name) && o.geometry.attributes.position.count > 0; o.receiveShadow = true; }
    if (/^Vitrage/.test(name)) {
      o.material = new THREE.MeshPhysicalMaterial({ name, color: 0xdff0f2, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.5 });
      o.castShadow = false;
      return;
    }
    const fx = MAT_FX[name];
    if (fx && !o.material.userData.fx) { o.material.userData.fx = true; texturize(o.material, ...fx); }
    if (/^(Feuillage|Coeur feuillage)/.test(name)) { o.material.side = THREE.DoubleSide; vegMeshes.push(o); }
    if (/Ecorce/.test(name)) vegMeshes.push(o);
    if (name === 'Ampoule' || name === 'Abat-jour papier') { o.material.emissive = new THREE.Color(name === 'Ampoule' ? 0xffc780 : 0xffcf90); o.material.emissiveIntensity = 0; glowMats.push([o.material, name === 'Ampoule' ? 6 : 1.6]); }
    if (!/^(Feuillage|Coeur|Vitrage|Plante)/.test(name)) walkables.push(o);
  });
}

// ---------------------------------------------------------------- chargement
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const loadGLB = (url, onProgress) => new Promise((res, rej) => loader.load(url, res, onProgress, rej));
let info, site, studioAR = null;
const lamps = [];

async function init() {
  info = await (await fetch('modeles/scene_info.json')).json();
  const gltf = await loadGLB('modeles/site.glb', (e) => {
    if (e.total) $('bar').style.width = (100 * e.loaded / e.total).toFixed(0) + '%';
  });
  site = gltf.scene;
  prepare(site);
  scene.add(site);

  // Lampes du soir (positions en repère Blender)
  for (const l of info.lamps) addLamp(l.slice(0, 3), 0xffbd7a, 1.2, 4.5);
  addLamp(info.led, 0xffd29a, 0.8, 4);
  addLamp(info.bath_lamp, 0xffd8a8, 0.6, 3);

  buildUI();
  setMoment(0);
  goSpot(0, true);
  $('loader').classList.add('done');
  setTimeout(() => ($('hint').style.opacity = 0), 9000);
  checkXR();
}
function addLamp(p, color, intensity, dist) {
  const l = new THREE.PointLight(color, 0, dist, 2);
  l.position.copy(B2G(p)); l.userData.on = intensity;
  scene.add(l); lamps.push(l);
}

// ---------------------------------------------------------------- lumière
function sunDirection(elev, az) {
  const th = THREE.MathUtils.degToRad(90 - NORTH_OFFSET - az); // angle dans le plan XY Blender
  const e = THREE.MathUtils.degToRad(elev);
  return B2G([Math.cos(e) * Math.cos(th), Math.cos(e) * Math.sin(th), Math.sin(e)]).normalize();
}
let curMoment = 0;
function setMoment(i) {
  curMoment = i;
  const m = MOMENTS[i];
  const d = sunDirection(m.elev, m.az);
  su.sunPosition.value.copy(d);
  skyForEnv.material.uniforms.sunPosition.value.copy(d);
  for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) skyForEnv.material.uniforms[k].value = su[k].value;
  if (envRT) envRT.dispose();
  envRT = pmrem.fromScene(skyScene);
  scene.environment = envRT.texture;
  scene.environmentIntensity = m.env;
  sun.position.copy(d).multiplyScalar(80);
  sun.intensity = m.sun;
  sun.visible = m.elev > 0;
  sun.color.set(m.elev < 25 ? 0xffe2bf : 0xfff4e4);
  hemi.intensity = m.hemi;
  renderer.toneMappingExposure = m.expo;
  scene.fog.color.set(m.lamps ? 0x2a2c3c : 0xc3d2e0);
  for (const l of lamps) l.intensity = m.lamps ? l.userData.on : 0;
  for (const [mat, v] of glowMats) mat.emissiveIntensity = m.lamps ? v : 0;
  document.querySelectorAll('#moments .chip').forEach((b, j) => b.classList.toggle('on', j === i));
}

// ---------------------------------------------------------------- points de vue et marche
let mode = 'orbit';
let anim = null;
function spots() {
  return [{ name: "Vue d'ensemble", overview: true }, ...info.spots.filter((s) => !s.fly)];
}
function goSpot(i, instant = false) {
  const s = spots()[i];
  setPlan(false);
  if (s.overview) {
    setOrbit();
    flyTo(new THREE.Vector3(14, 9, 17), new THREE.Vector3(0, 1.4, 0), instant);
  } else {
    const feet = B2G(s.pos);
    const eye = feet.clone().add(new THREE.Vector3(0, EYE, 0));
    const look = B2G([s.look[0], s.look[1], s.pos[2] + EYE]);
    walkTo(eye, look.sub(eye).normalize(), instant);
  }
  document.querySelectorAll('#spots .chip').forEach((b, j) => b.classList.toggle('on', j === i));
}
function setOrbit() {
  mode = 'orbit';
  controls.enableZoom = true; controls.enablePan = true;
  controls.rotateSpeed = 0.6;
  controls.minDistance = 2; controls.maxDistance = 220;
  controls.maxPolarAngle = Math.PI * 0.495;
}
function setWalk() {
  mode = 'walk';
  controls.enableZoom = false; controls.enablePan = false;
  controls.rotateSpeed = -0.35; // on « attrape » le paysage
  controls.minDistance = 0.01; controls.maxDistance = 0.2;
  controls.maxPolarAngle = Math.PI * 0.92;
}
function walkTo(eye, dir, instant) {
  setWalk();
  const d = dir.clone(); d.y = Math.max(-0.3, Math.min(0.3, d.y)); d.normalize();
  flyTo(eye, eye.clone().addScaledVector(d, 0.05), instant);
}
function flyTo(pos, target, instant) {
  if (instant) { camera.position.copy(pos); controls.target.copy(target); controls.update(); return; }
  anim = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos, t1: target, start: performance.now(), dur: 900 };
}
function stepAnim(now) {
  if (!anim) return;
  let k = Math.min(1, (now - anim.start) / anim.dur);
  const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
  camera.position.lerpVectors(anim.p0, anim.p1, e);
  controls.target.lerpVectors(anim.t0, anim.t1, e);
  if (k === 1) anim = null;
}

// toucher le sol = s'y rendre
const ray = new THREE.Raycaster();
let down = null;
renderer.domElement.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!down || renderer.xr.isPresenting) return;
  const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
  if (moved > 8 || performance.now() - down.t > 350) return;
  const ndc = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = floorHit(ray);
  if (!hit) return;
  if (mode === 'orbit' && hit.distance > 60) return;
  const eye = hit.point.clone().add(new THREE.Vector3(0, EYE, 0));
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
  if (plan) setPlan(false);
  walkTo(eye, dir, false);
  document.querySelectorAll('#spots .chip').forEach((b) => b.classList.remove('on'));
});
function floorHit(r) {
  const hits = r.intersectObjects(walkables, false);
  for (const h of hits) {
    if (plan && h.point.y > PLAN_CUT) continue;
    if (!h.face) continue;
    const n = h.face.normal.clone().transformDirection(h.object.matrixWorld);
    if (n.y > 0.75) return h;
    return null; // on a touché un mur : pas de déplacement
  }
  return null;
}

// plan coupé
const PLAN_CUT = 0.6 + 1.4;
const cutPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), PLAN_CUT);
let plan = false;
function setPlan(on) {
  if (on === plan) return;
  plan = on;
  renderer.clippingPlanes = on ? [cutPlane] : [];
  $('btnPlan').classList.toggle('on', on);
  if (on) {
    setOrbit();
    flyTo(new THREE.Vector3(0.6, 11, 4.5), new THREE.Vector3(0, 0.6, -0.2), false);
    document.querySelectorAll('#spots .chip').forEach((b) => b.classList.remove('on'));
  }
}

// ---------------------------------------------------------------- interface
function buildUI() {
  const sp = $('spots');
  spots().forEach((s, i) => {
    const b = document.createElement('button'); b.className = 'chip'; b.textContent = s.name;
    b.onclick = () => goSpot(i); sp.appendChild(b);
  });
  const mo = $('moments');
  MOMENTS.forEach((m, i) => {
    const b = document.createElement('button'); b.className = 'chip'; b.textContent = m.name;
    b.onclick = () => setMoment(i); mo.appendChild(b);
  });
  $('btnPlan').onclick = () => setPlan(!plan);
  $('btnVeg').onclick = (e) => {
    const on = !e.target.classList.contains('on'); e.target.classList.toggle('on', on);
    vegMeshes.forEach((m) => (m.visible = on));
  };
  $('btnPanel').onclick = () => $('panel').classList.toggle('hide');
  $('btnInfo').onclick = () => ($('info').hidden = false);
  $('infoClose').onclick = () => ($('info').hidden = true);
  $('info').onclick = (e) => { if (e.target.id === 'info') $('info').hidden = true; };
}

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ---------------------------------------------------------------- WebXR
async function checkXR() {
  const msg = [];
  if (!navigator.xr) { $('xrMsg').textContent = window.isSecureContext ? "Ce navigateur ne gère pas WebXR. Sur Android, ouvrez la page dans Chrome." : 'WebXR demande une page en https.'; return; }
  const [vr, ar] = await Promise.all([
    navigator.xr.isSessionSupported('immersive-vr').catch(() => false),
    navigator.xr.isSessionSupported('immersive-ar').catch(() => false),
  ]);
  $('btnVR').disabled = !vr; $('btnAR').disabled = !ar;
  if (!vr) msg.push('VR indisponible ici');
  if (!ar) msg.push('AR indisponible (il faut Chrome Android avec ARCore)');
  $('xrMsg').textContent = msg.join(' · ');
  $('btnVR').onclick = startVR;
  $('btnAR').onclick = startAR;
}

// ---- VR : on part du point de vue courant, regard + toucher (ou gâchette) pour se téléporter
const teleRing = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.3, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xe0a64a, transparent: true, opacity: 0.85, depthTest: false }));
teleRing.renderOrder = 10; teleRing.visible = false; scene.add(teleRing);
const controllers = [0, 1].map((i) => { const c = renderer.xr.getController(i); rig.add(c); return c; });
let saved = null;

async function startVR() {
  const session = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
  saved = { pos: camera.position.clone(), target: controls.target.clone(), mode };
  setPlan(false);
  // pieds sous la caméra actuelle (ou devant le studio si on était en vue d'ensemble)
  let feet;
  if (mode === 'walk') feet = camera.position.clone().sub(new THREE.Vector3(0, EYE, 0));
  else feet = B2G(info.spots[0].pos);
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
  if (mode !== 'walk') dir.copy(new THREE.Vector3(0, 0, 0).sub(feet)).setY(0).normalize();
  rig.position.copy(feet);
  rig.rotation.set(0, Math.atan2(-dir.x, -dir.z), 0);
  camera.position.set(0, 0, 0); camera.rotation.set(0, 0, 0);
  controls.enabled = false;
  renderer.xr.setReferenceSpaceType('local-floor');
  await renderer.xr.setSession(session);
  for (const c of controllers) c.addEventListener('select', onVRSelect);
  session.addEventListener('end', () => {
    for (const c of controllers) c.removeEventListener('select', onVRSelect);
    rig.position.set(0, 0, 0); rig.rotation.set(0, 0, 0);
    teleRing.visible = false;
    controls.enabled = true;
    camera.position.copy(saved.pos); controls.target.copy(saved.target);
    saved.mode === 'walk' ? setWalk() : setOrbit();
    controls.update();
  });
}
const tmpM = new THREE.Matrix4();
function vrAim(c) {
  tmpM.identity().extractRotation(c.matrixWorld);
  ray.ray.origin.setFromMatrixPosition(c.matrixWorld);
  ray.ray.direction.set(0, 0, -1).applyMatrix4(tmpM);
  ray.far = 40;
  const h = floorHit(ray);
  ray.far = Infinity;
  return h;
}
function onVRSelect(e) {
  const h = vrAim(e.target);
  if (!h) return;
  // on déplace le rig pour que les pieds de l'utilisateur arrivent au point visé
  const xrCam = renderer.xr.getCamera();
  const head = new THREE.Vector3().setFromMatrixPosition(xrCam.matrixWorld);
  const offset = new THREE.Vector3(head.x - rig.position.x, 0, head.z - rig.position.z);
  rig.position.set(h.point.x - offset.x, h.point.y, h.point.z - offset.z);
}

// ---- AR : poser le studio sur le sol (1:1) ou sur une table (maquette 1/25)
const arRoot = new THREE.Group(); arRoot.visible = false; scene.add(arRoot);
const reticle = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.16, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff }));
reticle.matrixAutoUpdate = false; reticle.visible = false; scene.add(reticle);
const shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(16, 14).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.35 }));
shadowPlane.receiveShadow = true; shadowPlane.position.set(0, 0.003, -0.6);
let hitSource = null, arPlaced = false, arMoving = true, arScale = 1;

async function startAR() {
  $('btnAR').disabled = true; $('xrMsg').textContent = 'Chargement du studio…';
  try {
    if (!studioAR) {
      const g = await loadGLB('modeles/studio.glb');
      studioAR = g.scene; prepare(studioAR);
      // on retire tout ce qui est sous le terrain naturel (pieux)
      studioAR.traverse((o) => { if (o.isMesh && o.material) o.material.clippingPlanes = null; });
      arRoot.add(studioAR, shadowPlane);
    }
  } finally { $('btnAR').disabled = false; $('xrMsg').textContent = ''; }
  const session = await navigator.xr.requestSession('immersive-ar', {
    requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay', 'local-floor'], domOverlay: { root: $('arUI') },
  });
  saved = { pos: camera.position.clone(), target: controls.target.clone(), mode };
  setPlan(false);
  controls.enabled = false;
  site.visible = false; sky.visible = false; scene.fog = null; teleRing.visible = false;
  scene.environmentIntensity = 0.8; hemi.intensity = 1.0;
  sun.position.set(4, 10, 6); sun.target.position.set(0, 0, 0); sun.intensity = 2.2; sun.visible = true;
  lamps.forEach((l) => (l.intensity = 0));
  arPlaced = false; arMoving = true; arRoot.visible = false;
  $('arUI').hidden = false; $('arTxt').textContent = "Visez le sol puis touchez l'écran pour poser le studio";
  renderer.xr.setReferenceSpaceType('local');
  await renderer.xr.setSession(session);
  const viewer = await session.requestReferenceSpace('viewer');
  hitSource = await session.requestHitTestSource({ space: viewer });
  session.addEventListener('select', onARSelect);
  session.addEventListener('end', () => {
    hitSource = null; reticle.visible = false; arRoot.visible = false; $('arUI').hidden = true;
    renderer.clippingPlanes = [];
    site.visible = true; sky.visible = true; scene.fog = new THREE.Fog(0xc3d2e0, 250, 2500);
    controls.enabled = true;
    camera.position.copy(saved.pos); controls.target.copy(saved.target);
    saved.mode === 'walk' ? setWalk() : setOrbit();
    controls.update();
    setMoment(curMoment);
  });
}
// les boutons de l'interface AR ne doivent pas déclencher la pose
$('arUI').addEventListener('beforexrselect', (e) => e.preventDefault());
function onARSelect() {
  if (!arMoving || !reticle.visible) return;
  const p = new THREE.Vector3().setFromMatrixPosition(reticle.matrix);
  arRoot.position.copy(p);
  const cam = new THREE.Vector3().setFromMatrixPosition(renderer.xr.getCamera().matrixWorld);
  // la façade sud (+Z du modèle) face à l'utilisateur
  arRoot.rotation.set(0, Math.atan2(cam.x - p.x, cam.z - p.z), 0);
  arRoot.scale.setScalar(arScale);
  arRoot.visible = true; arPlaced = true; arMoving = false; reticle.visible = false;
  updateARClip();
  $('arTxt').textContent = arScale === 1 ? 'Studio posé à l\'échelle 1 : marchez autour, entrez par la baie vitrée' : 'Maquette au 1/25 : tournez autour';
}
function updateARClip() {
  // coupe ce qui serait sous le sol réel (pieux vissés)
  renderer.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -(arRoot.position.y - 0.01 * arScale))];
}
$('arScale').onclick = () => {
  arScale = arScale === 1 ? 1 / 25 : 1;
  $('arScale').textContent = arScale === 1 ? 'Maquette 1/25' : 'Échelle 1';
  arRoot.scale.setScalar(arScale); updateARClip();
  if (arScale !== 1) { arMoving = true; $('arTxt').textContent = 'Visez une table puis touchez pour poser la maquette'; }
};
$('arRot').onclick = () => { arRoot.rotation.y += Math.PI / 4; };
$('arMove').onclick = () => { arMoving = true; $('arTxt').textContent = "Visez le sol puis touchez l'écran"; };
$('arExit').onclick = () => renderer.xr.getSession()?.end();

// à l'intérieur, la lumière du ciel n'entre que par les baies : on atténue l'ambiance
let inside = 0;
function interiorLight() {
  const p = camera.position, m = MOMENTS[curMoment];
  const target = (Math.abs(p.x) < 3.0 && Math.abs(p.z) < 1.5 && p.y > 0.6 && p.y < 4.6 && !plan) ? 1 : 0;
  inside += (target - inside) * 0.15;
  hemi.intensity = m.hemi * (1 - 0.75 * inside);
  scene.environmentIntensity = m.env * (1 - 0.65 * inside);
  renderer.toneMappingExposure = m.expo * (1 + 0.15 * inside);
}

// ---------------------------------------------------------------- boucle
renderer.setAnimationLoop((t, frame) => {
  if (renderer.xr.isPresenting && frame && hitSource) {
    const ref = renderer.xr.getReferenceSpace();
    const res = frame.getHitTestResults(hitSource);
    if (res.length && arMoving) {
      reticle.visible = true;
      reticle.matrix.fromArray(res[0].getPose(ref).transform.matrix);
    } else reticle.visible = false;
  } else if (renderer.xr.isPresenting && !hitSource) {
    let h = null;
    for (const c of controllers) { if (c.visible !== false) { h = vrAim(c); if (h) break; } }
    teleRing.visible = !!h;
    if (h) teleRing.position.copy(h.point).add(new THREE.Vector3(0, 0.02, 0));
  } else {
    stepAnim(performance.now());
    controls.update();
    interiorLight();
  }
  renderer.render(scene, camera);
});

init().catch((e) => { console.error(e); $('loadtxt').textContent = 'Erreur de chargement : ' + e.message; });
