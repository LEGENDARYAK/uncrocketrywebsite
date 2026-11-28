import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createExperience } from '../src/scripts/experience.js';
import { DEFAULT_PALETTE } from '../src/scripts/world.js';

/** Minimal browser clock and canvas surface; real scene/camera/render code runs. */
function createHarness(context, { reducedMotion = false, webglThrows = false, softwareThrows = false, worldFactory, onLaunchComplete, onSelect, onHover, width = 960, height = 640 } = {}) {
  const raf = new Map(), timers = new Map(), contextRequests = [], states = [];
  const surfaceFrames = [], stateFrames = [], capturedPointers = new Set();
  let now = 100, nextId = 0, paintedFrames = 0, points = [], engine;
  const eventSurface = properties => {
    const listeners = new Map();
    return {
      ...properties,
      addEventListener(type, callback) { listeners.set(type, callback); },
      removeEventListener(type) { listeners.delete(type); },
      emit(type, event = {}) { listeners.get(type)?.(event); },
      get listenerCount() { return listeners.size; },
    };
  };
  const noop = () => {};
  const drawing = new Proxy({ fillRect() { paintedFrames++; if (softwareThrows) throw new Error('Software drawing failed'); } }, {
    get(target, key) { return target[key] ?? noop; },
    set(target, key, value) { target[key] = value; return true; },
  });
  const bounds = () => ({ left: 0, top: 0, width, height });
  const canvas = eventSurface({
    style: {}, focus: noop, getBoundingClientRect: bounds,
    getContext(type) {
      contextRequests.push(type);
      if (type === 'webgl2' && webglThrows) throw new Error('GPU allocation unavailable');
      return type === '2d' ? drawing : null;
    },
  });
  const container = eventSurface({
    dataset: {}, getBoundingClientRect: bounds,
    setPointerCapture(id) { capturedPointers.add(id); },
    releasePointerCapture(id) { capturedPointers.delete(id); },
  });
  const document = eventSurface({ hidden: false });
  const window = eventSurface({
    devicePixelRatio: 2, matchMedia: () => ({ matches: reducedMotion }),
    setTimeout(callback, delay) { const id = ++nextId; timers.set(id, { callback, due: now + delay }); return id; },
    clearTimeout(id) { timers.delete(id); },
  });
  const globals = {
    window, document,
    requestAnimationFrame(callback) { const id = ++nextId; raf.set(id, callback); return id; },
    cancelAnimationFrame(id) { raf.delete(id); },
  };
  const originals = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  context.after(() => {
    engine?.destroy();
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  engine = createExperience({
    canvas, container, worldFactory, onLaunchComplete, onSelect, onHover,
    palettes: { dusk: DEFAULT_PALETTE, night: { ...DEFAULT_PALETTE, background: '#211d36', ground: '#302440' } },
    onState: state => { states.push(state); stateFrames.push({ state, paintedFrames }); }, onProject: projected => { points = projected; },
    onSurfaces: surfaces => surfaceFrames.push(surfaces),
  });
  return {
    engine, canvas, container, states, stateFrames, capturedPointers, contextRequests, surfaceFrames,
    get pendingFrames() { return raf.size; },
    get pendingTimers() { return timers.size; },
    get paintedFrames() { return paintedFrames; },
    get points() { return points; },
    get surfaces() { return surfaceFrames.at(-1); },
    get listenerCount() { return canvas.listenerCount + container.listenerCount + document.listenerCount + window.listenerCount; },
    /** Execute one browser frame, with timer tasks first and a controllable clock. */
    step(milliseconds = 80) {
      now += milliseconds;
      for (const [id, timer] of [...timers]) {
        if (timer.due <= now) { timers.delete(id); timer.callback(); }
      }
      const callbacks = [...raf.values()];
      raf.clear();
      callbacks.forEach(callback => callback(now));
    },
    frames(count) { for (let i = 0; i < count; i++) this.step(); },
    setHidden(hidden) { document.hidden = hidden; document.emit('visibilitychange'); },
    key(key) { container.emit('keydown', { target: canvas, key, preventDefault: noop }); },
    wheel(deltaY) { container.emit('wheel', { target: canvas, deltaY, deltaMode: 0, preventDefault: noop }); },
    pointer(type, properties = {}) { container.emit(type, { target: canvas, type, pointerId: 1, pointerType: 'mouse', button: 0, clientX: width / 2, clientY: height / 2, ...properties }); },
    resize(nextWidth, nextHeight) { width = nextWidth; height = nextHeight; engine.resize(); },
  };
}

for (const webglThrows of [false, true]) {
  test(`unavailable WebGL ${webglThrows ? 'allocation throws' : 'returns null'} and the live software scene becomes ready`, context => {
    const h = createHarness(context, { webglThrows });
    h.step();
    assert.deepEqual(h.contextRequests, ['webgl2', '2d']);
    assert.equal(h.engine.getState().renderer, 'software');
    assert.equal(h.engine.getState().ready, true);
    assert.ok(h.paintedFrames > 0);
    assert.ok(h.points.some(point => point.visible && Number.isFinite(point.x) && Number.isFinite(point.y)));
    assert.equal(h.pendingFrames, 0, 'The idle fallback must not consume a recurring animation frame.');
  });
}

for (const mode of ['still', 'reduced motion']) {
  test(`${mode} renders interactions and then releases its animation loop`, context => {
    const h = createHarness(context, { reducedMotion: mode === 'reduced motion' });
    if (mode === 'still') h.engine.setQuality('still');
    h.step();
    assert.equal(h.engine.getState().motion, false);
    const originalPoints = h.points;
    const interactions = [
      () => h.engine.highlight('learn'), () => h.engine.highlight(null),
      () => h.engine.focus('join'), () => h.key('ArrowLeft'),
      () => h.engine.setPalette('night'), () => h.engine.setPanelOpen(true),
      () => h.engine.resize(),
    ];
    for (const interact of interactions) {
      const before = h.paintedFrames;
      interact(); h.step();
      assert.ok(h.paintedFrames > before, 'An explicit interaction must update the scene.');
      assert.equal(h.pendingFrames, 0, 'Static preferences must remain effective after interaction.');
    }
    assert.notDeepEqual(h.points, originalPoints, 'Camera controls must still change the view.');
    assert.equal(h.engine.getState().palette, 'night');
    h.engine.launch(); h.step();
    assert.equal(h.engine.getState().launchPhase, 'ignition');
    assert.equal(h.pendingFrames, 0, 'Stationary ignition must not start an animation loop.');
    h.step(1300);
    assert.equal(h.engine.getState().launching, false);
    assert.equal(h.pendingTimers, 0);
    assert.equal(h.pendingFrames, 0);
  });
}

test('an animated launch pauses while hidden, resumes its phase, and eventually returns to ready', context => {
  const h = createHarness(context);
  h.step(); h.engine.launch(); h.frames(4);
  assert.equal(h.engine.getState().launchPhase, 'ignition');
  h.setHidden(true);
  const before = h.paintedFrames;
  h.step(120000);
  assert.equal(h.paintedFrames, before);
  assert.equal(h.pendingFrames, 0);
  assert.equal(h.engine.getState().paused, true);
  h.setHidden(false); h.step();
  assert.equal(h.engine.getState().launchPhase, 'ignition', 'Hidden time must not advance the launch.');
  h.frames(12);
  assert.equal(h.engine.getState().launchPhase, 'ascent');
  h.frames(65);
  assert.ok(h.states.some(state => state.launchPhase === 'complete'));
  assert.equal(h.engine.getState().launchPhase, 'ready');
  assert.equal(h.engine.getState().launching, false);
  assert.equal(h.pendingFrames, 0);
});

test('enabling motion cancels stationary ignition without leaving a timer that interrupts the next launch', context => {
  let completions = 0;
  const h = createHarness(context, { onLaunchComplete: () => { completions++; } });
  h.step();
  for (const [disable, enable] of [
    [() => h.engine.setQuality('still'), () => h.engine.setQuality('auto')],
    [() => h.engine.setReducedMotion(true), () => h.engine.setReducedMotion(false)],
  ]) {
    disable(); h.engine.launch(); h.step();
    assert.equal(h.pendingTimers, 1);
    enable();
    assert.equal(h.engine.getState().launching, false);
    assert.equal(h.pendingTimers, 0);
    h.engine.launch(); h.step(1300);
    assert.equal(h.engine.getState().launching, true, 'An old ignition timer must not cancel the new flight.');
    h.engine.resetView(); h.step();
  }
  assert.equal(completions, 0, 'Cancelling a launch must not complete a scene transition.');
});

test('destroy removes listeners and pending rendering or ignition work', context => {
  const h = createHarness(context, { reducedMotion: true });
  h.step(); h.engine.launch();
  assert.ok(h.pendingFrames > 0 && h.pendingTimers > 0 && h.listenerCount > 0);
  h.engine.destroy();
  const before = h.paintedFrames;
  h.step(10000);
  assert.equal(h.pendingFrames, 0);
  assert.equal(h.pendingTimers, 0);
  assert.equal(h.listenerCount, 0);
  assert.equal(h.paintedFrames, before);
});

test('a software drawing failure propagates once without starting a retry loop', context => {
  const h = createHarness(context, { softwareThrows: true });
  assert.throws(() => h.step(), /Software drawing failed/);
  assert.equal(h.pendingFrames, 0);
  const before = h.paintedFrames;
  assert.doesNotThrow(() => h.step(10000));
  assert.equal(h.paintedFrames, before);
  assert.equal(h.engine.getState().ready, false);
});

/** A small real scene makes camera/surface tests independent of launch geometry. */
function surfaceFixture(cameraConfig = {}) {
  const scene = new THREE.Scene();
  const group = new THREE.Group();
  const object = new THREE.Mesh(new THREE.PlaneGeometry(4, 2), new THREE.MeshBasicMaterial({ color: '#fff0be' }));
  scene.add(group); group.add(object);
  const record = { disposed: 0, progress: 0, initialPalette: null };
  const world = {
    scene, targets: {}, hotspots: [],
    cameraConfig: { target: [0, 0, 0], yaw: 0, polar: Math.PI / 2, zoom: 1, viewHeight: 10, minWidth: 10, maxPolar: 1.5, ...cameraConfig },
    views: { board: { target: [0, 0, 0], yaw: 0, polar: Math.PI / 2, frame: [4.5, 2.5] } },
    surfaces: [{ id: 'board', object, width: 4, height: 2 }],
    update(dt, time, state) { record.progress = state.launchProgress; record.context = state; },
    setPalette(palette) { scene.background = new THREE.Color(palette.background); },
    dispose() { record.disposed++; object.geometry.dispose(); object.material.dispose(); scene.clear(); },
  };
  return { world, object, group, record, factory({ palette }) { record.initialPalette = palette; world.setPalette(palette); return world; } };
}

test('a supplied scene fits named views on desktop/mobile and resets its own camera configuration', context => {
  const fixture = surfaceFixture({ target: [1, 0.5, 0], yaw: 0.35, polar: 1.2, zoom: 0.8, horizontalShift: 0.07, verticalShift: 0.04 });
  const h = createHarness(context, { worldFactory: fixture.factory, reducedMotion: true, width: 1440, height: 900 });
  h.step();
  const initialCorners = h.surfaces[0].corners;
  assert.equal(fixture.record.initialPalette.background, DEFAULT_PALETTE.background);
  h.engine.focus('board'); h.step();
  const checkFits = (width, height) => {
    assert.equal(h.surfaces[0].visible, true);
    for (const point of h.surfaces[0].corners) {
      assert.ok(point.x >= Math.min(40, width * 0.1) && point.x <= width - Math.min(40, width * 0.1));
      assert.ok(point.y >= 120 && point.y <= height - 130);
    }
  };
  checkFits(1440, 900);
  const front = h.surfaces[0].corners;
  assert.ok(Math.abs(front[0].y - front[1].y) < 1e-8 && Math.abs(front[0].x - front[3].x) < 1e-8, 'A named head-on view may exceed manual polar limits.');
  h.resize(390, 844); h.step(); checkFits(390, 844);
  assert.equal(h.pendingFrames, 0);
  h.resize(1440, 900); h.engine.resetView(); h.step();
  assert.deepEqual(h.surfaces[0].corners, initialCorners);
  h.engine.destroy();
  assert.equal(fixture.record.disposed, 1);
});

test('surface corners follow nested world transforms in TL/TR/BR/BL order, including subpixel movement', context => {
  const fixture = surfaceFixture();
  fixture.group.position.set(1, 1, 0);
  fixture.group.scale.set(2, 0.5, 1);
  const h = createHarness(context, { worldFactory: fixture.factory, reducedMotion: true, width: 1000, height: 800 });
  h.step();
  const surface = h.surfaces[0];
  assert.equal(surface.visible, true);
  assert.ok(Number.isFinite(surface.depth));
  const expected = [[260, 280], [900, 280], [900, 360], [260, 360]];
  surface.corners.forEach((point, index) => {
    assert.ok(Math.abs(point.x - expected[index][0]) < 1e-8);
    assert.ok(Math.abs(point.y - expected[index][1]) < 1e-8);
  });
  const emissions = h.surfaceFrames.length;
  fixture.group.position.x += 0.001;
  h.engine.resize(); h.step();
  assert.equal(h.surfaceFrames.length, emissions + 1);
  assert.ok(Math.abs(h.surfaces[0].corners[0].x - surface.corners[0].x - 0.08) < 1e-8, 'DOM projections must retain movements smaller than a pixel.');
});

test('back-facing, hidden, tiny, offscreen, or invalid surfaces never become visible DOM overlays', context => {
  const fixture = surfaceFixture();
  const h = createHarness(context, { worldFactory: fixture.factory, reducedMotion: true });
  h.step(); assert.equal(h.surfaces[0].visible, true);
  for (const mutate of [
    () => { fixture.object.rotation.y = Math.PI; },
    () => { fixture.object.rotation.y = 0; fixture.group.visible = false; },
    () => { fixture.group.visible = true; fixture.group.scale.setScalar(0.001); },
    () => { fixture.group.scale.setScalar(1); fixture.group.position.x = 1000; },
    () => { fixture.group.position.x = 0; fixture.world.surfaces[0].width = NaN; },
  ]) {
    mutate(); h.engine.resize(); h.step();
    assert.equal(h.surfaces[0].visible, false);
    assert.ok(h.surfaces[0].corners.every(point => Number.isFinite(point.x) && Number.isFinite(point.y)));
    assert.equal(h.pendingFrames, 0);
  }
});

test('explicit entry zoom overrides named-view fit and normal manual limits', context => {
  const fixture = surfaceFixture({ maxZoom: 1.5 });
  const h = createHarness(context, { worldFactory: fixture.factory, reducedMotion: true, width: 1000, height: 800 });
  h.step();
  const initialWidth = h.surfaces[0].corners[1].x - h.surfaces[0].corners[0].x;
  h.engine.focus('board', { zoom: 2.4 }); h.step();
  const pushedWidth = h.surfaces[0].corners[1].x - h.surfaces[0].corners[0].x;
  assert.ok(Math.abs(pushedWidth / initialWidth - 2.4) < 1e-8);
  h.engine.resetView(); h.step();
  assert.ok(Math.abs((h.surfaces[0].corners[1].x - h.surfaces[0].corners[0].x) - initialWidth) < 1e-8);
});

test('a locked named view clears captured gestures and blocks canvas input until reset', context => {
  const fixture = surfaceFixture({ polar: 1.3 });
  fixture.world.views.board.lockControls = true;
  fixture.world.hotspots.push({ id: 'board', label: 'Board', position: new THREE.Vector3() });
  fixture.world.targets.board = new THREE.Vector3();
  fixture.object.userData.hotspot = 'board';
  const selections = [], hovers = [];
  const h = createHarness(context, {
    worldFactory: fixture.factory, reducedMotion: true, width: 1000, height: 800,
    onSelect: id => selections.push(id), onHover: value => hovers.push(value),
  });
  h.step();
  h.pointer('pointerdown', { pointerId: 7 });
  assert.equal(h.capturedPointers.size, 1);
  h.engine.focus('board');
  assert.equal(h.engine.getState().controlsLocked, true);
  assert.equal(h.engine.getState().viewSettled, false);
  assert.equal(h.capturedPointers.size, 0, 'Entering a reading view releases any old pointer capture.');
  h.step();
  const lockedCorners = h.surfaces[0].corners;
  h.pointer('pointermove', { pointerId: 7, clientX: 600 });
  h.pointer('pointerup', { pointerId: 7 });
  h.pointer('pointermove');
  h.pointer('pointerdown'); h.pointer('pointerup');
  h.pointer('pointerdown');
  h.pointer('pointermove', { clientX: 700, clientY: 600 });
  h.pointer('pointerup', { clientX: 700, clientY: 600 });
  h.pointer('pointerdown', { pointerId: 1, clientX: 300 });
  h.pointer('pointerdown', { pointerId: 2, clientX: 700 });
  h.pointer('pointermove', { pointerId: 2, clientX: 500 });
  h.pointer('pointerup', { pointerId: 1, clientX: 300 });
  h.pointer('pointerup', { pointerId: 2, clientX: 500 });
  for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '-', 'r', 'R']) h.key(key);
  h.wheel(160); h.wheel(-160); h.step();
  assert.deepEqual(h.surfaces[0].corners, lockedCorners);
  assert.equal(h.engine.getState().focused, 'board', 'Canvas R must not bypass the page-owned exit action.');
  assert.equal(h.engine.getState().viewSettled, true);
  assert.equal(h.capturedPointers.size, 0);
  assert.deepEqual(selections, [], 'The models behind the reading view must not receive raycast selections.');
  assert.ok(hovers.every(value => value === null));

  h.engine.resetView();
  assert.equal(h.engine.getState().controlsLocked, false);
  assert.equal(h.engine.getState().viewSettled, false);
  h.step();
  h.pointer('pointerdown'); h.pointer('pointerup');
  assert.deepEqual(selections, ['board'], 'Picking resumes after leaving the locked view.');
  const homeCorners = h.surfaces[0].corners;
  h.key('ArrowLeft'); h.wheel(160); h.step();
  assert.notDeepEqual(h.surfaces[0].corners, homeCorners, 'Camera gestures resume after reset.');
});

test('named-view settling is published once after rendering and resets for resize, gestures, and home', context => {
  const fixture = surfaceFixture({ yaw: 0.4, polar: 1.2 });
  const h = createHarness(context, { worldFactory: fixture.factory, width: 1000, height: 800 });
  h.step();
  const paintedAtFocus = h.paintedFrames;
  h.engine.focus('board');
  assert.equal(h.engine.getState().viewSettled, false);
  h.step();
  assert.equal(h.engine.getState().viewSettled, false, 'A smoothing camera is not ready after its first approach frame.');
  assert.equal(fixture.record.context.focused, 'board');
  assert.equal(fixture.record.context.viewSettled, false);
  h.frames(40);
  assert.equal(h.engine.getState().controlsLocked, false);
  assert.equal(h.engine.getState().viewSettled, true);
  assert.equal(fixture.record.context.viewSettled, true);
  const settledStates = h.stateFrames.filter(entry => entry.state.viewSettled);
  assert.equal(settledStates.length, 1, 'Arrival emits one state update, not one per animation frame.');
  assert.ok(settledStates[0].paintedFrames > paintedAtFocus);
  assert.equal(h.pendingFrames, 0);

  const framedCorners = h.surfaces[0].corners;
  h.key('ArrowLeft');
  assert.equal(h.engine.getState().viewSettled, false);
  h.frames(40);
  assert.equal(h.engine.getState().viewSettled, true);
  assert.notDeepEqual(h.surfaces[0].corners, framedCorners, 'Unlocked classroom views retain manual orbiting.');
  h.resize(390, 844);
  assert.equal(h.engine.getState().viewSettled, false);
  h.frames(40);
  assert.equal(h.engine.getState().viewSettled, true);
  h.engine.resetView(); h.frames(40);
  assert.equal(h.engine.getState().viewSettled, false);
  assert.equal(fixture.record.context.focused, null);
  assert.equal(fixture.record.context.viewSettled, false);
});

test('a close named-view distance clears foreground depth, waits for arrival, and restores on exit', context => {
  const fixture = surfaceFixture();
  fixture.world.views.board.distance = 1;
  fixture.world.views.board.lockControls = true;
  fixture.world.targets.room = new THREE.Vector3();
  const foreground = new THREE.Object3D();
  foreground.position.z = 6;
  fixture.world.scene.add(foreground);
  fixture.world.surfaces.push({ id: 'foreground', object: foreground, width: 2, height: 1 });
  const h = createHarness(context, { worldFactory: fixture.factory, width: 1000, height: 800 });
  // Convert the center plane's NDC depth using the real camera's clip planes.
  const distanceToBoard = () => (h.surfaces[0].depth + 1) * (160 - 0.1) / 2 + 0.1;
  h.step();
  const initialDistance = distanceToBoard();
  const initialCorners = h.surfaces[0].corners;
  assert.equal(h.surfaces[1].visible, true);
  h.engine.focus('board', { zoom: 1 }); h.step();
  assert.equal(h.engine.getState().viewSettled, false, 'Distance alone must keep an approaching view unsettled.');
  assert.ok(distanceToBoard() > 1 && distanceToBoard() < initialDistance);
  h.frames(40);
  assert.ok(Math.abs(distanceToBoard() - 1) < 0.0001);
  assert.equal(h.engine.getState().viewSettled, true);
  assert.equal(h.surfaces[1].visible, false, 'Foreground geometry behind the close camera cannot cover its reading surface.');
  assert.ok(Math.abs((h.surfaces[0].corners[1].x - h.surfaces[0].corners[0].x) - (initialCorners[1].x - initialCorners[0].x)) < 1e-8, 'Orthographic scale is independent of camera distance.');
  h.engine.focus('room'); h.frames(40);
  assert.equal(h.engine.getState().controlsLocked, false);
  assert.equal(h.engine.getState().viewSettled, false);
  assert.ok(Math.abs(distanceToBoard() - initialDistance) < 0.0001, 'An ordinary station restores the normal viewing distance.');
  assert.equal(h.surfaces[1].visible, true);
  h.engine.focus('board', { zoom: 1 }); h.frames(40);
  h.engine.resetView(); h.frames(40);
  assert.ok(Math.abs(distanceToBoard() - initialDistance) < 0.0001);

  h.engine.setQuality('still');
  for (const invalid of [NaN, Infinity, -1, 0]) {
    fixture.world.views.board.distance = invalid;
    h.engine.focus('board', { zoom: 1 }); h.step();
    assert.ok(Math.abs(distanceToBoard() - initialDistance) < 0.0001, 'Invalid distances safely retain the normal viewing distance.');
  }
  for (const [requested, expected] of [[0.001, 0.2], [1e9, 120]]) {
    fixture.world.views.board.distance = requested;
    h.engine.focus('board', { zoom: 1 }); h.step();
    assert.ok(Math.abs(distanceToBoard() - expected) < 1e-8);
    assert.equal(h.surfaces[0].visible, true, 'Extreme finite distances stay within the camera clip range.');
  }
});

for (const mode of ['still', 'reduced motion']) {
  test(`${mode} settles a locked view after one rendered frame without an idle loop`, context => {
    const fixture = surfaceFixture({ yaw: 0.4, polar: 1.2 });
    fixture.world.views.board.lockControls = true;
    const h = createHarness(context, { worldFactory: fixture.factory, reducedMotion: mode === 'reduced motion' });
    if (mode === 'still') h.engine.setQuality('still');
    h.step();
    const before = h.paintedFrames;
    h.engine.focus('board');
    assert.equal(h.engine.getState().viewSettled, false);
    h.step();
    assert.equal(h.engine.getState().viewSettled, true);
    assert.equal(fixture.record.context.viewSettled, true);
    assert.equal(fixture.record.context.focused, 'board');
    assert.ok(h.stateFrames.at(-1).paintedFrames > before);
    assert.equal(h.pendingFrames, 0);
    h.resize(390, 844);
    assert.equal(h.engine.getState().viewSettled, false);
    h.step();
    assert.equal(h.engine.getState().viewSettled, true);
    assert.equal(h.pendingFrames, 0);
  });
}

for (const minZoom of [undefined, 0.9]) {
  test(`${minZoom ? 'scene-specific' : 'default'} zoom-out limit applies to wheel, pinch, and keyboard input`, context => {
    const fixture = surfaceFixture({ maxPolar: Math.PI / 2, ...(minZoom ? { minZoom } : {}) });
    const h = createHarness(context, { worldFactory: fixture.factory, reducedMotion: true, width: 1000, height: 800 });
    h.step();
    const screenWidth = () => h.surfaces[0].corners[1].x - h.surfaces[0].corners[0].x;
    const initialWidth = screenWidth();
    const zoomOut = [
      () => { for (let i = 0; i < 20; i++) h.wheel(160); },
      () => { for (let i = 0; i < 20; i++) h.key('-'); },
      () => {
        h.pointer('pointerdown', { pointerId: 1, clientX: 300 });
        h.pointer('pointerdown', { pointerId: 2, clientX: 700 });
        h.pointer('pointermove', { pointerId: 2, clientX: 500 });
        h.pointer('pointerup', { pointerId: 1, clientX: 300 });
        h.pointer('pointerup', { pointerId: 2, clientX: 500 });
      },
    ];
    for (const input of zoomOut) {
      h.engine.resetView(); h.step();
      input(); h.step();
      assert.ok(Math.abs(screenWidth() / initialWidth - (minZoom ?? 0.86)) < 1e-8);
      h.key('+'); h.step();
      assert.ok(screenWidth() / initialWidth > (minZoom ?? 0.86), 'Zooming back in remains available at the boundary.');
    }
    h.engine.focus('board', { zoom: 0.5 }); h.step();
    assert.ok(Math.abs(screenWidth() / initialWidth - 0.5) < 1e-8, 'An intentional named-view fit may extend outside the manual limits.');
  });
}

test('animated completion fires once after the lifted pose and can safely replace the scene', context => {
  const fixture = surfaceFixture();
  let completions = 0, h;
  h = createHarness(context, { worldFactory: fixture.factory, onLaunchComplete(state) {
    completions++;
    assert.equal(state.launchPhase, 'complete');
    assert.equal(fixture.record.progress, 1, 'Completion must run after the scene receives its lifted pose.');
    h.engine.destroy();
  } });
  h.step(); h.engine.launch(); h.frames(75);
  assert.equal(completions, 1);
  assert.equal(fixture.record.disposed, 1);
  assert.equal(h.pendingFrames, 0);
});

test('stationary completion fires before reset and cancellation prevents scene travel', context => {
  const fixture = surfaceFixture();
  let completions = 0;
  const h = createHarness(context, { worldFactory: fixture.factory, reducedMotion: true, onLaunchComplete(state) {
    completions++;
    assert.equal(state.launchPhase, 'complete');
    assert.ok(fixture.record.progress > 0 && fixture.record.progress < 1, 'Reduced motion keeps a stationary ignition pose until completion.');
  } });
  h.step(); h.engine.launch(); h.step(); h.step(1300);
  assert.equal(completions, 1);
  assert.equal(h.engine.getState().launchPhase, 'ready');
  h.engine.launch(); h.step(); h.engine.resetView(); h.step(1300);
  assert.equal(completions, 1);
  h.engine.launch(); h.step(); h.engine.destroy(); h.step(1300);
  assert.equal(completions, 1);
});
