import * as THREE from 'three';
import { createWorld, DEFAULT_PALETTE } from './world.js';
import { createSoftwareRenderer } from './software-renderer.js';
import { createMaterialShimmer, createPostprocess } from './postprocess.js';

const QUALITY_VALUES = new Set(['auto', 'low', 'high', 'still']);
const HOME = Object.freeze({ yaw: Math.atan2(17, 20), polar: Math.acos(11 / Math.hypot(17, 11, 20)), zoom: 1 });
const CAMERA_DISTANCE = Math.hypot(17, 11, 20);
const noop = () => {};

/**
 * Own rendering, camera gestures, picking, and animation timing. The world owns
 * geometry; the page owns navigation and content. Every capability is also an
 * explicit method so semantic HTML buttons can provide the same interactions.
 */
export function createExperience({
  canvas: suppliedCanvas,
  container,
  palettes = { dusk: DEFAULT_PALETTE },
  initialPalette,
  worldFactory = createWorld,
  onHover = noop,
  onSelect = noop,
  onState = noop,
  onProject = noop,
  onSurfaces = noop,
  onLaunchComplete = noop,
} = {}) {
  if (!suppliedCanvas || !container) throw new Error('The launch world needs a canvas and its container.');
  const paletteNames = Object.keys(palettes);
  let paletteName = palettes[initialPalette] ? initialPalette : paletteNames[0];
  let palette = { ...DEFAULT_PALETTE, ...palettes[paletteName] };
  // Scene modules are supplied by the page after its lazy import. The engine
  // never imports classroom/gallery content or knows how their objects are built.
  const world = worldFactory({ palette });
  const config = world.cameraConfig || {};
  const hasCustomCamera = Boolean(world.cameraConfig);
  const finite = (value, fallback) => Number.isFinite(value) ? value : fallback;
  const positive = (value, fallback) => Number.isFinite(value) && value > 0 ? value : fallback;
  const homePose = {
    yaw: finite(config.yaw, HOME.yaw),
    polar: THREE.MathUtils.clamp(finite(config.polar, HOME.polar), 0.001, Math.PI - 0.001),
    zoom: positive(config.zoom, HOME.zoom),
    distance: CAMERA_DISTANCE,
  };
  const limits = {
    minYaw: finite(config.minYaw, homePose.yaw - 1.4), maxYaw: finite(config.maxYaw, homePose.yaw + 1.4),
    minPolar: finite(config.minPolar, 0.65), maxPolar: finite(config.maxPolar, 1.35),
    minZoom: positive(config.minZoom, 0.86), maxZoom: positive(config.maxZoom, 1.85),
  };
  const shimmer = createMaterialShimmer(world.scene);
  const camera = new THREE.OrthographicCamera(-9, 9, 9, -9, 0.1, 160);
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const hoverPoint = new THREE.Vector2(-2, -2);
  const projected = new THREE.Vector3();
  const surfaceNormal = new THREE.Vector3();
  const cameraDirection = new THREE.Vector3();
  const surfaceNormalMatrix = new THREE.Matrix3();
  const homeTarget = readTarget(config.target, new THREE.Vector3(0, 2.15, 0));
  const target = homeTarget.clone();
  const destination = homeTarget.clone();
  const cameraPose = { ...homePose };
  const desiredPose = { ...homePose };
  const pointers = new Map();
  const cleanups = [];

  let canvas = suppliedCanvas;
  let renderer;
  let postprocess;
  let rendererType = 'software';
  let pendingGpuFailure = null;
  let fallbackReason = null;
  let quality = 'auto';
  let autoThrottled = false;
  let reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false;
  let width = 1;
  let height = 1;
  let pixelRatio = 1;
  let panelOpen = false;
  let hovered = null;
  let highlighted = null;
  let focused = null;
  let activeView = null;
  let viewSettled = false;
  let viewRevision = 0;
  let explicitFocusZoom = null;
  let hoverCoordinates = { x: 0, y: 0 };
  let drag = null;
  let dirty = true;
  let visible = true;
  let destroyed = false;
  let ready = false;
  let frame = 0;
  let lastFrameTime = 0;
  let sceneTime = 0;
  let settleUntil = 0;
  let lastProjection = [];
  let renderAverage = 0;
  let sampledFrames = 0;
  let launchElapsed = null;
  let launchProgress = 0;
  let launchPhase = 'ready';
  let launchCompleted = false;
  let launchStatePending = false;
  let reducedLaunchTimeout = 0;

  /** Scene factories may use arrays for camera data and vectors for targets. */
  function readTarget(value, fallback) {
    const coordinates = value?.isVector3 ? value.toArray() : value;
    return Array.isArray(coordinates) && coordinates.length >= 3 && coordinates.slice(0, 3).every(Number.isFinite)
      ? new THREE.Vector3(...coordinates.slice(0, 3)) : fallback.clone();
  }

  /** Auto stays conservative on touch devices, low-memory devices, and save-data. */
  function effectiveQuality() {
    if (quality === 'still') return 'still';
    if (rendererType === 'software') return 'software';
    if (quality !== 'auto') return quality;
    const smallDevice = width < 760 || (navigator.deviceMemory && navigator.deviceMemory <= 4);
    return smallDevice || navigator.connection?.saveData || autoThrottled ? 'low' : 'balanced';
  }

  function motionEnabled() { return !reducedMotion && quality !== 'still'; }
  function controlsLocked() { return Boolean(activeView && world.views?.[activeView]?.lockControls); }
  function activeHotspot() { return highlighted || hovered || (panelOpen ? focused : null); }
  function isPaused() { return !visible || document.hidden; }

  function getState() {
    return {
      renderer: rendererType,
      fallbackReason,
      quality,
      effectiveQuality: effectiveQuality(),
      palette: paletteName,
      reducedMotion,
      motion: motionEnabled(),
      launching: launchElapsed !== null,
      launchPhase,
      ready,
      paused: isPaused(),
      focused,
      controlsLocked: controlsLocked(),
      viewSettled,
      postprocessing: rendererType === 'webgl' && ['high', 'balanced'].includes(effectiveQuality()),
    };
  }

  function emitState() { if (!destroyed) onState(getState()); }

  /** A view is ready only after its new camera/projection has actually rendered. */
  function markViewPending(notify = false) {
    const changed = viewSettled;
    viewSettled = false;
    viewRevision++;
    if (notify && changed) emitState();
  }

  /** Canvas2D is selected before drawing if no WebGL2 context can be created. */
  function createRenderer() {
    let context = null;
    try {
      context = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'low-power', stencil: false });
      if (context) {
        renderer = new THREE.WebGLRenderer({ canvas, context, alpha: false, antialias: true, powerPreference: 'low-power' });
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.NoToneMapping;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFShadowMap;
        // Three reports link/compile failures without throwing. Mark the failure
        // here; disposing a renderer from inside its own compilation is unsafe.
        renderer.debug.onShaderError = () => { pendingGpuFailure ||= 'shader'; };
        rendererType = 'webgl';
        postprocess = createPostprocess(renderer);
        canvas.addEventListener('webglcontextlost', handleContextLoss, false);
      }
    } catch (error) {
      // A failed GPU allocation still leaves a complete, navigable geometry scene.
      renderer?.dispose();
      renderer = null;
      fallbackReason = 'initialization';
      if (context) replaceCanvas();
    }
    if (!renderer) {
      renderer = createSoftwareRenderer(canvas);
      rendererType = 'software';
      fallbackReason ||= 'unavailable';
    }
    canvas.style.touchAction = 'none';
    container.dataset.renderer = rendererType;
  }

  function replaceCanvas() {
    const hadFocus = document.activeElement === canvas;
    const replacement = canvas.cloneNode(false);
    canvas.removeEventListener('webglcontextlost', handleContextLoss, false);
    canvas.replaceWith(replacement);
    canvas = replacement;
    canvas.style.touchAction = 'none';
    if (hadFocus) canvas.focus({ preventScroll: true });
  }

  /** Defer driver recovery until outside Three's rendering/compilation callbacks. */
  function handleContextLoss(event) {
    event.preventDefault();
    if (destroyed || rendererType !== 'webgl') return;
    pendingGpuFailure = 'context-loss';
    invalidate();
  }

  /**
   * Missing, lost, or broken GPU rendering must retain the interactive geometry.
   * A fresh canvas is required because a WebGL canvas cannot become a 2D canvas.
   * Scene/camera state and container listeners survive this one-way transition.
   */
  function switchToSoftware(reason) {
    if (rendererType !== 'webgl') return;
    // A failed driver may reject disposal too; it must not prevent recovery.
    try { postprocess?.dispose(); } catch { /* The independent 2D surface can proceed. */ }
    try { renderer.dispose(); } catch { /* The old GPU canvas is removed below. */ }
    postprocess = null;
    replaceCanvas();
    renderer = createSoftwareRenderer(canvas);
    rendererType = 'software';
    fallbackReason = reason;
    pendingGpuFailure = null;
    container.dataset.renderer = rendererType;
    configureResolution();
    updateProjectionMatrix();
    lastProjection = [];
    emitState();
  }

  /** Budget actual pixels as well as DPR; large displays must not allocate freely. */
  function configureResolution() {
    if (!renderer) return;
    const mode = effectiveQuality();
    const budget = mode === 'high' ? 2100000 : mode === 'balanced' ? 1500000 : mode === 'software' ? 1000000 : 900000;
    const cap = mode === 'high' ? 1.5 : mode === 'balanced' ? 1.15 : 1;
    pixelRatio = Math.min(window.devicePixelRatio || 1, cap, Math.sqrt(budget / (width * height)));
    if (rendererType === 'webgl') {
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
      renderer.shadowMap.enabled = ['high', 'balanced'].includes(mode);
      postprocess.setSize(Math.round(width * pixelRatio), Math.round(height * pixelRatio));
    } else renderer.setSize(width, height, pixelRatio);
  }

  function baseViewHeight() {
    const aspect = width / height;
    const mobile = width < 760;
    const minWidth = positive(config.minWidth, hasCustomCamera ? 15.2 : mobile ? 13.4 : 15.2);
    return Math.max(positive(config.viewHeight, 17.5), minWidth / aspect);
  }

  /** Fit a named view between navigation and bottom controls, even on a phone. */
  function viewFrame() {
    const view = activeView && world.views?.[activeView];
    return Array.isArray(view?.frame) && view.frame.length >= 2 && view.frame.slice(0, 2).every(value => Number.isFinite(value) && value > 0)
      ? view.frame : null;
  }

  function safeMargins() {
    return { top: Math.min(120, height * 0.24), bottom: Math.min(130, height * 0.26), side: Math.min(40, width * 0.1) };
  }

  function focusedZoom(view) {
    if (explicitFocusZoom !== null) return explicitFocusZoom;
    const frameSize = viewFrame();
    if (frameSize) {
      const margins = safeMargins();
      const pixelsPerUnit = height / baseViewHeight();
      return Math.min((width - margins.side * 2) / (frameSize[0] * pixelsPerUnit), (height - margins.top - margins.bottom) / (frameSize[1] * pixelsPerUnit)) * 0.96;
    }
    return positive(view?.zoom, homePose.zoom);
  }

  function updateProjectionMatrix() {
    const aspect = width / height;
    const viewHeight = baseViewHeight();
    camera.left = -viewHeight * aspect * 0.5;
    camera.right = viewHeight * aspect * 0.5;
    camera.top = viewHeight * 0.5;
    camera.bottom = -viewHeight * 0.5;
    // Reserve quiet space for the title; an open desktop panel moves the model left.
    let horizontalShift = finite(config.horizontalShift, hasCustomCamera ? 0 : width >= 850 ? (panelOpen ? -0.14 : 0.075) : 0);
    let verticalShift = finite(config.verticalShift, hasCustomCamera ? 0 : width < 760 ? 0.07 : 0);
    if (viewFrame()) {
      const margins = safeMargins();
      horizontalShift = 0;
      verticalShift = (margins.top - margins.bottom) / (height * 2);
    }
    // Positive fractions move the model right/down; camera-window offsets invert.
    camera.setViewOffset(width, height, -width * horizontalShift, -height * verticalShift, width, height);
    camera.zoom = cameraPose.zoom;
    camera.updateProjectionMatrix();
  }

  function resize() {
    if (destroyed) return;
    markViewPending();
    const box = container.getBoundingClientRect();
    width = Math.max(1, Math.round(box.width));
    height = Math.max(1, Math.round(box.height));
    if (activeView) desiredPose.zoom = focusedZoom(world.views[activeView]);
    configureResolution();
    updateProjectionMatrix();
    lastProjection = [];
    invalidate();
    emitState();
  }

  /** Camera smoothing stops completely once the requested pose has been reached. */
  function updateCamera(dt) {
    const blend = motionEnabled() ? 1 - Math.exp(-dt * 11) : 1;
    target.lerp(destination, blend);
    for (const key of ['yaw', 'polar', 'zoom', 'distance']) cameraPose[key] += (desiredPose[key] - cameraPose[key]) * blend;
    const sinPolar = Math.sin(cameraPose.polar);
    camera.position.set(
      target.x + cameraPose.distance * sinPolar * Math.sin(cameraPose.yaw),
      target.y + cameraPose.distance * Math.cos(cameraPose.polar),
      target.z + cameraPose.distance * sinPolar * Math.cos(cameraPose.yaw),
    );
    camera.lookAt(target);
    camera.zoom = cameraPose.zoom;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }

  function cameraMoving() {
    return target.distanceToSquared(destination) > 0.000002
      || Math.abs(cameraPose.yaw - desiredPose.yaw) > 0.0001
      || Math.abs(cameraPose.polar - desiredPose.polar) > 0.0001
      || Math.abs(cameraPose.zoom - desiredPose.zoom) > 0.0001
      || Math.abs(cameraPose.distance - desiredPose.distance) > 0.0001;
  }

  /** Publish projected anchors only when a layout actually changes. */
  function projectHotspots() {
    const points = world.hotspots.map(station => {
      projected.copy(station.position).project(camera);
      const x = (projected.x * 0.5 + 0.5) * width;
      const y = (0.5 - projected.y * 0.5) * height;
      return { id: station.id, label: station.label, x: Math.round(x), y: Math.round(y), visible: projected.z >= -1 && projected.z <= 1 && x > 12 && x < width - 12 && y > 64 && y < height - 60 };
    });
    const changed = points.length !== lastProjection.length || points.some((point, index) => {
      const previous = lastProjection[index];
      return !previous || point.visible !== previous.visible || Math.abs(point.x - previous.x) >= 2 || Math.abs(point.y - previous.y) >= 2;
    });
    if (changed) { lastProjection = points; onProject(points); }
  }

  /**
   * DOM lessons/photos share the actual 3D plane projection. Corner order is
   * TL/TR/BR/BL in the plane's local XY coordinates, before matrixWorld transforms.
   * Emit full precision every rendered frame; rounded/throttled values visibly
   * detach a DOM surface from its frame while the camera or object is moving.
   */
  function projectSurfaces() {
    const surfaces = world.surfaces || [];
    if (!surfaces.length) { onSurfaces([]); return; }
    world.scene.updateMatrixWorld(true);
    camera.getWorldDirection(cameraDirection);
    const points = surfaces.map(surface => {
      const object = surface.object;
      const sizeValid = object?.isObject3D && Number.isFinite(surface.width) && surface.width > 0 && Number.isFinite(surface.height) && surface.height > 0;
      if (!sizeValid) return { id: surface.id, corners: [], visible: false, depth: 0 };
      const depths = [];
      const corners = [[-0.5, 0.5], [0.5, 0.5], [0.5, -0.5], [-0.5, -0.5]].map(([x, y]) => {
        projected.set(x * surface.width, y * surface.height, 0).applyMatrix4(object.matrixWorld).project(camera);
        depths.push(projected.z);
        return { x: (projected.x * 0.5 + 0.5) * width, y: (0.5 - projected.y * 0.5) * height };
      });
      const valid = corners.every(point => Number.isFinite(point.x) && Number.isFinite(point.y)) && depths.every(Number.isFinite);
      let objectVisible = true;
      for (let parent = object; parent; parent = parent.parent) if (!parent.visible) objectVisible = false;
      surfaceNormal.set(0, 0, 1).applyMatrix3(surfaceNormalMatrix.getNormalMatrix(object.matrixWorld)).normalize();
      const facing = surfaceNormal.dot(cameraDirection) < -0.015;
      const xs = corners.map(point => point.x), ys = corners.map(point => point.y);
      const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
      const area = Math.abs(corners.reduce((sum, point, index) => {
        const next = corners[(index + 1) % 4];
        return sum + point.x * next.y - next.x * point.y;
      }, 0)) * 0.5;
      const visible = valid && objectVisible && facing && depths.every(depth => depth >= -1 && depth <= 1)
        && right > 0 && left < width && bottom > 0 && top < height && right - left >= 3 && bottom - top >= 3 && area >= 16;
      return { id: surface.id, corners: valid ? corners : [], visible, depth: valid ? depths.reduce((sum, depth) => sum + depth, 0) / 4 : 0 };
    });
    onSurfaces(points);
  }

  function setHover(id, coordinates = hoverCoordinates) {
    const moved = Math.abs(coordinates.x - hoverCoordinates.x) > 2 || Math.abs(coordinates.y - hoverCoordinates.y) > 2;
    const changed = hovered !== id;
    hovered = id;
    hoverCoordinates = { ...coordinates };
    canvas.style.cursor = controlsLocked() ? 'default' : drag ? 'grabbing' : hovered ? 'pointer' : 'grab';
    if (changed || (id && moved)) {
      const hotspot = world.hotspots.find(item => item.id === id);
      onHover(hotspot ? { id, label: hotspot.label, screen: hoverCoordinates } : null);
    }
    if (changed) {
      settleUntil = performance.now() + 650;
      invalidate();
    }
  }

  /** Hit test real mesh geometry. Overlay navigation never enters the raycaster. */
  function pick(clientX, clientY) {
    const box = canvas.getBoundingClientRect();
    const x = clientX - box.left;
    const y = clientY - box.top;
    pointer.set(x / width * 2 - 1, 1 - y / height * 2);
    hoverPoint.set(x / width, 1 - y / height);
    raycaster.setFromCamera(pointer, camera);
    world.scene.updateMatrixWorld(true);
    const hits = raycaster.intersectObjects(world.scene.children, true);
    for (const hit of hits) {
      if (!hit.object.isMesh) continue;
      let object = hit.object;
      let id = null;
      let visibleObject = true;
      while (object) {
        if (!object.visible) visibleObject = false;
        if (!id && object.userData.hotspot) id = object.userData.hotspot;
        object = object.parent;
      }
      if (visibleObject && id) return { id, screen: { x, y } };
    }
    return { id: null, screen: { x, y } };
  }

  function updateLaunch(dt) {
    if (launchElapsed === null || !motionEnabled()) return;
    launchElapsed += dt;
    launchProgress = Math.min(1, launchElapsed / 4.4);
    const phase = launchProgress < 0.16 ? 'ignition' : launchProgress < 1 ? 'ascent' : 'complete';
    if (phase !== launchPhase) { launchPhase = phase; launchStatePending = true; }
    if (launchElapsed > 5.5 && launchCompleted) {
      stopLaunch();
      launchStatePending = true;
    }
  }

  /** Completion runs after the lifted pose is rendered and at most once per flight. */
  function notifyLaunchComplete() {
    if (destroyed || launchElapsed === null || launchPhase !== 'complete' || launchCompleted) return;
    launchCompleted = true;
    onLaunchComplete(getState());
  }

  function shouldContinue(now) {
    if (dirty || cameraMoving()) return true;
    if (!motionEnabled()) return false;
    return launchElapsed !== null || now < settleUntil || rendererType === 'webgl' || Boolean(activeHotspot());
  }

  function maxFPS() {
    if (rendererType === 'software') return 16;
    return effectiveQuality() === 'high' ? 45 : effectiveQuality() === 'low' ? 24 : 30;
  }

  /** A single bounded loop handles both animated GPU and event-driven CPU modes. */
  function renderFrame(now) {
    frame = 0;
    if (destroyed || isPaused()) return;
    const interval = 1000 / maxFPS();
    if (lastFrameTime && now - lastFrameTime < interval - 1) { schedule(); return; }
    const dt = lastFrameTime ? Math.min(0.08, Math.max(0.001, (now - lastFrameTime) / 1000)) : 1 / maxFPS();
    lastFrameTime = now;
    if (motionEnabled()) sceneTime += dt;
    updateLaunch(dt);
    updateCamera(dt);
    const renderedViewRevision = viewRevision;
    const settledForFrame = Boolean(activeView && !cameraMoving());
    const selected = activeHotspot();
    world.update(dt, sceneTime, { hovered: selected, launchProgress, reducedMotion: !motionEnabled(), pointer, focused, viewSettled: settledForFrame });
    shimmer.update(sceneTime, selected, palette, !motionEnabled(), dt);
    // Follow a station as the camera or rocket moves, including keyboard focus.
    const station = selected && world.hotspots.find(item => item.id === selected);
    if (station) {
      projected.copy(station.position).project(camera);
      hoverPoint.set(projected.x * 0.5 + 0.5, projected.y * 0.5 + 0.5);
    }
    const start = performance.now();
    if (rendererType === 'webgl') {
      if (!pendingGpuFailure) {
        try {
          if (['high', 'balanced'].includes(effectiveQuality())) {
            postprocess.render(world.scene, camera, { time: sceneTime, hovered: Boolean(selected), hoverPoint, palette });
          } else renderer.render(world.scene, camera);
        } catch {
          pendingGpuFailure ||= 'render';
        }
      }
      if (pendingGpuFailure) {
        switchToSoftware(pendingGpuFailure);
        // Render the same frame immediately. Software errors are deliberately
        // outside the GPU catch, so a broken fallback cannot create a retry loop.
        renderer.render(world.scene, camera);
      }
    } else renderer.render(world.scene, camera);
    renderAverage = renderAverage * 0.93 + (performance.now() - start) * 0.07;
    sampledFrames++;
    if (quality === 'auto' && rendererType === 'webgl' && !autoThrottled && sampledFrames > 70 && renderAverage > 25) {
      autoThrottled = true;
      configureResolution();
      emitState();
    }
    dirty = false;
    projectHotspots();
    if (destroyed) return;
    projectSurfaces();
    if (destroyed) return;
    const becameReady = !ready;
    ready = true;
    // Surface callbacks can navigate or resize. Do not publish a settled state
    // for a camera request that superseded the frame we have just drawn.
    const settledChanged = renderedViewRevision === viewRevision && viewSettled !== settledForFrame;
    if (settledChanged) viewSettled = settledForFrame;
    if (becameReady || settledChanged) emitState();
    if (destroyed) return;
    if (launchStatePending) { launchStatePending = false; emitState(); }
    if (destroyed) return;
    notifyLaunchComplete();
    if (shouldContinue(now)) schedule();
  }

  function schedule() {
    if (!destroyed && !frame && !isPaused()) frame = requestAnimationFrame(renderFrame);
  }

  function invalidate() { dirty = true; schedule(); }

  function clampPose() {
    desiredPose.yaw = THREE.MathUtils.clamp(desiredPose.yaw, limits.minYaw, limits.maxYaw);
    desiredPose.polar = THREE.MathUtils.clamp(desiredPose.polar, limits.minPolar, limits.maxPolar);
    desiredPose.zoom = THREE.MathUtils.clamp(desiredPose.zoom, limits.minZoom, limits.maxZoom);
  }

  function isCanvas(event) { return event.target === canvas; }

  /** Changing views must not leave a captured drag alive behind a reading view. */
  function clearCameraGesture() {
    for (const id of pointers.keys()) {
      try { container.releasePointerCapture?.(id); } catch { /* The browser may already have cancelled this pointer. */ }
    }
    pointers.clear();
    drag = null;
    canvas.style.cursor = controlsLocked() ? 'default' : hovered ? 'pointer' : 'grab';
  }

  function onPointerDown(event) {
    if (!isCanvas(event) || event.button > 0 || controlsLocked()) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!drag) drag = { x: event.clientX, y: event.clientY, moved: false, pinched: false };
    if (pointers.size > 1) drag.pinched = true;
    container.setPointerCapture?.(event.pointerId);
    canvas.focus({ preventScroll: true });
    canvas.style.cursor = 'grabbing';
  }

  function onPointerMove(event) {
    if (controlsLocked()) return;
    const previous = pointers.get(event.pointerId);
    if (previous && drag) {
      const pointsBefore = [...pointers.values()];
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size > 1) {
        const pointsAfter = [...pointers.values()];
        const before = Math.hypot(pointsBefore[0].x - pointsBefore[1].x, pointsBefore[0].y - pointsBefore[1].y);
        const after = Math.hypot(pointsAfter[0].x - pointsAfter[1].x, pointsAfter[0].y - pointsAfter[1].y);
        if (before > 8 && after > 8) desiredPose.zoom *= after / before;
        drag.moved = true;
      } else {
        const dx = event.clientX - previous.x;
        const dy = event.clientY - previous.y;
        if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 5) drag.moved = true;
        if (drag.moved) {
          desiredPose.yaw -= dx / width * Math.PI * 1.5;
          desiredPose.polar -= dy / height * 1.7;
        }
      }
      clampPose();
      markViewPending(true);
      if (drag.moved) setHover(null);
      invalidate();
      return;
    }
    if (!isCanvas(event)) { if (hovered) setHover(null); return; }
    const result = pick(event.clientX, event.clientY);
    setHover(result.id, result.screen);
    // Dish tracking needs fresh coordinates even when the hovered object is unchanged.
    if (result.id) invalidate();
  }

  function onPointerUp(event) {
    if (controlsLocked() || !pointers.has(event.pointerId)) return;
    pointers.delete(event.pointerId);
    container.releasePointerCapture?.(event.pointerId);
    if (pointers.size) return;
    const clicked = drag && !drag.moved && !drag.pinched && event.type !== 'pointercancel';
    drag = null;
    const result = pick(event.clientX, event.clientY);
    setHover(event.pointerType === 'touch' ? null : result.id, result.screen);
    if (clicked && result.id) onSelect(result.id);
    invalidate();
  }

  function onPointerLeave() { if (!drag) setHover(null); }

  function onWheel(event) {
    if (!isCanvas(event)) return;
    event.preventDefault();
    if (controlsLocked()) return;
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * height : event.deltaY;
    desiredPose.zoom *= Math.exp(-THREE.MathUtils.clamp(delta, -160, 160) * 0.0014);
    clampPose();
    markViewPending(true);
    invalidate();
  }

  /** Native focus plus these shortcuts makes direct canvas operation optional. */
  function onKeyDown(event) {
    if (!isCanvas(event) || event.altKey || event.ctrlKey || event.metaKey) return;
    if (controlsLocked()) {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-', '_', 'r', 'R'].includes(event.key)) event.preventDefault();
      return;
    }
    const amount = event.shiftKey ? 0.16 : 0.08;
    switch (event.key) {
      case 'ArrowLeft': desiredPose.yaw -= amount; break;
      case 'ArrowRight': desiredPose.yaw += amount; break;
      case 'ArrowUp': desiredPose.polar -= amount; break;
      case 'ArrowDown': desiredPose.polar += amount; break;
      case '+': case '=': desiredPose.zoom *= 1.12; break;
      case '-': case '_': desiredPose.zoom /= 1.12; break;
      case 'r': case 'R': resetView(); break;
      default: return;
    }
    event.preventDefault();
    clampPose();
    markViewPending(true);
    invalidate();
  }

  function stopLaunch() {
    window.clearTimeout(reducedLaunchTimeout);
    reducedLaunchTimeout = 0;
    launchElapsed = null;
    launchProgress = 0;
    launchPhase = 'ready';
    launchCompleted = false;
    launchStatePending = false;
  }

  /** Launch is a visual demonstration, independent of any real flight workflow. */
  function launch() {
    if (destroyed || launchElapsed !== null) return;
    launchElapsed = 0;
    launchPhase = 'ignition';
    launchCompleted = false;
    if (!motionEnabled()) {
      // Show an ignition pose, then restore it; never move the rocket across screen.
      launchProgress = 0.12;
      reducedLaunchTimeout = window.setTimeout(() => {
        if (destroyed || launchElapsed === null) return;
        launchPhase = 'complete';
        emitState();
        notifyLaunchComplete();
        if (destroyed || launchElapsed === null) return;
        stopLaunch(); invalidate(); emitState();
      }, 1200);
    }
    invalidate();
    emitState();
  }

  function setQuality(value) {
    const next = QUALITY_VALUES.has(value) ? value : 'auto';
    if (quality === next) return;
    const previouslyAnimated = motionEnabled();
    quality = next;
    if (previouslyAnimated !== motionEnabled()) stopLaunch();
    configureResolution();
    invalidate();
    emitState();
  }

  function setReducedMotion(value) {
    const previouslyAnimated = motionEnabled();
    reducedMotion = Boolean(value);
    if (previouslyAnimated !== motionEnabled()) stopLaunch();
    invalidate();
    emitState();
  }

  function setPalette(name) {
    if (!palettes[name]) return;
    paletteName = name;
    palette = { ...DEFAULT_PALETTE, ...palettes[name] };
    world.setPalette(palette);
    invalidate();
    emitState();
  }

  function focus(id, { zoom } = {}) {
    const view = Object.hasOwn(world.views || {}, id) ? world.views[id] : null;
    const point = world.targets[id];
    if (!view && !point) return;
    focused = id;
    activeView = view ? id : null;
    markViewPending();
    clearCameraGesture();
    if (controlsLocked()) { highlighted = null; setHover(null); }
    explicitFocusZoom = positive(zoom, null);
    // A close orthographic reading view changes depth without changing scale.
    // Keep its target within the clip range and restore distance on other views.
    desiredPose.distance = view
      ? THREE.MathUtils.clamp(positive(view.distance, homePose.distance), camera.near * 2, camera.far * 0.75)
      : homePose.distance;
    if (view) {
      destination.copy(readTarget(view.target, point ? readTarget(point, homeTarget) : homeTarget));
      desiredPose.yaw = finite(view.yaw, homePose.yaw);
      desiredPose.polar = THREE.MathUtils.clamp(finite(view.polar, homePose.polar), 0.001, Math.PI - 0.001);
      desiredPose.zoom = focusedZoom(view);
    } else if (hasCustomCamera) {
      destination.copy(readTarget(point, homeTarget));
      desiredPose.zoom = explicitFocusZoom ?? homePose.zoom;
    } else {
      destination.copy(homeTarget).lerp(point, 0.54);
      destination.y = THREE.MathUtils.clamp(destination.y, 1.8, 3.6);
      desiredPose.zoom = explicitFocusZoom ?? (width < 760 ? 1.08 : 1.18);
    }
    // Named views and intentional entry pushes may exceed manual orbit limits.
    updateProjectionMatrix();
    invalidate();
    emitState();
  }

  /** HTML station buttons can illuminate their matching model on keyboard focus. */
  function highlight(id) {
    highlighted = world.targets[id] || world.hotspots.some(station => station.id === id) ? id : null;
    if (highlighted) {
      const station = world.hotspots.find(item => item.id === highlighted);
      if (station) {
        projected.copy(station.position).project(camera);
        hoverPoint.set(projected.x * 0.5 + 0.5, projected.y * 0.5 + 0.5);
      }
    }
    settleUntil = performance.now() + 650;
    invalidate();
  }

  function resetView() {
    destination.copy(homeTarget);
    Object.assign(desiredPose, homePose);
    focused = null;
    activeView = null;
    markViewPending();
    clearCameraGesture();
    explicitFocusZoom = null;
    highlighted = null;
    stopLaunch();
    updateProjectionMatrix();
    invalidate();
    emitState();
  }

  function setPanelOpen(value) {
    panelOpen = Boolean(value);
    updateProjectionMatrix();
    lastProjection = [];
    invalidate();
  }

  function onVisibilityChange() {
    lastFrameTime = 0;
    if (isPaused()) { cancelAnimationFrame(frame); frame = 0; }
    else invalidate();
    emitState();
  }

  function listen(element, type, listener, options) {
    element.addEventListener(type, listener, options);
    cleanups.push(() => element.removeEventListener(type, listener, options));
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancelAnimationFrame(frame);
    window.clearTimeout(reducedLaunchTimeout);
    cleanups.forEach(cleanup => cleanup());
    canvas.removeEventListener('webglcontextlost', handleContextLoss, false);
    shimmer.dispose();
    postprocess?.dispose();
    renderer.dispose();
    world.dispose();
    clearCameraGesture();
  }

  createRenderer();
  listen(container, 'pointerdown', onPointerDown);
  listen(container, 'pointermove', onPointerMove);
  listen(container, 'pointerup', onPointerUp);
  listen(container, 'pointercancel', onPointerUp);
  listen(container, 'pointerleave', onPointerLeave);
  listen(container, 'wheel', onWheel, { passive: false });
  listen(container, 'keydown', onKeyDown);
  listen(document, 'visibilitychange', onVisibilityChange);
  if ('ResizeObserver' in window) {
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    cleanups.push(() => observer.disconnect());
  } else listen(window, 'resize', resize);
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      visible = entries[0]?.isIntersecting !== false;
      onVisibilityChange();
    }, { threshold: 0.01 });
    observer.observe(container);
    cleanups.push(() => observer.disconnect());
  }
  resize();
  return { setQuality, setReducedMotion, setPalette, focus, highlight, setHovered: highlight, launch, resetView, setPanelOpen, resize, destroy, getState };
}
