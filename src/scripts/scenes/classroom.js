import * as THREE from 'three';
import { DEFAULT_PALETTE } from '../world.js';

/**
 * A cutaway classroom inside a rocket hull. This module creates geometry only;
 * lesson text and media remain accessible HTML projected onto the blackboard.
 * It is imported by the page only after a visitor chooses to enter the cabin.
 */
export function createClassroom({ palette = {}, lessons = [] } = {}) {
  let colors = { ...DEFAULT_PALETTE, ...palette };
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(colors.background);
  const materials = new Set();
  const lineMaterials = new Set();
  const hoverMaterials = [];
  const targets = {};
  const hotspots = [];
  const hover = {};
  const lessonLabels = new Map(lessons.map(lesson => [lesson.hotspot || lesson.station || lesson.id, lesson.title || lesson.label]));

  const ramp = new THREE.DataTexture(new Uint8Array([98, 178, 255]), 3, 1, THREE.RedFormat);
  ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
  ramp.generateMipmaps = false;
  ramp.needsUpdate = true;
  const ink = new THREE.LineBasicMaterial({ color: colors.ink, transparent: true, opacity: 0.42 });
  ink.userData.paletteKey = 'ink';
  lineMaterials.add(ink);

  /** Keep fixed metal/board colors separate from the editable accent palette. */
  function material(key, options = {}) {
    const { fixed, basic = false, hotspot = null, ...rest } = options;
    const color = fixed || colors[key] || colors.rocket;
    const value = basic
      ? new THREE.MeshBasicMaterial({ color, ...rest })
      : new THREE.MeshToonMaterial({ color, gradientMap: ramp, ...rest });
    value.userData.paletteKey = fixed ? null : key;
    value.userData.baseColor = new THREE.Color(color);
    value.userData.hotspot = hotspot;
    materials.add(value);
    if (hotspot) hoverMaterials.push(value);
    return value;
  }

  function mesh(geometry, mat, parent = scene, position = [0, 0, 0], outlined = false) {
    const object = new THREE.Mesh(geometry, mat);
    object.position.set(...position);
    object.castShadow = !mat.transparent;
    object.receiveShadow = true;
    parent.add(object);
    if (outlined) {
      const lines = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 28), ink);
      object.add(lines);
    }
    return object;
  }
  function box(size, position, mat, parent = scene, outlined = true) {
    return mesh(new THREE.BoxGeometry(...size), mat, parent, position, outlined);
  }
  function cylinder(radius, height, position, mat, parent = scene, segments = 12, bottom = radius) {
    return mesh(new THREE.CylinderGeometry(radius, bottom, height, segments), mat, parent, position);
  }
  function sphere(radius, position, mat, parent = scene, width = 10, height = 5) {
    return mesh(new THREE.SphereGeometry(radius, width, height), mat, parent, position);
  }
  function ring(radius, tube, position, mat, parent = scene, segments = 24) {
    return mesh(new THREE.TorusGeometry(radius, tube, 4, segments), mat, parent, position);
  }
  function line(points, mat = ink, parent = scene) {
    const value = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points.map(point => new THREE.Vector3(...point))), mat);
    parent.add(value);
    return value;
  }
  function beam(from, to, radius, mat, parent = scene, sides = 6) {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to);
    const value = mesh(new THREE.CylinderGeometry(radius, radius, a.distanceTo(b), sides, 1, true), mat, parent);
    value.position.copy(a).add(b).multiplyScalar(0.5);
    value.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.sub(a).normalize());
    return value;
  }
  function group(position, parent = scene) {
    const value = new THREE.Group();
    value.position.set(...position);
    parent.add(value);
    return value;
  }
  function hotspot(id, fallbackLabel, object, position) {
    object.userData.hotspot = id;
    hover[id] = 0;
    targets[id] = new THREE.Vector3(...position);
    hotspots.push({ id, label: lessonLabels.get(id) || fallbackLabel, object, position: targets[id].clone() });
  }

  const hull = material('groundDark');
  const wall = material('ground');
  const floor = material('rock');
  const trim = material('secondary');
  const cream = material('rocket');
  const coral = material('accent');
  const glow = material('glow', { basic: true });
  const metal = material(null, { fixed: '#a4a5b7' });
  const darkMetal = material(null, { fixed: '#383347' });
  const windowGlass = material(null, { fixed: '#1c2441', basic: true });
  const shadowMaterial = material(null, { fixed: '#292238', basic: true, transparent: true, opacity: 0.16, depthWrite: false });

  /** Elliptical shadow meshes retain depth cues in the software renderer. */
  function shadow(x, z, width, depth, opacity = 0.16) {
    const mat = shadowMaterial.clone();
    mat.opacity = opacity;
    materials.add(mat);
    const value = mesh(new THREE.CircleGeometry(1, 18), mat, scene, [x, 0.275, z]);
    value.rotation.x = -Math.PI / 2;
    value.scale.set(width, depth, 1);
    value.renderOrder = 1;
    return value;
  }

  // The hull is cut away toward the viewer. A curved rear bulkhead and exposed
  // structural ribs establish the capsule without hiding the teaching stations.
  const base = cylinder(7.25, 0.38, [0, 0.03, 0.15], hull, scene, 40);
  base.scale.z = 0.8;
  const deck = cylinder(7.08, 0.12, [0, 0.235, 0.15], floor, scene, 40);
  deck.scale.z = 0.8;
  const deckEdge = ring(7.18, 0.065, [0, 0.23, 0.15], trim, scene, 40);
  deckEdge.rotation.x = -Math.PI / 2;
  deckEdge.scale.y = 0.8;

  const rearShape = new THREE.Shape();
  rearShape.moveTo(-7.05, 0.26);
  rearShape.lineTo(7.05, 0.26);
  for (let i = 0; i <= 24; i++) {
    const angle = i / 24 * Math.PI;
    rearShape.lineTo(Math.cos(angle) * 7.05, 0.58 + Math.sin(angle) * 7.0);
  }
  rearShape.closePath();
  const rearBulkhead = mesh(new THREE.ExtrudeGeometry(rearShape, { depth: 0.22, bevelEnabled: false, curveSegments: 12 }), wall, scene, [0, 0, -4.72], true);
  // This known rear backdrop must precede cabin fixtures in the reduced painter
  // renderer. WebGL retains ordinary depth testing for every window and rib.
  rearBulkhead.renderOrder = -100000;

  function arch(z, start = 0, end = Math.PI, radius = 7.08, mat = trim, thickness = 0.105) {
    const segments = Math.ceil((end - start) / Math.PI * 22);
    for (let i = 0; i < segments; i++) {
      const a = start + (end - start) * i / segments;
      const b = start + (end - start) * (i + 1) / segments;
      beam([Math.cos(a) * radius, 0.58 + Math.sin(a) * 7.0, z], [Math.cos(b) * radius, 0.58 + Math.sin(b) * 7.0, z], thickness, mat);
    }
  }
  arch(-4.38, 0, Math.PI, 7.08, cream, 0.15);
  arch(-4.08, 0, Math.PI, 6.91, trim, 0.048);
  // The exposed rib ends make the omitted front shell feel intentional.
  for (const z of [-1.6, 1.6]) {
    arch(z, 0, 0.11 * Math.PI, 7.08, metal, 0.11);
    arch(z, 0.89 * Math.PI, Math.PI, 7.08, metal, 0.11);
  }
  for (const side of [-1, 1]) {
    beam([side * 7.05, 0.61, -4.45], [side * 6.65, 0.61, 2.1], 0.14, cream);
    beam([side * 6.72, 2.75, -4.4], [side * 6.35, 2.75, 1.6], 0.065, metal);
    for (const z of [-3.9, -1.6, 1.5]) {
      box([0.3, 0.12, 0.38], [side * 6.62, 0.42, z], coral);
    }
  }

  // Floor seams, inspection plates, and inset guidance stripes stay quiet enough
  // to keep the blackboard and lesson objects as the visual hierarchy.
  const seam = new THREE.LineBasicMaterial({ color: colors.groundDark, transparent: true, opacity: 0.45 });
  seam.userData.paletteKey = 'groundDark';
  lineMaterials.add(seam);
  for (let z = -3.8; z < 4.7; z += 1.15) {
    const halfWidth = Math.sqrt(Math.max(0, 7.0 ** 2 - ((z - 0.15) / 0.8) ** 2));
    line([[-halfWidth, 0.302, z], [halfWidth, 0.302, z]], seam);
  }
  for (const x of [-4.7, 0, 4.7]) line([[x, 0.303, -3.4], [x, 0.303, 3.9]], seam);
  for (const z of [-0.7, 0.1, 0.9, 1.7, 2.5, 3.3, 4.1]) box([0.08, 0.018, 0.32], [0.65, 0.305, z], glow, scene, false);
  box([1.7, 0.025, 0.9], [-0.1, 0.31, 4.55], metal);
  for (const x of [-0.78, 0.58]) for (const z of [4.2, 4.9]) cylinder(0.045, 0.025, [x, 0.34, z], darkMetal, scene, 6);

  /** A real circular window with sparse geometry outside, never a painted sky. */
  function porthole(x, y, z, rotation = 0) {
    const window = group([x, y, z]);
    window.rotation.y = rotation;
    mesh(new THREE.CircleGeometry(0.82, 28), windowGlass, window, [0, 0, 0]);
    ring(0.88, 0.12, [0, 0, 0.065], metal, window, 28);
    ring(0.76, 0.035, [0, 0, 0.09], cream, window, 28);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      sphere(0.041, [Math.cos(a) * 0.88, Math.sin(a) * 0.88, 0.18], darkMetal, window, 6, 3);
    }
    const stars = [[-0.35, 0.42], [0.34, 0.2], [0.46, -0.35], [-0.25, -0.45]];
    stars.forEach(([sx, sy], index) => {
      const size = index === 0 ? 0.11 : 0.055;
      const starLine = new THREE.LineBasicMaterial({ color: colors.rocket, transparent: true, opacity: 0.8 });
      starLine.userData.paletteKey = 'rocket';
      lineMaterials.add(starLine);
      line([[sx - size, sy, 0.025], [sx + size, sy, 0.025]], starLine, window);
      line([[sx, sy - size, 0.025], [sx, sy + size, 0.025]], starLine, window);
    });
    const planet = sphere(0.22, [-0.12, -0.08, 0.035], trim, window, 10, 5);
    planet.scale.z = 0.3;
    return window;
  }
  // Keep the entire frame inside the arched bulkhead, and mount its glass on
  // the cabin side of the perimeter ribs instead of letting ribs cross it.
  for (const side of [-1, 1]) {
    const window = porthole(side * 5.48, 3.37, -3.9);
    window.name = side < 0 ? 'classroom-porthole-left' : 'classroom-porthole-right';
    window.scale.setScalar(0.7);
  }

  // Conduit and a caged overhead lamp tie the rear wall to the launch vehicle.
  for (const side of [-1, 1]) {
    line([[side * 6.25, 1.0, -4.38], [side * 6.25, 3.1, -4.38], [side * 6.0, 3.35, -4.38], [side * 6.0, 5.8, -4.38]], ink);
    box([0.65, 0.85, 0.28], [side * 6.12, 1.5, -4.15], metal);
    for (let i = 0; i < 4; i++) box([0.4, 0.04, 0.03], [side * 6.12, 1.73 - i * 0.15, -3.99], darkMetal, scene, false);
  }
  box([2.5, 0.2, 0.42], [0, 7.2, -4.05], darkMetal);
  box([2.2, 0.085, 0.32], [0, 7.075, -4.02], glow);
  for (const x of [-0.85, 0, 0.85]) box([0.055, 0.23, 0.49], [x, 7.12, -4.02], metal, scene, false);

  // The projected DOM surface exactly matches this inner face. Its surrounding
  // frame, chalk tray, brackets, and bolts remain visible when the camera closes in.
  const blackboard = group([0, 4.15, -4.08]);
  const boardFrame = material('rocket', { hotspot: 'blackboard' });
  const boardMat = material(null, { fixed: '#213a3f', basic: true });
  box([8.65, 4.95, 0.2], [0, 0, 0], boardFrame, blackboard);
  box([8.34, 4.64, 0.09], [0, 0, 0.14], darkMetal, blackboard);
  const boardFace = mesh(new THREE.PlaneGeometry(8.0, 4.3), boardMat, blackboard, [0, 0, 0.196]);
  boardFace.name = 'classroom-blackboard-surface';
  box([8.9, 0.14, 0.5], [0, -2.55, 0.25], boardFrame, blackboard);
  for (const x of [-3.3, 3.3]) {
    box([0.2, 1.45, 0.23], [x, -3.15, -0.02], metal, blackboard);
    box([0.75, 0.15, 0.75], [x, -3.8, 0.12], darkMetal, blackboard);
  }
  for (const x of [-4.1, 4.1]) for (const y of [-2.2, 2.2]) sphere(0.06, [x, y, 0.15], coral, blackboard, 6, 3);
  for (let i = 0; i < 3; i++) {
    const chalk = cylinder(0.028, 0.34, [-2.6 + i * 0.42, -2.45, 0.29], i === 2 ? glow : cream, blackboard, 6);
    chalk.rotation.z = Math.PI / 2;
  }
  box([0.53, 0.13, 0.24], [2.75, -2.42, 0.3], darkMetal, blackboard);
  hotspot('blackboard', 'The blackboard', blackboard, [0, 4.15, -3.88]);

  /** Compact desks with visibly separate legs, chairs, and edge trim. */
  function desk(x, z, id, width = 2.45) {
    const value = group([x, 0.3, z]);
    const deskTop = material('rocket', { hotspot: id });
    const deskEdge = material('accent', { hotspot: id });
    box([width, 0.15, 1.42], [0, 1.2, 0], deskEdge, value);
    box([width - 0.08, 0.06, 1.34], [0, 1.31, 0], deskTop, value);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      beam([sx * (width / 2 - 0.21), 0.13, sz * 0.5], [sx * (width / 2 - 0.3), 1.2, sz * 0.44], 0.055, darkMetal, value);
    }
    beam([-width / 2 + 0.2, 0.45, 0.51], [width / 2 - 0.2, 0.45, 0.51], 0.04, metal, value);
    const chair = group([0.15, 0, 1.28], value);
    box([0.78, 0.12, 0.75], [0, 0.74, 0], trim, chair);
    box([0.8, 0.77, 0.11], [0, 1.17, 0.35], trim, chair);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) beam([sx * 0.3, 0.1, sz * 0.26], [sx * 0.28, 0.73, sz * 0.24], 0.042, darkMetal, chair);
    shadow(x + 0.3, z + 0.5, width * 0.66, 1.25);
    return value;
  }

  function book(parent, position, width, depth, thickness, mat, rotation = 0) {
    const value = group(position, parent);
    value.rotation.y = rotation;
    box([width, thickness, depth], [0, 0, 0], mat, value);
    box([width - 0.06, thickness - 0.045, depth - 0.03], [0.025, 0, 0.025], cream, value, false);
    return value;
  }

  // Anatomy is a little demonstration rocket next to a stack of worn field books.
  const anatomy = desk(-3.65, 1.7, 'lesson-anatomy', 2.55);
  const anatomyMat = material('accent', { hotspot: 'lesson-anatomy' });
  const anatomyPale = material('rocket', { hotspot: 'lesson-anatomy' });
  book(anatomy, [-0.68, 1.43, 0.02], 0.72, 0.75, 0.16, trim, -0.06);
  book(anatomy, [-0.64, 1.6, 0.04], 0.76, 0.7, 0.14, anatomyMat, 0.09);
  book(anatomy, [-0.68, 1.75, 0.02], 0.69, 0.72, 0.13, anatomyPale, -0.05);
  const demoRocket = group([0.54, 1.4, -0.02], anatomy);
  cylinder(0.36, 0.09, [0, 0, 0], darkMetal, demoRocket, 12);
  cylinder(0.15, 1.0, [0, 0.67, 0], anatomyPale, demoRocket, 10);
  cylinder(0.0, 0.38, [0, 1.36, 0], anatomyMat, demoRocket, 10, 0.15);
  cylinder(0.16, 0.12, [0, 0.98, 0], trim, demoRocket, 10);
  for (let i = 0; i < 3; i++) {
    const fin = new THREE.Shape();
    fin.moveTo(0.13, 0.15); fin.lineTo(0.38, 0.13); fin.lineTo(0.13, 0.57); fin.closePath();
    const part = mesh(new THREE.ExtrudeGeometry(fin, { depth: 0.04, bevelEnabled: false }), anatomyMat, demoRocket);
    part.rotation.y = i * Math.PI * 2 / 3;
  }
  hotspot('lesson-anatomy', 'Rocket anatomy', anatomy, [-3.65, 2.75, 1.7]);

  // Stability gets a broad drafting desk, an orbit diagram, and a balance arm.
  const stability = desk(-0.1, 3.15, 'lesson-stability', 2.75);
  const stabilityMat = material('secondary', { hotspot: 'lesson-stability' });
  const stabilityAccent = material('accent', { hotspot: 'lesson-stability' });
  const stabilityGlow = material('glow', { basic: true, hotspot: 'lesson-stability' });
  box([1.3, 0.025, 0.91], [-0.38, 1.355, 0.04], material(null, { fixed: '#3e4f5c', basic: true }), stability, false);
  const diagram = ring(0.31, 0.012, [-0.38, 1.376, 0.04], stabilityGlow, stability, 22);
  diagram.rotation.x = -Math.PI / 2;
  line([[-0.95, 1.378, 0.04], [0.16, 1.378, 0.04]], ink, stability);
  line([[-0.38, 1.378, -0.32], [-0.38, 1.378, 0.4]], ink, stability);
  cylinder(0.27, 0.06, [0.88, 1.38, -0.08], darkMetal, stability, 12);
  beam([0.88, 1.4, -0.08], [0.88, 2.35, -0.08], 0.035, metal, stability);
  const balance = group([0.88, 2.38, -0.08], stability);
  beam([-0.61, 0, 0], [0.61, 0, 0], 0.035, stabilityMat, balance);
  sphere(0.11, [-0.61, 0, 0], stabilityGlow, balance, 8, 4);
  sphere(0.13, [0.61, 0, 0], stabilityAccent, balance, 8, 4);
  hotspot('lesson-stability', 'Stable flight', stability, [-0.1, 2.55, 3.15]);

  // A suspension-line canopy provides a recognizable recovery teaching prop.
  const recovery = desk(3.55, 1.5, 'lesson-recovery', 2.6);
  const recoveryMat = material('accent', { hotspot: 'lesson-recovery', side: THREE.DoubleSide });
  const recoveryTrim = material('rocket', { hotspot: 'lesson-recovery' });
  const canopy = group([0, 3.0, -0.08], recovery);
  mesh(new THREE.SphereGeometry(0.91, 12, 4, 0, Math.PI * 2, 0, Math.PI / 2), recoveryMat, canopy);
  const canopyRim = ring(0.91, 0.018, [0, 0, 0], recoveryTrim, canopy, 24);
  canopyRim.rotation.x = Math.PI / 2;
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * Math.PI * 2;
    const rope = new THREE.LineBasicMaterial({ color: '#eadfce', transparent: true, opacity: 0.85 });
    lineMaterials.add(rope);
    line([[Math.cos(a) * 0.89, 0, Math.sin(a) * 0.89], [0, -1.12, 0]], rope, canopy);
    const seamPoints = [];
    for (let j = 0; j <= 6; j++) {
      const phi = j / 6 * Math.PI / 2;
      seamPoints.push([Math.cos(a) * Math.sin(phi) * 0.915, Math.cos(phi) * 0.915, Math.sin(a) * Math.sin(phi) * 0.915]);
    }
    line(seamPoints, ink, canopy);
  }
  cylinder(0.12, 0.32, [0, -1.3, 0], recoveryTrim, canopy, 10);
  // A thin display hook makes the suspended sample physically belong in a room.
  beam([0.95, 1.4, -0.4], [0.95, 4.05, -0.4], 0.028, darkMetal, recovery);
  beam([0.95, 4.05, -0.4], [0, 4.05, -0.08], 0.028, darkMetal, recovery);
  book(recovery, [-0.75, 1.44, 0.23], 0.6, 0.68, 0.17, recoveryMat, 0.06);
  hotspot('lesson-recovery', 'Recovery systems', recovery, [3.55, 3.55, 1.5]);

  // The instructor console echoes the launch controller outdoors, with an
  // oscilloscope-like screen and mechanical controls instead of another desk.
  const launch = group([-5.3, 0.3, -1.65]);
  launch.rotation.y = 0.18;
  const launchBody = material('secondary', { hotspot: 'lesson-launch' });
  const launchAccent = material('accent', { hotspot: 'lesson-launch' });
  const launchGlow = material('glow', { basic: true, hotspot: 'lesson-launch' });
  box([1.68, 1.4, 1.1], [0, 0.75, 0], launchBody, launch);
  const consoleDeck = box([1.88, 0.19, 1.28], [0, 1.57, 0.08], cream, launch);
  consoleDeck.rotation.x = 0.14;
  box([1.2, 0.93, 0.26], [0, 2.12, -0.33], launchAccent, launch);
  box([0.99, 0.72, 0.06], [0, 2.12, -0.17], windowGlass, launch);
  line([[-0.4, 2.0, -0.125], [-0.28, 2.0, -0.125], [-0.11, 2.26, -0.125], [0, 1.98, -0.125], [0.2, 2.16, -0.125], [0.41, 2.16, -0.125]], new THREE.LineBasicMaterial({ color: colors.glow }), launch);
  const signalLine = launch.children[launch.children.length - 1];
  signalLine.material.userData.paletteKey = 'glow';
  lineMaterials.add(signalLine.material);
  for (let i = 0; i < 4; i++) cylinder(0.065, 0.055, [-0.6 + i * 0.24, 1.72, 0.37], i === 0 ? launchAccent : launchGlow, launch, 8);
  cylinder(0.13, 0.08, [0.64, 1.72, 0.36], launchAccent, launch, 10);
  for (let i = 0; i < 4; i++) box([0.72, 0.04, 0.025], [0, 0.43 + i * 0.14, 0.565], darkMetal, launch, false);
  const cablePoints = [[0.65, 0.25, 0.6], [1.0, 0.07, 0.9], [1.3, 0.07, 0.9], [1.45, 0.07, 0.6]];
  line(cablePoints, ink, launch);
  shadow(-5.0, -1.05, 1.4, 0.85);
  hotspot('lesson-launch', 'Launch day', launch, [-5.3, 2.8, -1.65]);

  // Rear shelves make the setting unmistakably a classroom while leaving the
  // central blackboard face clean for real text, links, and video controls.
  const shelf = group([5.45, 0.3, -1.8]);
  box([1.9, 0.13, 0.77], [0, 0.12, 0], darkMetal, shelf);
  for (const x of [-0.88, 0.88]) box([0.13, 2.35, 0.76], [x, 1.25, 0], metal, shelf);
  for (const y of [0.8, 1.56, 2.35]) box([1.9, 0.11, 0.8], [0, y, 0], cream, shelf);
  for (let i = 0; i < 6; i++) {
    const height = 0.48 + (i % 3) * 0.07;
    const volume = box([0.17, height, 0.48], [-0.64 + i * 0.23, 0.9 + height / 2, 0], i % 2 ? coral : trim, shelf);
    volume.rotation.z = i === 0 ? -0.12 : 0;
  }
  for (let i = 0; i < 3; i++) book(shelf, [-0.35 + i * 0.15, 1.68 + i * 0.16, 0], 0.85, 0.57, 0.13, i === 1 ? coral : trim, i * 0.035);
  box([0.4, 0.48, 0.42], [0.61, 1.85, 0], metal, shelf);
  shadow(5.65, -1.3, 1.5, 0.7);

  const hemisphere = new THREE.HemisphereLight(0xffedcf, 0x675372, 1.4);
  const sunlight = new THREE.DirectionalLight(0xfff4d8, 2.0);
  sunlight.position.set(-7, 13, 10);
  sunlight.castShadow = true;
  sunlight.shadow.mapSize.set(1024, 1024);
  Object.assign(sunlight.shadow.camera, { left: -10, right: 10, top: 11, bottom: -8, near: 0.5, far: 45 });
  sunlight.shadow.normalBias = 0.035;
  scene.add(hemisphere, sunlight);

  const glowColor = new THREE.Color(colors.glow);
  const mixedColor = new THREE.Color();

  /** Hover color is shared by both renderers; movement is optional decoration. */
  function update(dt = 0.016, time = 0, { hovered = null, reducedMotion = false } = {}) {
    const blend = reducedMotion ? 1 : 1 - Math.exp(-Math.max(0.001, dt) * 10);
    for (const id of Object.keys(hover)) hover[id] += ((id === hovered ? 1 : 0) - hover[id]) * blend;
    for (const mat of hoverMaterials) {
      const amount = hover[mat.userData.hotspot] || 0;
      mat.color.copy(mixedColor.copy(mat.userData.baseColor).lerp(glowColor, amount * 0.36));
      if (mat.emissive) {
        mat.emissive.copy(glowColor);
        mat.emissiveIntensity = amount * 0.18;
      }
    }
    demoRocket.rotation.y = reducedMotion ? 0 : Math.sin(time * 0.7) * hover['lesson-anatomy'] * 0.2;
    balance.rotation.z = reducedMotion ? 0 : Math.sin(time * 1.5) * hover['lesson-stability'] * 0.16;
    canopy.rotation.y = reducedMotion ? 0 : Math.sin(time * 0.85) * hover['lesson-recovery'] * 0.13;
  }

  function setPalette(next) {
    colors = { ...colors, ...next };
    scene.background.set(colors.background);
    glowColor.set(colors.glow);
    for (const mat of materials) {
      const key = mat.userData.paletteKey;
      if (!key) continue;
      mat.color.set(colors[key]);
      if (mat.userData.baseColor?.isColor) mat.userData.baseColor.set(colors[key]);
      else mat.userData.baseColor = new THREE.Color(colors[key]);
    }
    for (const mat of lineMaterials) if (mat.userData.paletteKey) mat.color.set(colors[mat.userData.paletteKey]);
  }

  /** Release geometry, materials, and the light's shadow target when leaving. */
  function dispose() {
    const geometries = new Set();
    scene.traverse(object => {
      if (object.geometry) geometries.add(object.geometry);
      if (Array.isArray(object.material)) object.material.forEach(mat => materials.add(mat));
      else if (object.material) materials.add(object.material);
    });
    for (const geometry of geometries) geometry.dispose();
    for (const mat of materials) mat.dispose();
    ramp.dispose();
    sunlight.shadow.map?.dispose();
    scene.clear();
  }

  const cameraConfig = {
    target: [0, 3.2, 0], yaw: 0.28, polar: 1.13, zoom: 1,
    viewHeight: 15.5, minWidth: 16.5,
    minYaw: -0.6, maxYaw: 0.6, minPolar: 0.98, maxPolar: 1.58,
    minZoom: 0.9, maxZoom: 3.4, horizontalShift: 0, verticalShift: 0.03,
  };
  const views = {
    blackboard: { target: [0, 4.15, -3.88], yaw: 0, polar: Math.PI / 2, frame: [8.65, 4.95] },
  };
  const surfaces = [{ id: 'blackboard', object: boardFace, width: 8.0, height: 4.3 }];
  scene.updateMatrixWorld(true);
  return { scene, targets, hotspots, update, setPalette, dispose, cameraConfig, views, surfaces };
}
