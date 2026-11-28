import { initializeGallery } from './gallery.js';

const config = JSON.parse(document.querySelector('#site-config').textContent);
const root = document.documentElement;
const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const pageBySlug = new Map(config.pages.map(page => [page.slug, page]));
const palettes = Object.fromEntries(config.experience.palettes.map(palette => [palette.id, palette]));
const systemMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const qualityValues = new Set(['auto', 'low', 'high', 'still']);
const storageKey = 'unc-rocketry-world-v3';
const host = $('[data-scene-interface]');
const curtain = $('[data-scene-transition]');
const settings = $('[data-settings-dialog]');
const homeUrl = pageBySlug.get('').url;
const sceneModules = new Map();
let preferences = readPreferences();
let engine = null;
let activeUI = null;
let activeScene = null;
let activeView = null;
let activePage = config.initialPage;
let sceneGeneration = 0;
let routeController = null;
let routeBusy = false;
let launchGate = null;
let lastLaunching = false;
let stylesPromise = null;

/** Carry accessibility choices forward, while allowing v3's new purple default. */
function readPreferences() {
  let value = {};
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved) value = JSON.parse(saved) || {};
    else {
      const old = JSON.parse(localStorage.getItem('unc-rocketry-world-v2') || '{}') || {};
      value = { quality: old.quality, reduceMotion: old.reduceMotion };
    }
  } catch { /* Storage is optional in restricted browsers. */ }
  return {
    palette: palettes[value.palette] ? value.palette : config.experience.defaultPalette,
    quality: qualityValues.has(value.quality) ? value.quality : 'auto',
    reduceMotion: value.reduceMotion === true,
  };
}

function savePreferences() {
  try { localStorage.setItem(storageKey, JSON.stringify(preferences)); } catch { /* Visit-local settings still work. */ }
}
function announce(message) { $('[data-announcement]').textContent = message; }
function motionReduced() { return preferences.reduceMotion || systemMotion.matches || preferences.quality === 'still'; }

/** Recolor both the live world and semantic controls without rebuilding geometry. */
function setPalette(id, persist = true) {
  const palette = palettes[id];
  if (!palette) return;
  preferences.palette = id;
  root.dataset.palette = id;
  for (const key of ['background', 'ground', 'ink', 'accent', 'secondary', 'glow']) root.style.setProperty(`--scene-${key}`, palette[key]);
  $('meta[name="theme-color"]').content = palette.background;
  $('[data-palette-label]').textContent = palette.label;
  $$('[data-palette-choice]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.paletteChoice === id)));
  engine?.setPalette(id);
  if (persist) savePreferences();
}

/** The system preference is a floor, shared by transitions and every scene. */
function applyMotion() {
  const reduced = preferences.reduceMotion || systemMotion.matches;
  root.dataset.motion = motionReduced() ? 'reduced' : 'full';
  $('[data-reduced-motion]').checked = reduced;
  $('[data-reduced-motion]').disabled = systemMotion.matches;
  engine?.setReducedMotion(reduced);
}

/** Resolve short cinematic delays immediately if another navigation supersedes them. */
function delay(milliseconds, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const finish = () => { signal.removeEventListener('abort', cancel); resolve(); };
    const timer = setTimeout(finish, milliseconds);
    const cancel = () => { clearTimeout(timer); reject(signal.reason); };
    signal.addEventListener('abort', cancel, { once: true });
  });
}

/** Interior styles and modules are requested only after an interior route is chosen. */
function loadSceneStyles() {
  if (stylesPromise) return stylesPromise;
  stylesPromise = new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = config.sceneStyles;
    link.onload = resolve;
    link.onerror = () => {
      link.remove();
      stylesPromise = null;
      reject(new Error('The scene stylesheet could not be loaded.'));
    };
    document.head.append(link);
  });
  return stylesPromise;
}

function loadScene(kind) {
  if (sceneModules.has(kind)) return sceneModules.get(kind);
  let promise;
  if (kind === 'classroom') {
    promise = Promise.all([
      import('./experience.js'), import('./scenes/classroom.js'), import('./classroom-ui.js'), loadSceneStyles(),
    ]).then(([renderer, world, ui]) => ({
      createExperience: renderer.createExperience,
      worldFactory: options => world.createClassroom({ ...options, lessons: config.classroom.lessons }),
      createUI: ui.createClassroomUI,
    }));
  } else {
    promise = import('./experience.js').then(renderer => ({ createExperience: renderer.createExperience }));
  }
  sceneModules.set(kind, promise);
  promise.catch(() => sceneModules.delete(kind));
  return promise;
}

/** Gallery is a camera view of the launch world's TV; only its HTML loads here. */
function loadGalleryUI() {
  if (sceneModules.has('gallery-ui')) return sceneModules.get('gallery-ui');
  const promise = Promise.all([import('./gallery-ui.js'), loadSceneStyles()])
    .then(([ui]) => ui.createGalleryUI);
  sceneModules.set('gallery-ui', promise);
  promise.catch(() => sceneModules.delete('gallery-ui'));
  return promise;
}

/** The pre-rendered panels remain the fallback if any optional scene fails. */
function renderPanels(page, forceFallback = false) {
  const showPanel = Boolean(page.slug) && ((page.scene === 'launch' && !page.view) || forceFallback);
  document.body.classList.toggle('panel-open', showPanel);
  for (const panel of $$('[data-panel]')) {
    panel.hidden = !showPanel || panel.dataset.panel !== page.slug;
    panel.classList.toggle('is-open', !panel.hidden);
  }
}

function updateRoute(page, historyMode) {
  activePage = page.slug;
  document.title = `${page.title} · ${config.name}`;
  for (const link of $$('.site-nav [data-route]')) {
    const selected = link.dataset.route === page.slug || (page.scene === 'classroom' && link.dataset.route === 'learn');
    if (selected) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (historyMode === 'push' && location.pathname !== page.url) window.history.pushState({ page: page.slug }, '', page.url);
}

function hideCurtain() {
  curtain.hidden = true;
  curtain.classList.remove('is-visible');
  document.body.classList.remove('is-traveling');
  host.inert = false;
}

async function coverScene(label, signal) {
  $('[data-transition-label]').textContent = label;
  curtain.hidden = false;
  // A separate frame permits the opacity transition even after display:none.
  await delay(motionReduced() ? 0 : 24, signal);
  curtain.classList.add('is-visible');
  await delay(motionReduced() ? 0 : 270, signal);
}

/** The renderer calls this after its final launch pose has actually been drawn. */
function finishBoarding() { launchGate?.finish(); }
function boardRocket(signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const gate = {
      finish() {
        if (launchGate !== gate) return;
        launchGate = null;
        signal.removeEventListener('abort', cancel);
        resolve();
      },
    };
    const cancel = () => {
      if (launchGate === gate) launchGate = null;
      reject(signal.reason);
    };
    launchGate = gate;
    signal.addEventListener('abort', cancel, { once: true });
    engine.launch();
  });
}

/** Discard projected content without disturbing the renderer or its camera. */
function clearSceneUI() {
  activeUI?.destroy();
  activeUI = null;
  activeView = null;
  host.replaceChildren();
  host.hidden = true;
  host.inert = false;
  delete host.dataset.focused;
  document.body.classList.remove('interior-focused');
}

/** CSS describes the visible interface; world identifies the actual renderer scene. */
function updateInterfaceMode() {
  document.body.dataset.scene = activeView || activeScene || 'launch';
  document.body.dataset.world = activeScene || 'launch';
}

/** Exactly one world owns a canvas, renderer, animation loop, and input handlers. */
function disposeScene() {
  sceneGeneration += 1;
  clearSceneUI();
  engine?.destroy();
  engine = null;
  lastLaunching = false;
  const oldCanvas = $('[data-world-canvas]');
  const canvas = oldCanvas.cloneNode(false);
  delete canvas.dataset.hovered;
  oldCanvas.replaceWith(canvas);
}

function mountScene(kind, definition) {
  disposeScene();
  activeScene = kind;
  updateInterfaceMode();
  const generation = sceneGeneration;
  const canvas = $('[data-world-canvas]');
  canvas.setAttribute('aria-label', kind === 'launch'
    ? 'Interactive rocket landscape. Drag to orbit, scroll to zoom. Arrow keys rotate; plus and minus zoom; R resets. Use the navigation to visit every station.'
    : 'Inside the rocket classroom. Select a book, desk, or blackboard to open a lesson. Drag to look around. Use the lesson buttons for keyboard access.');
  engine = definition.createExperience({
    canvas, container: $('[data-world]'), palettes, initialPalette: preferences.palette,
    ...(definition.worldFactory ? { worldFactory: definition.worldFactory } : {}),
    onSelect: id => { if (generation === sceneGeneration) selectObject(id); },
    onHover: item => {
      if (generation !== sceneGeneration) return;
      const currentCanvas = $('[data-world-canvas]');
      if (item) currentCanvas.dataset.hovered = item.id;
      else delete currentCanvas.dataset.hovered;
      $$('[data-station], [data-hotspot]').forEach(link => link.classList.toggle('is-hovered', (link.dataset.station || link.dataset.hotspot) === item?.id));
    },
    onState: state => { if (generation === sceneGeneration) updateState(state); },
    onProject: points => {
      if (generation !== sceneGeneration) return;
      if (activeUI) activeUI.projectHotspots(points);
      else if (kind === 'launch') positionLabels(points);
    },
    onSurfaces: surfaces => { if (generation === sceneGeneration) activeUI?.project(surfaces); },
    onLaunchComplete: finishBoarding,
  });
  engine.setQuality(preferences.quality);
  applyMotion();
  if (definition.createUI) {
    host.hidden = false;
    activeUI = definition.createUI({
      host, data: config.classroom,
      resources: config.resources, getEngine: () => engine, homeUrl, announce,
    });
  }
  engine.resize();
  updateState(engine.getState());
}

function focusRoute(page) {
  if (page.view === 'gallery') host.querySelector('.interior-return')?.focus({ preventScroll: true });
  else if (page.scene !== 'launch') host.querySelector('.interior-heading h2')?.focus({ preventScroll: true });
  else if (page.slug) document.getElementById(`heading-${page.slug}`)?.focus({ preventScroll: true });
  else $('.brand')?.focus({ preventScroll: true });
}

/** Open the TV in the current world; the screen powers on after the camera settles. */
async function enterLaunchView(page, signal) {
  if (page.view === 'gallery') {
    const createGalleryUI = await loadGalleryUI();
    signal.throwIfAborted();
    if (activeView !== 'gallery') {
      clearSceneUI();
      activeView = 'gallery';
      host.hidden = false;
      activeUI = createGalleryUI({
        host, data: { ...config.gallery, title: page.title, eyebrow: page.eyebrow },
        getEngine: () => engine, homeUrl, announce,
      });
    } else activeUI.reset();
    updateInterfaceMode();
    renderPanels(page);
    engine.setPanelOpen(false);
    activeUI.setReady(false);
    engine.focus('gallery');
    announce('Opening the gallery screen.');
    return;
  }
  if (activeView) {
    clearSceneUI();
    // Ordinary station focus keeps the current orbit. Restore the landscape's
    // pose first so leaving the head-on TV cannot strand that camera angle.
    engine.resetView();
  }
  updateInterfaceMode();
  host.hidden = true;
  renderPanels(page);
  engine.setPanelOpen(Boolean(page.slug));
  if (page.slug) engine.focus(page.station);
  else engine.resetView();
}

/** Change physical worlds behind a cut; launch-world views reuse their live canvas. */
async function enterRoute(page, { signal, focus, travel }) {
  const kind = page.scene;
  if (engine && activeScene === kind) {
    if (kind === 'launch') await enterLaunchView(page, signal);
    else { renderPanels(page); activeUI?.reset(); }
    signal.throwIfAborted();
    if (focus) focusRoute(page);
    return;
  }

  // Observe rejection immediately while a launch/camera move is still running.
  const prepared = loadScene(kind).then(value => ({ value }), error => ({ error }));
  renderPanels({ ...page, slug: '' });
  if (engine) {
    document.body.classList.add('is-traveling');
    host.inert = true;
    engine.setPanelOpen(false);
    if (activeScene === 'launch' && kind === 'classroom' && travel === 'launch') {
      engine.resetView();
      announce('Boarding the rocket classroom.');
      await boardRocket(signal);
    }
    await coverScene(kind === 'classroom' ? 'Welcome aboard' : 'Returning to the launch site', signal);
  }
  const result = await prepared;
  signal.throwIfAborted();
  if (result.error) throw result.error;
  mountScene(kind, result.value);
  renderPanels(page);
  if (kind === 'launch') await enterLaunchView(page, signal);
  // Allow the first geometry and DOM surface projection to draw behind the cut.
  await delay(motionReduced() ? 40 : 180, signal);
  curtain.classList.remove('is-visible');
  await delay(motionReduced() ? 0 : 270, signal);
  hideCurtain();
  if (focus) focusRoute(page);
  if (kind === 'classroom') announce('Rocket classroom. Choose a lesson.');
}

/** New navigation cancels an in-flight transition; Back and direct links stay ordinary. */
function navigate(slug, { history = 'push', focus = true, travel = '' } = {}) {
  const page = pageBySlug.get(slug);
  if (!page) return false;
  const cancelledBoarding = Boolean(launchGate);
  routeController?.abort();
  if (cancelledBoarding) engine?.resetView();
  const controller = new AbortController();
  routeController = controller;
  routeBusy = true;
  hideCurtain();
  updateRoute(page, history);
  enterRoute(page, { signal: controller.signal, focus, travel }).catch(error => {
    if (controller.signal.aborted) return;
    hideCurtain();
    // Stop any old video and partially mounted renderer before static recovery.
    disposeScene();
    activeScene = null;
    updateInterfaceMode();
    $('[data-world-interface]').hidden = true;
    $('[data-world-labels]').hidden = true;
    renderPanels(page, true);
    const loading = $('[data-loading]');
    loading.hidden = false;
    loading.classList.add('is-error');
    loading.textContent = 'This scene could not open. The page content is still available.';
    if (focus && page.slug) document.getElementById(`heading-${page.slug}`)?.focus({ preventScroll: true });
    announce('The interactive scene could not open. Use the page content or navigation.');
    console.error('Rocketry scene could not open:', error);
  }).finally(() => { if (routeController === controller) routeBusy = false; });
  return true;
}

function selectObject(id) {
  if (routeBusy) return;
  if (activeScene !== 'launch' || activeView) { activeUI?.select(id); return; }
  if (id === 'rocket') {
    navigate('', { focus: false });
    engine?.launch();
    return;
  }
  const page = config.pages.find(item => item.station === id && item.slug && item.scene !== 'classroom');
  if (page) navigate(page.slug);
}

/** Engine state updates small controls, leaving readable scene content intact. */
function updateState(state) {
  document.body.dataset.renderer = state.renderer;
  if (activeView === 'gallery') activeUI?.setReady(state.focused === 'gallery' && state.viewSettled);
  const quality = state.renderer === 'software' ? (state.quality === 'still' ? 'still' : 'low power') : (state.effectiveQuality || state.quality);
  $('[data-renderer-status]').textContent = `${state.renderer === 'webgl' ? 'WebGL' : 'Software'} · ${quality[0].toUpperCase()}${quality.slice(1)}`;
  const launch = $('[data-launch]');
  launch.disabled = state.launching;
  launch.querySelector('span').textContent = state.launching ? 'Launching' : config.experience.labels.launch;
  if (state.launching && !lastLaunching && !launchGate) announce('Liftoff.');
  // Changing to Still during departure cancels animation, but still completes travel.
  if (!state.launching && lastLaunching) {
    if (launchGate) finishBoarding();
    else if (!routeBusy) announce('Launch complete. Ready to fly again.');
  }
  lastLaunching = state.launching;
  if (state.ready) {
    $('[data-loading]').hidden = true;
    $('[data-world-interface]').hidden = false;
    $('[data-world-labels]').hidden = false;
  }
}

function positionLabels(points) {
  for (const point of points) {
    for (const link of $$('[data-station]').filter(item => item.dataset.station === point.id)) {
      const visible = point.visible && point.x > 35 && point.x < innerWidth - 35 && point.y > 115 && point.y < innerHeight - 120;
      link.hidden = !visible;
      if (visible) link.style.transform = `translate(${Math.round(point.x)}px,${Math.round(point.y + 25)}px) translate(-50%,-50%)`;
    }
  }
}

// Delegation also covers Return links created by lazily loaded interior modules.
document.addEventListener('click', event => {
  const link = event.target.closest?.('a[data-route]');
  if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (navigate(link.dataset.route, { travel: link.dataset.travel || '' })) event.preventDefault();
});
window.addEventListener('popstate', () => {
  const pathname = location.pathname.replace(/\/index\.html$/, '/');
  const page = config.pages.find(item => item.url === pathname || item.url === `${pathname}/`);
  if (page) navigate(page.slug, { history: 'none' });
});
document.addEventListener('keydown', event => {
  if (document.querySelector('dialog[open]')) return;
  if ((event.key === 'r' || event.key === 'R') && !event.ctrlKey && !event.metaKey && !event.altKey && event.target.matches?.('[data-world-canvas]') && activeUI) {
    event.preventDefault(); event.stopPropagation();
    if (activeView === 'gallery') navigate('');
    else activeUI.reset();
    return;
  }
  if (event.key !== 'Escape') return;
  if (!routeBusy && activeUI?.escape()) { event.preventDefault(); return; }
  if (activePage || routeBusy) { event.preventDefault(); navigate(''); }
}, true);

$('[data-settings-open]').addEventListener('click', () => settings.showModal());
$('[data-settings-close]').addEventListener('click', () => settings.close());
settings.addEventListener('click', event => {
  if (event.target !== settings) return;
  const bounds = settings.getBoundingClientRect();
  if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) settings.close();
});
for (const input of $$('input[name="quality"]')) {
  input.checked = input.value === preferences.quality;
  input.addEventListener('change', () => {
    preferences.quality = input.value;
    engine?.setQuality(input.value);
    applyMotion(); savePreferences();
  });
}
$('[data-reduced-motion]').addEventListener('change', event => {
  preferences.reduceMotion = event.target.checked;
  applyMotion(); savePreferences();
});
$('[data-settings-reset]').addEventListener('click', () => {
  preferences.quality = 'auto'; preferences.reduceMotion = false;
  $('input[name="quality"][value="auto"]').checked = true;
  engine?.setQuality('auto'); applyMotion(); savePreferences();
});
systemMotion.addEventListener('change', applyMotion);
for (const button of $$('[data-palette-choice]')) button.addEventListener('click', () => setPalette(button.dataset.paletteChoice));
$('[data-launch]').addEventListener('click', () => {
  if (activeScene !== 'launch' || routeBusy) return;
  if (activePage) navigate('', { focus: false });
  engine?.launch();
});
$('[data-reset]').addEventListener('click', () => {
  if (routeBusy || activeView === 'gallery') navigate('', { focus: false });
  else if (activeUI) activeUI.reset();
  else if (activePage) navigate('', { focus: false });
  else engine?.resetView();
  announce('View reset.');
});
for (const link of $$('[data-station]')) {
  link.addEventListener('pointerenter', () => engine?.highlight(link.dataset.station));
  link.addEventListener('pointerleave', () => engine?.highlight(null));
  link.addEventListener('focus', () => engine?.highlight(link.dataset.station));
  link.addEventListener('blur', () => engine?.highlight(null));
}
initializeGallery();
setPalette(preferences.palette, false);
applyMotion();
navigate(config.initialPage, { history: 'none', focus: false });
window.addEventListener('pagehide', event => {
  if (event.persisted) return;
  routeController?.abort();
  activeUI?.destroy();
  engine?.destroy();
});
