import * as THREE from 'three';
import { createTelevisionCluster } from './models/television.js';

/**
 * The launch world is made entirely from real geometry. No illustrated image,
 * generated background, downloaded model, or texture painting is involved.
 * Materials stay deliberately simple so the same scene can be drawn by the
 * reduced Canvas renderer when a device cannot create a WebGL context.
 */
export function createWorld({ palette = {} } = {}) {
  let colors = { ...DEFAULT_PALETTE, ...palette };
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(colors.background);
  scene.fog = new THREE.Fog(colors.background, 34, 85);
  const materials = [];
  const hoverMaterials = [];
  const hotspots = [];
  const targets = {};
  const hover = Object.fromEntries(['rocket', 'club', 'projects', 'learn', 'gallery', 'join'].map(key => [key, 0]));

  // A three-value ramp makes the surfaces read like a printed, dimensional model.
  const ramp = new THREE.DataTexture(new Uint8Array([92, 176, 255]), 3, 1, THREE.RedFormat);
  ramp.minFilter = THREE.NearestFilter;
  ramp.magFilter = THREE.NearestFilter;
  ramp.generateMipmaps = false;
  ramp.needsUpdate = true;

  function material(key, options = {}) {
    const { hotspot = null, basic = false, fixedColor = null, ...rest } = options;
    const color = fixedColor || colors[key];
    const mat = basic
      ? new THREE.MeshBasicMaterial({ color, ...rest })
      : new THREE.MeshToonMaterial({ color, gradientMap: ramp, ...rest });
    // Neutral equipment such as the astronaut suit keeps its physical paint color.
    mat.userData.paletteKey = fixedColor ? null : key;
    mat.userData.fixedColor = fixedColor;
    mat.userData.baseColor = new THREE.Color(color);
    mat.userData.hotspot = hotspot;
    materials.push(mat);
    if (hotspot) hoverMaterials.push(mat);
    return mat;
  }

  const ink = new THREE.LineBasicMaterial({ color: colors.ink, transparent: true, opacity: 0.5 });
  const groundInk = new THREE.LineBasicMaterial({ color: colors.ink, transparent: true, opacity: 0.11 });
  const dashInk = new THREE.LineDashedMaterial({ color: colors.rocket, transparent: true, opacity: 0.64, dashSize: 0.16, gapSize: 0.19 });
  const lineMaterials = [[ink, 'ink'], [groundInk, 'ink'], [dashInk, 'rocket']];
  const groundMat = material('ground');
  const groundEdgeMat = material('groundDark');
  const rockMat = material('rock');
  // Ink becomes light in the evening palette; shadows always use the dark terrain tone.
  const broadShadowMat = material('groundDark', { basic: true, transparent: true, opacity: 0.12, depthWrite: false });
  const darkMat = material('ink');
  const trimMat = material('secondary');
  const paleMat = material('rocket');

  /** Subtle creases make the silhouette legible without drawing every triangle. */
  function edge(mesh, opacity = 0.46) {
    const geometry = new THREE.EdgesGeometry(mesh.geometry, 28);
    const lines = new THREE.LineSegments(geometry, ink.clone());
    lines.material.opacity = opacity;
    lineMaterials.push([lines.material, 'ink']);
    mesh.add(lines);
    return mesh;
  }

  function mesh(geometry, mat, parent = scene, position = [0, 0, 0], outline = false) {
    const object = new THREE.Mesh(geometry, mat);
    object.position.set(...position);
    object.castShadow = !mat.transparent;
    object.receiveShadow = true;
    parent.add(object);
    if (outline) edge(object);
    return object;
  }
  function box(size, position, mat, parent = scene, outline = true) {
    return mesh(new THREE.BoxGeometry(...size), mat, parent, position, outline);
  }
  function cylinder(top, bottom, height, position, mat, parent = scene, segments = 16, outline = false) {
    return mesh(new THREE.CylinderGeometry(top, bottom, height, segments, 1), mat, parent, position, outline);
  }
  function sphere(radius, position, mat, parent = scene, width = 12, height = 6) {
    return mesh(new THREE.SphereGeometry(radius, width, height), mat, parent, position);
  }
  function torus(radius, tube, position, mat, parent = scene, segments = 40) {
    return mesh(new THREE.TorusGeometry(radius, tube, 3, Math.min(segments, 40)), mat, parent, position);
  }
  function line(points, mat = ink, parent = scene, closed = false) {
    const geometry = new THREE.BufferGeometry().setFromPoints(points.map(point => new THREE.Vector3(...point)));
    const object = closed ? new THREE.LineLoop(geometry, mat) : new THREE.Line(geometry, mat);
    object.computeLineDistances();
    parent.add(object);
    return object;
  }
  function beam(from, to, radius, mat, parent = scene, sides = 6) {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    // End caps disappear inside the joints; omitting them keeps reduced mode light.
    const object = mesh(new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), sides, 1, true), mat, parent);
    object.position.copy(a).add(b).multiplyScalar(0.5);
    object.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
    return object;
  }
  function hotspot(id, label, group, position) {
    group.userData.hotspot = id;
    const point = new THREE.Vector3(...position);
    targets[id] = point.clone();
    const entry = { id, label, object: group, position: point };
    hotspots.push(entry);
    return entry;
  }
  function groundShadow(x, z, rx, rz, opacity = 0.15, rotation = -0.45) {
    const mat = broadShadowMat.clone();
    mat.opacity = opacity;
    materials.push(mat);
    const shadow = mesh(new THREE.CircleGeometry(1, 20), mat, scene, [x, terrainHeight(x, z) + 0.035, z]);
    shadow.rotation.x = -Math.PI / 2;
    shadow.rotation.z = rotation;
    shadow.scale.set(rx, rz, 1);
    shadow.renderOrder = 1;
    shadow.userData.noOutline = true;
    return shadow;
  }

  // The terrain continues to the frame edges; the scene feels like a place rather
  // than an isolated product floating over a conventional website background.
  const groundGeo = new THREE.PlaneGeometry(94, 94, 20, 20);
  groundGeo.rotateX(-Math.PI / 2);
  const positions = groundGeo.attributes.position;
  for (let i = 0; i < positions.count; i++) positions.setY(i, terrainHeight(positions.getX(i), positions.getZ(i)));
  groundGeo.computeVertexNormals();
  mesh(groundGeo, groundMat);

  // Wind-drawn contour rings are actual lines on the relief, not a painted map.
  for (let ring = 0; ring < 15; ring++) {
    const radius = 3.2 + ring * 0.9;
    const points = [];
    for (let i = 0; i <= 96; i++) {
      const a = i / 96 * Math.PI * 2;
      const ripple = Math.sin(a * 3 + ring * 0.21) * 0.22 + Math.cos(a * 5 + ring) * 0.08;
      const x = Math.cos(a) * (radius + ripple) * 1.12;
      const z = Math.sin(a) * (radius + ripple) * 0.84;
      points.push([x, terrainHeight(x, z) + 0.018, z]);
    }
    line(points, groundInk);
  }

  // A few short etched marks are enough to give the desert a tactile surface.
  const random = seededRandom(1527);
  const scratchPositions = [];
  for (let i = 0; i < 100; i++) {
    const x = (random() - 0.5) * 42;
    const z = (random() - 0.5) * 34;
    if (Math.hypot(x, z) < 3.0) continue;
    const length = 0.04 + random() * 0.13;
    scratchPositions.push(x, terrainHeight(x, z) + 0.026, z, x + length, terrainHeight(x + length, z) + 0.026, z - length * 0.3);
  }
  const scratchGeo = new THREE.BufferGeometry();
  scratchGeo.setAttribute('position', new THREE.Float32BufferAttribute(scratchPositions, 3));
  scene.add(new THREE.LineSegments(scratchGeo, groundInk));

  const rocks = new THREE.Group();
  scene.add(rocks);
  const rockPositions = [
    [-8, 4, 0.7], [-7.2, 4.4, 0.27], [-9.8, -3, 1.0], [-8.8, -3.4, 0.28],
    [7.8, 4.6, 0.85], [8.6, 4.8, 0.4], [6, -6.8, 0.7], [7.2, -6.3, 0.26],
    [-1.8, 7.2, 0.46], [-0.8, 7.8, 0.23], [3.8, 6.7, 0.62], [-5.7, -8, 0.45],
    [11.5, -1.8, 1.2], [-12, 7.3, 0.55], [0.8, -9.8, 0.65], [10, 9, 0.3],
    [-13.2, -9, 1.1], [13, -10, 0.9], [15, 6, 0.8], [-15, -0.8, 0.5]
  ];
  for (const [x, z, size] of rockPositions) {
    const stone = mesh(new THREE.DodecahedronGeometry(size, 0), rockMat, rocks, [x, terrainHeight(x, z) + size * 0.49, z], true);
    stone.scale.set(1.1, 0.65 + random() * 0.4, 0.75);
    stone.rotation.set(random() * 0.8, random() * 5, random() * 0.5);
    groundShadow(x + size * 0.5, z - size * 0.25, size * 1.45, size * 0.55, 0.1);
  }

  // Long directional shadows are geometry too, so both renderers keep the look.
  groundShadow(2.8, -1.8, 6.8, 0.9, 0.13, -0.52);
  groundShadow(4.2, -3.5, 5.2, 1.25, 0.1, -0.52);
  groundShadow(0.0, 0.0, 2.9, 2.1, 0.19, 0);

  // Main launch plinth: layered rings, offset steps, and a colored landing target.
  const pad = new THREE.Group();
  scene.add(pad);
  cylinder(2.15, 2.33, 0.19, [0, 0.13, 0], groundEdgeMat, pad, 24, true);
  cylinder(1.95, 2.06, 0.15, [0, 0.29, 0], paleMat, pad, 24, true);
  cylinder(1.63, 1.63, 0.055, [0, 0.39, 0], trimMat, pad, 24);
  const padRing = torus(1.82, 0.026, [0, 0.39, 0], material('glow', { basic: true }), pad, 48);
  padRing.rotation.x = -Math.PI / 2;
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    const tick = box([0.07, 0.03, i % 3 ? 0.17 : 0.28], [Math.cos(a) * 1.47, 0.43, Math.sin(a) * 1.47], darkMat, pad, false);
    tick.rotation.y = -a + Math.PI / 2;
  }
  for (let i = 0; i < 3; i++) box([0.72 + i * 0.16, 0.12, 0.36], [-0.3, 0.07 + i * 0.1, 2.19 - i * 0.22], paleMat, pad);

  const rocket = new THREE.Group();
  rocket.position.y = 0.43;
  scene.add(rocket);
  const rocketShell = material('rocket', { hotspot: 'rocket' });
  const rocketAccent = material('accent', { hotspot: 'rocket' });
  const rocketTrim = material('secondary', { hotspot: 'rocket' });
  const rocketGlow = material('glow', { basic: true, hotspot: 'rocket' });
  cylinder(0.49, 0.49, 4.75, [0, 3.72, 0], rocketShell, rocket, 16, true);
  cylinder(0.49, 0.31, 0.7, [0, 1.0, 0], rocketTrim, rocket, 16, true);
  cylinder(0.21, 0.34, 0.38, [0, 0.52, 0], darkMat, rocket, 12, true);
  mesh(new THREE.ConeGeometry(0.49, 1.85, 16), rocketAccent, rocket, [0, 7.02, 0], true);
  cylinder(0.502, 0.502, 0.1, [0, 6.07, 0], darkMat, rocket, 16);
  cylinder(0.505, 0.505, 0.15, [0, 2.44, 0], rocketAccent, rocket, 16);
  cylinder(0.505, 0.505, 0.055, [0, 2.28, 0], darkMat, rocket, 16);
  cylinder(0.503, 0.503, 0.18, [0, 5.55, 0], rocketTrim, rocket, 16);
  // Asymmetric panel seams make a turn of the camera reveal a different face.
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    line([[Math.sin(a) * 0.493, 2.75, Math.cos(a) * 0.493], [Math.sin(a) * 0.493, 5.3, Math.cos(a) * 0.493]], ink, rocket);
  }
  const hatch = box([0.27, 0.6, 0.035], [0, 4.4, 0.493], rocketTrim, rocket);
  box([0.2, 0.43, 0.018], [0, 4.42, 0.519], rocketGlow, rocket, false);
  for (let i = 0; i < 3; i++) box([0.2, 0.018, 0.015], [0, 3.76 - i * 0.1, 0.505], darkMat, rocket, false);
  const finShape = new THREE.Shape();
  finShape.moveTo(0.42, 2.13); finShape.lineTo(1.29, 0.45); finShape.lineTo(1.18, 0.06); finShape.lineTo(0.41, 0.7); finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.1, bevelEnabled: false, curveSegments: 1 });
  finGeo.translate(0, 0, -0.05);
  for (let i = 0; i < 4; i++) {
    const fin = mesh(finGeo, rocketAccent, rocket, [0, 0, 0], true);
    fin.rotation.y = Math.PI / 4 + i * Math.PI / 2;
  }
  const rocketHotspot = hotspot('rocket', 'Launch', rocket, [0, 4.8, 0]);
  const scanBand = cylinder(0.513, 0.513, 0.07, [0, 3.2, 0], material('glow', { basic: true, transparent: true, opacity: 0 }), rocket, 16);

  const flame = new THREE.Group();
  flame.position.y = 0.37;
  rocket.add(flame);
  const flameOuter = mesh(new THREE.ConeGeometry(0.29, 2.0, 9), material('accent', { basic: true }), flame, [0, -0.85, 0]);
  flameOuter.rotation.z = Math.PI;
  const flameInner = mesh(new THREE.ConeGeometry(0.19, 1.42, 8), material('glow', { basic: true }), flame, [0, -0.6, 0.03]);
  flameInner.rotation.z = Math.PI;
  flame.visible = false;

  // Service gantry, with physical bracing and a small moving maintenance cradle.
  const gantry = new THREE.Group();
  gantry.position.set(1.65, 0.35, -0.4);
  scene.add(gantry);
  const gantryMat = material('secondary', { hotspot: 'projects' });
  const gantryDetail = material('rocket', { hotspot: 'projects' });
  box([0.9, 0.18, 1.15], [0, 0.03, 0], gantryDetail, gantry);
  for (const x of [-0.28, 0.28]) for (const z of [-0.32, 0.32]) box([0.13, 6.6, 0.13], [x, 3.35, z], gantryMat, gantry);
  for (let i = 0; i < 7; i++) {
    const y = 0.35 + i * 0.93;
    box([0.69, 0.09, 0.12], [0, y, 0.32], gantryDetail, gantry, false);
    box([0.69, 0.09, 0.12], [0, y, -0.32], gantryDetail, gantry, false);
    beam([-0.28, y, 0.32], [0.28, y + 0.84, 0.32], 0.028, gantryDetail, gantry, 4);
    beam([0.28, y, -0.32], [-0.28, y + 0.84, -0.32], 0.028, gantryDetail, gantry, 4);
  }
  for (let i = 0; i < 18; i++) beam([0.32, 0.3 + i * 0.34, -0.2], [0.32, 0.3 + i * 0.34, 0.2], 0.025, darkMat, gantry, 4);
  box([1.08, 0.12, 0.85], [-0.18, 6.62, 0], gantryDetail, gantry);
  beam([0, 6.66, 0], [0, 7.2, 0], 0.024, darkMat, gantry, 4);
  sphere(0.07, [0, 7.23, 0], material('glow', { basic: true }), gantry, 6, 4);
  for (const y of [2.8, 5.5]) {
    box([1.2, 0.1, 0.13], [-0.8, y, 0], gantryMat, gantry);
    beam([-0.22, y - 0.5, 0], [-1.3, y, 0], 0.035, gantryDetail, gantry, 4);
  }
  const cradle = new THREE.Group();
  cradle.position.y = 3.5;
  gantry.add(cradle);
  box([1.15, 0.09, 1.25], [0, 0, 0], gantryDetail, cradle);
  for (const z of [-0.6, 0.6]) {
    beam([-0.5, 0.38, z], [0.5, 0.38, z], 0.025, darkMat, cradle, 4);
    for (const x of [-0.5, 0.5]) beam([x, 0, z], [x, 0.38, z], 0.025, darkMat, cradle, 4);
  }
  hotspot('projects', 'The workshop', gantry, [2.0, 3.4, -0.4]);

  // A sculptural orbit gate supplies a big, unexpected silhouette behind the pad.
  const gate = new THREE.Group();
  gate.position.set(0.1, 3.9, -3.65);
  gate.rotation.y = -0.08;
  scene.add(gate);
  const gateBody = material('secondary', { hotspot: 'projects' });
  const gateInner = material('glow', { basic: true, hotspot: 'projects' });
  torus(3.45, 0.27, [0, 0, 0], gateBody, gate, 44);
  torus(3.18, 0.045, [0, 0, 0.1], gateInner, gate, 56);
  torus(3.7, 0.035, [0, 0, -0.09], darkMat, gate, 56);
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    const block = box([0.18, 0.36, 0.6], [Math.cos(a) * 3.45, Math.sin(a) * 3.45, 0], i % 3 === 0 ? gateInner : paleMat, gate);
    block.rotation.z = a - Math.PI / 2;
  }
  for (const x of [-2.2, 2.2]) {
    box([0.7, 0.8, 0.9], [x, -3.5, 0], groundEdgeMat, gate);
    beam([x, -3.65, 0], [x * 1.24, -2.1, 0], 0.12, gateBody, gate, 6);
  }
  gate.userData.hotspot = 'projects';

  // The dish is a concave lathed surface with a real rim and three feed supports.
  const dishBase = new THREE.Group();
  dishBase.position.set(-5.6, 0.04, 1.1);
  scene.add(dishBase);
  const dishMat = material('rocket', { hotspot: 'join', side: THREE.DoubleSide });
  const dishAccent = material('secondary', { hotspot: 'join' });
  const dishLight = material('glow', { basic: true, hotspot: 'join' });
  cylinder(1.08, 1.22, 0.2, [0, 0.1, 0], dishAccent, dishBase, 16, true);
  cylinder(0.18, 0.32, 1.45, [0, 0.92, 0], dishAccent, dishBase, 10, true);
  const dishHead = new THREE.Group();
  dishHead.position.y = 1.8;
  dishHead.rotation.x = -0.42;
  dishHead.rotation.z = -0.28;
  dishBase.add(dishHead);
  const bowl = new THREE.LatheGeometry([new THREE.Vector2(0.04, -0.32), new THREE.Vector2(0.4, -0.27), new THREE.Vector2(0.8, -0.09), new THREE.Vector2(1.13, 0.2), new THREE.Vector2(1.4, 0.6)], 20);
  mesh(bowl, dishMat, dishHead, [0, 0, 0]);
  const dishRim = torus(1.4, 0.052, [0, 0.6, 0], dishLight, dishHead, 32);
  dishRim.rotation.x = -Math.PI / 2;
  for (let i = 0; i < 3; i++) {
    const a = i * Math.PI * 2 / 3;
    beam([Math.cos(a) * 1.25, 0.48, Math.sin(a) * 1.25], [0, 1.05, 0], 0.024, darkMat, dishHead, 5);
  }
  sphere(0.13, [0, 1.04, 0], dishLight, dishHead, 8, 5);
  const waveRings = [];
  for (let i = 0; i < 3; i++) {
    const waveMat = material('glow', { basic: true, transparent: true, opacity: 0 });
    const wave = torus(0.15 + i * 0.2, 0.012, [0, 1.32 + i * 0.28, 0], waveMat, dishHead, 24);
    wave.rotation.x = -Math.PI / 2;
    waveRings.push(wave);
  }
  groundShadow(-4.9, 0.3, 2.4, 0.8, 0.14);
  hotspot('join', 'Make contact', dishBase, [-5.6, 2.8, 1.1]);

  // Learn is a launch controller: a sloped physical deck, CRT, guarded button,
  // key switch, toggle levers, and a cable make its function legible at a glance.
  const controller = new THREE.Group();
  controller.position.set(5.2, terrainHeight(5.2, 1.35) + 0.01, 1.35);
  controller.rotation.y = 0.35;
  scene.add(controller);
  const controllerBody = material('accent', { hotspot: 'learn' });
  const controllerTrim = material('secondary', { hotspot: 'learn' });
  const controllerGlow = material('glow', { basic: true, hotspot: 'learn' });
  const equipmentDark = material(null, { fixedColor: '#353342' });
  const screenDark = material(null, { fixedColor: '#263b46', basic: true });
  box([2.05, 0.2, 1.63], [0, 0.1, 0], paleMat, controller);
  const consoleProfile = new THREE.Shape();
  consoleProfile.moveTo(-0.7, 0); consoleProfile.lineTo(0.65, 0);
  consoleProfile.lineTo(0.65, 1.55); consoleProfile.lineTo(-0.7, 1.04); consoleProfile.closePath();
  const consoleGeometry = new THREE.ExtrudeGeometry(consoleProfile, { depth: 1.8, bevelEnabled: false });
  consoleGeometry.rotateY(Math.PI / 2);
  consoleGeometry.translate(-0.9, 0.2, 0);
  mesh(consoleGeometry, controllerBody, controller, [0, 0, 0], true);
  box([1.43, 0.28, 0.025], [0, 0.68, 0.715], controllerTrim, controller);
  for (let i = 0; i < 5; i++) box([0.55, 0.025, 0.02], [-0.24, 0.59 + i * 0.044, 0.735], equipmentDark, controller, false);
  const controlDeck = new THREE.Group();
  controlDeck.position.set(0, 1.54, 0);
  controlDeck.rotation.x = 0.36;
  controller.add(controlDeck);
  box([1.98, 0.095, 1.47], [0, 0, 0], controllerTrim, controlDeck);
  for (let i = 0; i < 3; i++) {
    const x = -0.64 + i * 0.29;
    cylinder(0.067, 0.067, 0.055, [x, 0.073, -0.04], equipmentDark, controlDeck, 8);
    beam([x, 0.1, -0.04], [x, 0.25, -0.09], 0.025, paleMat, controlDeck, 6);
    box([0.1, 0.055, 0.045], [x, 0.26, -0.092], paleMat, controlDeck, false);
    cylinder(0.038, 0.038, 0.018, [x, 0.065, 0.22], controllerGlow, controlDeck, 8);
  }
  const keySwitch = new THREE.Group();
  keySwitch.position.set(-0.57, 0.06, 0.48);
  controlDeck.add(keySwitch);
  cylinder(0.09, 0.09, 0.035, [0, 0.02, 0], equipmentDark, keySwitch, 10);
  box([0.025, 0.1, 0.035], [0, 0.08, 0], paleMat, keySwitch, false);
  box([0.2, 0.055, 0.055], [0, 0.15, 0], paleMat, keySwitch);
  cylinder(0.15, 0.17, 0.07, [0.5, 0.09, 0.3], equipmentDark, controlDeck, 12);
  cylinder(0.12, 0.12, 0.085, [0.5, 0.155, 0.3], controllerBody, controlDeck, 12);
  for (const side of [-1, 1]) beam([0.5 + side * 0.21, 0.06, 0.23], [0.5 + side * 0.21, 0.33, 0.23], 0.036, paleMat, controlDeck, 5);
  beam([0.29, 0.33, 0.23], [0.71, 0.33, 0.23], 0.036, paleMat, controlDeck, 5);
  const monitor = new THREE.Group();
  monitor.position.set(0, 2.12, -0.43);
  monitor.rotation.x = -0.1;
  controller.add(monitor);
  box([1.48, 0.89, 0.28], [0, 0, 0], paleMat, monitor);
  box([1.29, 0.68, 0.035], [-0.025, 0.025, 0.16], equipmentDark, monitor, false);
  box([1.16, 0.55, 0.018], [-0.025, 0.025, 0.185], screenDark, monitor, false);
  box([0.09, 0.035, 0.018], [0.58, -0.36, 0.16], controllerGlow, monitor, false);
  // The miniature trace is geometry, so reduced mode retains the screen content.
  for (let i = 0; i < 4; i++) box([0.03, 0.09 + i * 0.075, 0.01], [-0.4 + i * 0.2, -0.11 + i * 0.037, 0.202], controllerGlow, monitor, false);
  const traceMat = new THREE.LineBasicMaterial({ color: colors.glow, transparent: true, opacity: 0.85 });
  lineMaterials.push([traceMat, 'glow']);
  line([[-0.51, -0.16, 0.208], [-0.3, -0.12, 0.208], [-0.16, -0.01, 0.208], [0.04, 0.035, 0.208], [0.22, 0.18, 0.208], [0.45, 0.19, 0.208]], traceMat, monitor);
  const controllerScan = box([1.1, 0.025, 0.006], [-0.025, 0.1, 0.213], material('glow', { basic: true, transparent: true, opacity: 0 }), monitor, false);
  const cablePath = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.82, 0.68, -0.45), new THREE.Vector3(1.16, 0.28, -0.54),
    new THREE.Vector3(1.35, 0.035, -0.7), new THREE.Vector3(1.2, 0.035, -1.42), new THREE.Vector3(0.55, 0.035, -1.8)
  ]);
  mesh(new THREE.TubeGeometry(cablePath, 16, 0.04, 4, false), equipmentDark, controller);
  groundShadow(5.9, 0.7, 2.2, 0.8, 0.12);
  hotspot('learn', 'Launch controller', controller, [5.2, 2.55, 1.35]);

  // The gallery is a close-up of this launch-site TV, not another world. Its
  // stationary physical face remains dark until the camera has reached it.
  const gallery = createTelevisionCluster({
    parent: scene, material, ink,
    primitives: { mesh, box, cylinder, beam, line },
  });
  let galleryPowered = false;
  groundShadow(-6.0, -5.0, 4.2, 0.9, 0.1);
  hotspot('gallery', 'Flight gallery', gallery.group, gallery.target);

  // A two-meter astronaut has a neutral gray pressure suit, a curved dark visor,
  // life-support pack, joint rings, chunky gloves, and broad-soled moon boots.
  const crew = new THREE.Group();
  crew.position.set(-2.9, terrainHeight(-2.9, 3.5), 3.5);
  crew.rotation.y = 0.4;
  scene.add(crew);
  const suitMat = material(null, { fixedColor: '#b8bbc0' });
  const suitLight = material(null, { fixedColor: '#d3d5d7' });
  const suitTrim = material(null, { fixedColor: '#777d89' });
  const suitDark = material(null, { fixedColor: '#454b57' });
  const visorMat = material(null, { fixedColor: '#202936', basic: true });
  const visorReflection = material(null, { fixedColor: '#8ba5b5', basic: true });
  const suitPatch = material('secondary', { hotspot: 'club' });
  const suitControl = material('glow', { basic: true, hotspot: 'club' });
  const traveler = new THREE.Group();
  crew.add(traveler);
  const torso = cylinder(0.285, 0.255, 0.54, [0, 1.055, 0], suitMat, traveler, 12);
  torso.scale.z = 0.83;
  const waist = cylinder(0.255, 0.25, 0.16, [0, 0.745, 0], suitTrim, traveler, 12);
  waist.scale.z = 0.87;
  box([0.52, 0.66, 0.29], [0, 1.055, -0.305], suitLight, traveler);
  box([0.34, 0.48, 0.055], [0, 1.07, -0.475], suitTrim, traveler);
  for (const side of [-1, 1]) {
    cylinder(0.085, 0.085, 0.42, [side * 0.28, 1.05, -0.31], suitTrim, traveler, 8);
    box([0.055, 0.43, 0.022], [side * 0.2, 1.08, 0.223], suitLight, traveler, false);
  }
  box([0.3, 0.26, 0.065], [0, 1.1, 0.255], suitTrim, traveler);
  box([0.22, 0.09, 0.018], [0, 1.15, 0.298], suitPatch, traveler, false);
  for (let i = 0; i < 3; i++) box([0.035, 0.035, 0.018], [-0.075 + i * 0.075, 1.055, 0.3], i === 1 ? suitControl : suitLight, traveler, false);
  cylinder(0.23, 0.235, 0.105, [0, 1.375, 0], suitDark, traveler, 14, true);
  cylinder(0.225, 0.23, 0.035, [0, 1.43, 0], suitLight, traveler, 14);
  const helmet = new THREE.Group();
  helmet.position.y = 1.655;
  traveler.add(helmet);
  sphere(0.335, [0, 0, 0], suitLight, helmet, 16, 10);
  mesh(new THREE.SphereGeometry(0.342, 16, 5, Math.PI * 0.08, Math.PI * 0.84, Math.PI * 0.31, Math.PI * 0.39), visorMat, helmet);
  mesh(new THREE.SphereGeometry(0.345, 4, 2, Math.PI * 0.2, Math.PI * 0.16, Math.PI * 0.35, Math.PI * 0.065), visorReflection, helmet);
  mesh(new THREE.SphereGeometry(0.346, 2, 2, Math.PI * 0.7, Math.PI * 0.025, Math.PI * 0.4, Math.PI * 0.2), suitLight, helmet);
  for (const side of [-1, 1]) {
    const ear = cylinder(0.095, 0.095, 0.055, [side * 0.326, -0.01, 0], suitTrim, helmet, 10);
    ear.rotation.z = Math.PI / 2;
  }
  // Joint balls and short sleeves keep a readable silhouette from every orbit angle.
  for (const side of [-1, 1]) {
    const x = side * 0.17;
    beam([x, 0.76, 0], [side * 0.205, 0.48, 0.015], 0.125, suitMat, traveler, 9);
    sphere(0.128, [side * 0.205, 0.47, 0.018], suitTrim, traveler, 8, 5);
    beam([side * 0.205, 0.43, 0.018], [side * 0.225, 0.21, 0.045], 0.12, suitMat, traveler, 9);
    cylinder(0.125, 0.135, 0.07, [side * 0.225, 0.205, 0.045], suitTrim, traveler, 9);
    box([0.285, 0.19, 0.43], [side * 0.225, 0.12, 0.12], suitMat, traveler);
    box([0.3, 0.065, 0.47], [side * 0.225, 0.035, 0.12], suitDark, traveler, false);
    box([0.28, 0.04, 0.08], [side * 0.225, 0.13, 0.326], suitLight, traveler, false);
    sphere(0.15, [side * 0.3, 1.235, 0], suitMat, traveler, 9, 6);
  }
  box([0.03, 0.13, 0.13], [-0.435, 1.24, 0], suitPatch, traveler, false);
  beam([-0.32, 1.21, 0], [-0.45, 1.015, 0.025], 0.105, suitMat, traveler, 9);
  sphere(0.105, [-0.45, 1.015, 0.025], suitTrim, traveler, 8, 5);
  beam([-0.45, 0.99, 0.035], [-0.475, 0.83, 0.11], 0.095, suitMat, traveler, 9);
  const restingGlove = sphere(0.126, [-0.48, 0.75, 0.145], suitLight, traveler, 9, 6);
  restingGlove.scale.set(0.82, 1.1, 0.95);
  sphere(0.06, [-0.385, 0.79, 0.175], suitLight, traveler, 6, 4);
  beam([0.32, 1.21, 0], [0.48, 1.11, 0.05], 0.105, suitMat, traveler, 9);
  sphere(0.105, [0.48, 1.11, 0.05], suitTrim, traveler, 8, 5);
  const wavingForearm = new THREE.Group();
  wavingForearm.position.set(0.48, 1.11, 0.05);
  traveler.add(wavingForearm);
  beam([0, 0, 0], [0.055, 0.25, 0.12], 0.093, suitMat, wavingForearm, 9);
  sphere(0.1, [0.055, 0.24, 0.12], suitTrim, wavingForearm, 8, 5);
  const wavingGlove = sphere(0.125, [0.065, 0.365, 0.15], suitLight, wavingForearm, 9, 6);
  wavingGlove.scale.set(0.85, 1.2, 0.9);
  sphere(0.062, [-0.025, 0.34, 0.19], suitLight, wavingForearm, 6, 4);
  box([0.57, 0.4, 0.42], [0.9, 0.22, 0.1], material('accent', { hotspot: 'club' }), crew);
  box([0.6, 0.07, 0.45], [0.9, 0.46, 0.1], paleMat, crew);
  line([[0.72, 0.5, 0.1], [0.72, 0.57, 0.1], [1.08, 0.57, 0.1], [1.08, 0.5, 0.1]], ink, crew);
  groundShadow(-2.5, 3.2, 1.45, 0.55, 0.15);
  const crewHotspot = hotspot('club', 'The crew', crew, [-2.9, 1.85, 3.5]);
  // Anchor the label below the boots, while the camera target stays on the suit.
  crewHotspot.position.y = crew.position.y + 0.05;

  // Routes remain physical lines on the ground; hovering a station illuminates it.
  const routes = [];
  const routeEndpoints = [['join', -5.6, 1.1], ['learn', 5.2, 1.35], ['gallery', -5.3, -4.75], ['club', -2.9, 3.5]];
  for (const [id, x, z] of routeEndpoints) {
    const mat = new THREE.LineDashedMaterial({ color: colors.rocket, transparent: true, opacity: 0.4, dashSize: 0.12, gapSize: 0.19 });
    lineMaterials.push([mat, 'rocket']);
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(Math.sign(x) * 2.0, 0.052, 0), new THREE.Vector3(x * 0.52, 0.052, z * 0.2), new THREE.Vector3(x * 0.85, 0.052, z * 0.68), new THREE.Vector3(x, 0.052, z)]);
    const route = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(38)), mat);
    route.computeLineDistances();
    scene.add(route);
    routes.push({ id, mat });
  }

  // Small dust puffs are meshes, giving launches visible motion in either renderer.
  const smokeMat = material('rocket', { basic: true, transparent: true, opacity: 0.55, depthWrite: false });
  const smoke = [];
  for (let i = 0; i < 10; i++) {
    const puff = mesh(new THREE.IcosahedronGeometry(1, 0), smokeMat.clone(), scene, [0, 0.4, 0]);
    puff.visible = false;
    materials.push(puff.material);
    smoke.push(puff);
  }

  // Toon diffuse divides irradiance by PI. Keep its peak near one so the cream
  // and pastel paints retain their hue without a photographic tone mapper.
  const ambient = new THREE.HemisphereLight(0xffefd0, 0x806087, 1.4);
  const sunlight = new THREE.DirectionalLight(0xfff6d5, 2.0);
  sunlight.position.set(-8, 15, 9);
  sunlight.castShadow = true;
  sunlight.shadow.mapSize.set(1024, 1024);
  sunlight.shadow.camera.left = -15;
  sunlight.shadow.camera.right = 15;
  sunlight.shadow.camera.top = 15;
  sunlight.shadow.camera.bottom = -15;
  sunlight.shadow.camera.near = 0.5;
  sunlight.shadow.camera.far = 60;
  sunlight.shadow.normalBias = 0.035;
  sunlight.shadow.bias = -0.0001;
  scene.add(ambient, sunlight);

  const glowColor = new THREE.Color(colors.glow);
  const highlightColor = new THREE.Color();

  /** Hover lighting is shared between GPU and reduced renderers through materials. */
  function update(dt = 0.016, time = 0, { hovered = null, focused = null, viewSettled = false, launchProgress = 0, reducedMotion = false, pointer = { x: 0, y: 0 } } = {}) {
    const mix = reducedMotion ? 1 : 1 - Math.exp(-Math.max(dt, 0.016) * 9);
    for (const id of Object.keys(hover)) hover[id] += ((hovered === id ? 1 : 0) - hover[id]) * mix;
    const pulse = reducedMotion ? 1 : 0.82 + Math.sin(time * 2.7) * 0.18;
    for (const mat of hoverMaterials) {
      const amount = hover[mat.userData.hotspot] || 0;
      highlightColor.copy(mat.userData.baseColor).lerp(glowColor, amount * 0.46);
      mat.color.copy(highlightColor);
      if (mat.emissive) {
        mat.emissive.copy(glowColor);
        mat.emissiveIntensity = amount * 0.24 * pulse;
      }
    }
    for (const route of routes) {
      route.mat.color.set(colors.rocket).lerp(glowColor, hover[route.id]);
      route.mat.opacity = 0.3 + hover[route.id] * 0.55;
    }
    const px = Array.isArray(pointer) ? pointer[0] : (pointer?.x || 0);
    const py = Array.isArray(pointer) ? pointer[1] : (pointer?.y || 0);
    dishHead.rotation.y = hover.join * (0.24 + px * 0.42);
    dishHead.rotation.x = -0.42 + hover.join * py * 0.15;
    waveRings.forEach((wave, index) => {
      const ripple = reducedMotion ? index / 3 : (time * 0.4 + index / 3) % 1;
      wave.scale.setScalar(0.7 + ripple * 0.9);
      wave.material.opacity = hover.join * (1 - ripple) * 0.72;
    });
    scanBand.material.opacity = hover.rocket * 0.8;
    scanBand.position.y = reducedMotion ? 4.5 : 1.6 + (time * 0.78 % 4.35);
    cradle.position.y = 3.5 + (reducedMotion ? 0 : Math.sin(time * 0.75) * hover.projects * 0.45);
    controllerScan.material.opacity = hover.learn * 0.55;
    controllerScan.position.y = reducedMotion ? 0.1 : -0.22 + (time * 0.2 % 0.49);
    keySwitch.rotation.y = -0.35 + hover.learn * 0.65;
    galleryPowered = focused === 'gallery' && viewSettled;
    gallery.setPowered(galleryPowered, colors.glow);
    traveler.rotation.y = hover.club * -0.4;
    wavingForearm.rotation.z = hover.club * (reducedMotion ? -0.15 : Math.sin(time * 2.4) * 0.2);
    helmet.rotation.y = hover.club * -0.12;

    const launch = THREE.MathUtils.clamp(launchProgress, 0, 1);
    // The launch controller owns timing; this function only describes its pose.
    const lift = launch <= 0.16 ? 0 : Math.pow((launch - 0.16) / 0.84, 1.75) * 22;
    rocket.position.y = 0.43 + lift;
    rocket.rotation.z = launch > 0 && launch < 0.16 && !reducedMotion ? Math.sin(time * 35) * 0.004 : 0;
    rocketHotspot.position.set(0, 4.8 + lift, 0);
    flame.visible = launch > 0.015 && launch < 1;
    if (flame.visible) {
      const flicker = reducedMotion ? 1 : 0.95 + Math.sin(time * 31) * 0.1;
      flame.scale.set(1, flicker * (0.35 + Math.min(1, launch * 7) * 1.2), 1);
    }
    smoke.forEach((puff, index) => {
      const age = launch * 2.4 - index * 0.075;
      puff.visible = launch > 0 && age > 0 && age < 1.5;
      if (!puff.visible) return;
      const angle = index * 2.399;
      puff.position.set(Math.cos(angle) * age * 2.7, 0.35 + age * 0.35, Math.sin(angle) * age * 2.7);
      puff.scale.setScalar(0.2 + age * 0.7);
      puff.material.opacity = Math.max(0, (1 - age / 1.5) * 0.46);
    });
  }

  /** Recolor the live geometry without loading assets or recreating the world. */
  function setPalette(next) {
    colors = { ...colors, ...next };
    scene.background.set(colors.background);
    scene.fog.color.set(colors.background);
    glowColor.set(colors.glow);
    for (const mat of materials) {
      const key = mat.userData.paletteKey;
      if (!key || !colors[key]) continue;
      mat.color.set(colors[key]);
      // Material.clone serializes userData, so cloned shadow colors need a Color again.
      if (!mat.userData.baseColor?.isColor) mat.userData.baseColor = new THREE.Color(colors[key]);
      else mat.userData.baseColor.set(colors[key]);
    }
    for (const [mat, key] of lineMaterials) mat.color.set(colors[key]);
    gallery.setPowered(galleryPowered, colors.glow);
  }

  function dispose() {
    const geometries = new Set();
    const allMaterials = new Set([...materials, ...lineMaterials.map(([mat]) => mat)]);
    scene.traverse(object => {
      if (object.geometry) geometries.add(object.geometry);
      if (Array.isArray(object.material)) object.material.forEach(mat => allMaterials.add(mat));
      else if (object.material) allMaterials.add(object.material);
    });
    for (const geometry of geometries) geometry.dispose();
    for (const mat of allMaterials) mat.dispose();
    ramp.dispose();
    sunlight.shadow.map?.dispose();
    scene.clear();
  }

  const views = { gallery: gallery.view };
  const surfaces = [{ id: 'gallery-screen', object: gallery.screen, width: gallery.width, height: gallery.height }];
  scene.updateMatrixWorld(true);
  return { scene, targets, hotspots, update, setPalette, dispose, views, surfaces };
}

export const DEFAULT_PALETTE = Object.freeze({
  background: '#d89dae',
  ground: '#d29ab4',
  groundDark: '#9c719e',
  rock: '#bd8aa7',
  ink: '#493752',
  rocket: '#fff0be',
  accent: '#ed907e',
  secondary: '#a7b9db',
  glow: '#e9fa9b',
});

/** Flat work area with gentle wind-shaped relief beyond the launch equipment. */
function terrainHeight(x, z) {
  const radius = Math.hypot(x, z);
  const blend = THREE.MathUtils.smoothstep(radius, 6, 16);
  return (Math.sin(x * 0.15 + z * 0.11) * 0.46 + Math.cos(z * 0.24 - x * 0.04) * 0.34) * blend - 0.05;
}

function seededRandom(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
