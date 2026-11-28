import * as THREE from 'three';

export const GALLERY_SCREEN_WIDTH = 4.5;
export const GALLERY_SCREEN_HEIGHT = 3.1;

/**
 * Build the launch site's television cluster from ordinary, depth-tested meshes.
 * The caller supplies its tracked materials/primitives so the launch world owns
 * palette updates and disposal. Photo HTML belongs to the gallery UI, not here.
 */
export function createTelevisionCluster({ parent, material, primitives, ink }) {
  const { mesh, box, cylinder, beam, line } = primitives;
  const group = new THREE.Group();
  group.name = 'launch-gallery-televisions';
  group.position.set(-5.3, 0.1, -4.75);
  group.rotation.y = 0.35;
  parent.add(group);

  const casePaint = material('accent', { hotspot: 'gallery' });
  const sidePaint = material('secondary', { hotspot: 'gallery' });
  const trim = material('rocket', { hotspot: 'gallery' });
  const rubber = material(null, { fixedColor: '#343044' });
  const vent = material(null, { fixedColor: '#202633', basic: true });
  const screens = [];
  const indicators = [];

  /** An open four-sided bezel avoids a solid front slab behind the screen. */
  function television(parent, paint, { portable = false } = {}) {
    const cabinet = new THREE.Group();
    cabinet.position.y = 2.25;
    parent.add(cabinet);
    const width = GALLERY_SCREEN_WIDTH, height = GALLERY_SCREEN_HEIGHT;
    const outerWidth = 5.41;
    const screenMaterial = material(null, { fixedColor: '#151c2c', basic: true });
    const indicatorMaterial = material(null, { fixedColor: '#3c4853', basic: true });

    // Subdividing the rear shell also keeps the reduced painter renderer from
    // sorting a single broad casing triangle across the recessed glass.
    mesh(new THREE.BoxGeometry(5.26, 3.44, 0.25, 6, 4, 1), paint, cabinet, [0.195, 0, -0.46], true);
    box([outerWidth, 0.25, 0.95], [0.195, 1.675, 0], paint, cabinet);
    box([outerWidth, 0.25, 0.95], [0.195, -1.675, 0], paint, cabinet);
    box([0.26, height, 0.95], [-2.38, 0, 0], paint, cabinet);
    box([0.65, height, 0.95], [2.575, 0, 0], paint, cabinet);

    // The black gasket surrounds, rather than covers, the exact HTML surface.
    for (const side of [-1, 1]) {
      box([width + 0.12, 0.06, 0.07], [0, side * (height / 2 + 0.03), 0.505], rubber, cabinet, false);
      box([0.06, height, 0.07], [side * (width / 2 + 0.03), 0, 0.505], rubber, cabinet, false);
    }
    const face = mesh(new THREE.PlaneGeometry(width, height, 6, 4), screenMaterial, cabinet, [0, 0, 0.51]);
    face.name = portable ? 'gallery-portable-screen' : 'gallery-screen-surface';
    screens.push(screenMaterial);

    // Two chunky tuning knobs and a speaker grille give the silhouette its CRT
    // character, while leaving every pixel of the main face free for photos.
    for (const [y, radius] of [[0.73, 0.19], [0.13, 0.145]]) {
      const knob = cylinder(radius, radius, 0.16, [2.575, y, 0.56], trim, cabinet, 12, true);
      knob.rotation.x = Math.PI / 2;
      box([0.025, radius * 0.85, 0.018], [2.575, y + radius * 0.32, 0.652], rubber, cabinet, false);
    }
    for (let i = 0; i < 7; i++) box([0.39, 0.035, 0.025], [2.575, -0.43 - i * 0.115, 0.49], vent, cabinet, false);
    box([0.37, 0.12, 0.025], [2.575, 1.31, 0.49], trim, cabinet, false);
    const power = mesh(new THREE.CircleGeometry(0.045, 10), indicatorMaterial, cabinet, [-2.31, -1.675, 0.49]);
    power.name = portable ? 'gallery-portable-power-light' : 'gallery-main-power-light';
    indicators.push(indicatorMaterial);
    for (const x of [-1.8, -1.62, -1.44]) box([0.075, 0.025, 0.02], [x, -1.675, 0.49], trim, cabinet, false);

    for (const side of [-1, 1]) {
      beam([side * 1.78, -1.8, -0.18], [side * 1.98, -2.18, 0.25], 0.085, rubber, cabinet, 6);
      box([0.48, 0.1, 0.43], [side * 1.98, -2.2, 0.24], rubber, cabinet, false);
      box([0.12, 0.36, 0.09], [side * 0.61, 1.95, -0.14], rubber, cabinet, false);
    }
    box([1.34, 0.13, 0.17], [0, 2.09, -0.14], rubber, cabinet);

    if (portable) {
      const receiver = new THREE.Group();
      receiver.position.set(1.42, 1.85, -0.2);
      cabinet.add(receiver);
      const aerialBase = cylinder(0.18, 0.22, 0.15, [0, 0, 0], trim, receiver, 8);
      aerialBase.name = 'gallery-rabbit-ears';
      beam([-0.08, 0.05, 0], [-1.1, 1.45, 0], 0.035, trim, receiver, 5);
      beam([0.08, 0.05, 0], [0.98, 1.65, 0], 0.035, trim, receiver, 5);
    }
    return face;
  }

  const screen = television(group, casePaint);
  const portable = new THREE.Group();
  portable.position.set(-3.6, 0, 0.05);
  portable.rotation.y = 0.16;
  portable.scale.setScalar(0.38);
  group.add(portable);
  television(portable, sidePaint, { portable: true });

  // Loose cables anchor the playful equipment cluster to the launch terrain.
  const cable = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.6, 0.12, -0.48), new THREE.Vector3(-2.4, 0.015, -0.7),
    new THREE.Vector3(-3.2, 0.015, -0.47), new THREE.Vector3(-3.65, 0.12, -0.12),
  ]);
  mesh(new THREE.TubeGeometry(cable, 14, 0.035, 4, false), rubber, group);
  line([[-0.2, 0.02, -0.55], [0.6, 0.02, -1.0], [2.1, 0.02, -0.95]], ink, group);

  /** Power changes material color only; geometry and the camera anchor stay put. */
  function setPowered(powered, glowColor) {
    for (const screenMaterial of screens) screenMaterial.color.set(powered ? '#20313c' : '#151c2c');
    for (const indicatorMaterial of indicators) indicatorMaterial.color.set(powered ? glowColor : '#3c4853');
  }

  group.updateMatrixWorld(true);
  const target = screen.getWorldPosition(new THREE.Vector3()).toArray();
  return {
    group, screen, target, setPowered,
    width: GALLERY_SCREEN_WIDTH, height: GALLERY_SCREEN_HEIGHT,
    view: {
      target, yaw: group.rotation.y, polar: Math.PI / 2,
      frame: [GALLERY_SCREEN_WIDTH + 0.4, GALLERY_SCREEN_HEIGHT + 0.4],
      // Move physically beside the TV as well as changing orthographic zoom:
      // otherwise the distant orbit gate and dish stay in front of its screen.
      distance: 0.75, lockControls: true,
    },
  };
}
