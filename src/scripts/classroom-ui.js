import { element, button, applySurface, safeYouTubeEmbed, positionHotspots } from './scene-dom.js';

const BOARD_WIDTH = 1000;
const BOARD_HEIGHT = 537.5;
const noop = () => {};

/**
 * Accessible classroom content lives in HTML, fitted to a physical blackboard.
 * Geometry remains separate, and educational media is requested only on Watch.
 */
export function createClassroomUI({ host, data = {}, resources = [], getEngine, homeUrl = '/', announce = noop }) {
  const lessons = Array.isArray(data.lessons) ? data.lessons : [];
  const catalog = new Map((Array.isArray(resources) ? resources : resources.resources || []).map(resource => [resource.id, resource]));
  const cleanups = [];
  const stations = new Map();
  const tabs = new Map();
  const compact = window.matchMedia('(max-width: 760px)');
  let selected = null;
  let playing = null;
  let lastSurface = null;
  let destroyed = false;
  let entryFrame = 0;

  const root = element('section', 'classroom-ui');
  root.setAttribute('aria-label', data.title || 'Rocket classroom');
  const heading = element('header', 'interior-heading classroom-heading');
  heading.append(element('span', 'interior-eyebrow', data.eyebrow || 'The flight school'));
  const sceneTitle = element('h2', 'classroom-scene-title', data.title || 'Rocket classroom');
  sceneTitle.tabIndex = -1;
  heading.append(sceneTitle);

  const returnLink = element('a', 'interior-return', 'Return to launch site');
  returnLink.href = homeUrl;
  returnLink.dataset.route = '';
  heading.append(returnLink);

  const actions = element('div', 'interior-actions classroom-actions');
  const resetButton = button('Room view ↗', 'interior-button classroom-reset', () => reset());
  resetButton.setAttribute('aria-label', 'Return to the classroom view');
  actions.append(resetButton);

  // The projected surface sorts only within its own layer. Room labels sit above
  // it even when the camera's depth changes; focused reading reverses that order.
  const boardLayer = element('div', 'classroom-board-layer');
  const board = element('section', 'classroom-board');
  board.id = 'classroom-blackboard';
  board.hidden = true;
  board.inert = true;
  board.setAttribute('aria-label', 'Classroom blackboard');
  boardLayer.append(board);

  const stationLayer = element('div', 'classroom-stations');
  stationLayer.setAttribute('aria-label', 'Choose a classroom object');
  const lessonNavigation = element('div', 'classroom-lesson-navigation');
  lessonNavigation.append(element('span', 'classroom-navigation-caption', 'The lesson plan'));
  const tabList = element('div', 'classroom-lesson-tabs');
  tabList.setAttribute('role', 'tablist');
  tabList.setAttribute('aria-label', 'Classroom lessons');
  lessonNavigation.append(tabList);

  /** All listeners belong to this lazy scene and are removed when it leaves. */
  function listen(node, name, callback, options) {
    node.addEventListener(name, callback, options);
    cleanups.push(() => node.removeEventListener(name, callback, options));
  }

  function highlight(id) { getEngine?.()?.highlight(id); }

  lessons.forEach((lesson, index) => {
    const number = String(index + 1).padStart(2, '0');
    const id = lesson.hotspot || `lesson-${lesson.id}`;
    const label = lesson.label || lesson.title || `Lesson ${number}`;
    const station = button('', 'classroom-station', () => select(id));
    station.dataset.hotspot = id;
    station.append(element('span', 'classroom-station-number', number), element('span', 'classroom-station-label', label));
    station.setAttribute('aria-label', `Open ${lesson.title || label}`);
    station.hidden = true;
    station.inert = true;
    listen(station, 'pointerenter', () => highlight(id));
    listen(station, 'pointerleave', () => highlight(null));
    listen(station, 'focus', () => highlight(id));
    listen(station, 'blur', () => highlight(null));
    stations.set(id, station);
    stationLayer.append(station);

    const tab = button('', 'classroom-lesson-tab', () => select(id, { focus: false }));
    tab.append(element('span', 'classroom-tab-number', number), element('span', '', label));
    tab.id = `classroom-tab-${lesson.id}`;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', board.id);
    tab.setAttribute('aria-selected', 'false');
    tab.tabIndex = index === 0 ? 0 : -1;
    listen(tab, 'pointerenter', () => highlight(id));
    listen(tab, 'pointerleave', () => highlight(null));
    listen(tab, 'focus', () => highlight(id));
    listen(tab, 'blur', () => highlight(null));
    tabs.set(lesson.id, tab);
    tabList.append(tab);
  });

  // Arrow-key tab navigation works without changing global canvas shortcuts.
  listen(tabList, 'keydown', event => {
    const values = [...tabs.values()];
    const current = values.indexOf(document.activeElement);
    if (current < 0 || !values.length) return;
    let next;
    if (event.key === 'ArrowRight') next = (current + 1) % values.length;
    else if (event.key === 'ArrowLeft') next = (current - 1 + values.length) % values.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = values.length - 1;
    else return;
    event.preventDefault();
    event.stopPropagation();
    select(lessons[next].id, { focus: false });
    values[next].focus({ preventScroll: true });
  });
  listen(board, 'pointerenter', () => { if (!selected) highlight('blackboard'); });
  listen(board, 'pointerleave', () => { if (!selected) highlight(null); });

  /** Source URLs are validated again at the final DOM boundary. */
  function externalLink(label, url, className = '') {
    let destination;
    try {
      destination = new URL(url);
      if (!['https:', 'http:'].includes(destination.protocol) || destination.username || destination.password) return null;
    } catch { return null; }
    const link = element('a', className, label);
    link.href = destination.href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    return link;
  }

  /** Focused phones use a readable flat board; desktop follows all four corners. */
  function placeBoard() {
    if (destroyed) return;
    applySurface(board, lastSurface, BOARD_WIDTH, BOARD_HEIGHT);
    if (selected && compact.matches) {
      board.hidden = false;
      board.inert = false;
    }
  }

  function updateMode() {
    const focused = Boolean(selected);
    host.dataset.focused = String(focused);
    root.dataset.focused = String(focused);
    root.dataset.playing = String(Boolean(playing));
    document.body.classList.toggle('interior-focused', focused);
    stationLayer.hidden = focused;
    stationLayer.inert = focused;
    resetButton.hidden = !focused;
    lessons.forEach((lesson, index) => {
      const tab = tabs.get(lesson.id);
      const active = selected?.id === lesson.id;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active || (!selected && index === 0) ? 0 : -1;
    });
    placeBoard();
  }

  function focusTitle(title) {
    title.tabIndex = -1;
    if (!board.hidden && !destroyed) title.focus({ preventScroll: true });
  }

  function renderWelcome() {
    board.classList.remove('is-lesson', 'is-video');
    board.removeAttribute('aria-labelledby');
    board.setAttribute('role', 'region');
    const welcome = button('', 'classroom-board-welcome', () => select('blackboard'));
    welcome.append(element('span', 'classroom-board-kicker', 'FLIGHT SCHOOL / 01'));
    welcome.append(element('span', 'classroom-welcome-title', data.welcomeTitle || 'ROCKET\nCLASSROOM.'));
    welcome.append(element('span', 'classroom-welcome-hint', data.welcomeHint || 'Choose a book, a desk, or the blackboard.'));
    const begin = element('span', 'classroom-welcome-start', 'Open the lesson plan ↗');
    welcome.append(begin);
    const orbit = element('span', 'classroom-chalk-orbit');
    orbit.setAttribute('aria-hidden', 'true');
    welcome.append(orbit);
    welcome.disabled = !lessons.length;
    board.replaceChildren(welcome);
    updateMode();
  }

  /** Lesson text, references, and Watch actions are placed on the board itself. */
  function renderLesson({ focus = true } = {}) {
    playing = null;
    board.classList.add('is-lesson');
    board.classList.remove('is-video');
    board.setAttribute('role', 'tabpanel');
    board.setAttribute('aria-labelledby', tabs.get(selected.id).id);

    const inner = element('div', 'classroom-board-content');
    const top = element('div', 'classroom-board-top');
    const number = String(lessons.indexOf(selected) + 1).padStart(2, '0');
    top.append(element('span', 'classroom-board-kicker', `${number} / ${selected.eyebrow || 'Model rocket basics'}`));
    top.append(button('Back to room ↗', 'classroom-board-back', () => reset()));
    const title = element('h2', 'classroom-lesson-title', selected.title || selected.label);
    const copy = element('div', 'classroom-lesson-copy');
    for (const paragraph of selected.paragraphs || []) copy.append(element('p', '', paragraph));

    const list = element('ul', 'classroom-resources');
    list.setAttribute('aria-label', 'Lesson resources');
    for (const resourceId of selected.resourceIds || []) {
      const resource = catalog.get(resourceId);
      if (!resource) continue;
      const embed = safeYouTubeEmbed(resource.url);
      const linkLabel = embed ? 'Open on YouTube ↗' : resource.type === 'Video' ? 'Open video ↗' : 'Read reference ↗';
      const link = externalLink(linkLabel, resource.url, 'classroom-resource-link');
      if (!link) continue;
      const item = element('li', 'classroom-resource');
      const info = element('div', 'classroom-resource-info');
      info.append(element('span', 'classroom-resource-provider', resource.provider || resource.type || 'Reference'));
      info.append(element('h3', 'classroom-resource-title', resource.title || resource.sourceTitle));
      const resourceActions = element('div', 'classroom-resource-actions');
      if (embed) {
        resourceActions.append(button('Watch on the board ▷', 'classroom-watch', () => showVideo(resource)));
      }
      resourceActions.append(link);
      item.append(info, resourceActions);
      list.append(item);
    }
    inner.append(top, title, copy, list);
    board.replaceChildren(inner);
    updateMode();
    if (focus) focusTitle(title);
  }

  /** Creating and removing the iframe starts/stops all third-party media work. */
  function showVideo(resource) {
    const source = safeYouTubeEmbed(resource.url);
    if (!source || !selected || destroyed) return;
    playing = resource;
    const inner = element('div', 'classroom-board-content classroom-video-content');
    const top = element('div', 'classroom-video-top');
    const title = element('h2', 'classroom-video-title', resource.title || resource.sourceTitle);
    top.append(title, button('← Back to lesson', 'classroom-board-back', () => renderLesson()));
    const stage = element('div', 'classroom-video-stage');
    const iframe = element('iframe', 'classroom-video');
    iframe.title = `${resource.title || resource.sourceTitle} — ${resource.provider || 'Educational video'}`;
    iframe.src = source;
    iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    iframe.allowFullscreen = true;
    iframe.referrerPolicy = 'strict-origin-when-cross-origin';
    stage.append(iframe);
    const footer = element('div', 'classroom-video-footer');
    footer.append(element('span', '', resource.provider || 'Video lesson'));
    const fallback = externalLink('Open on YouTube ↗', resource.url, 'classroom-resource-link');
    if (fallback) footer.append(fallback);
    inner.append(top, stage, footer);
    board.classList.add('is-video');
    board.replaceChildren(inner);
    updateMode();
    focusTitle(title);
    announce(`Video ready: ${resource.title || resource.sourceTitle}.`);
  }

  /** Accept a lesson's content ID, model hotspot ID, or the blackboard itself. */
  function select(id, { focus = true } = {}) {
    if (destroyed) return;
    const lesson = id === 'blackboard' ? (selected || lessons[0]) : lessons.find(item => item.id === id || item.hotspot === id || `lesson-${item.id}` === id);
    if (!lesson) return;
    selected = lesson;
    renderLesson({ focus });
    getEngine?.()?.focus('blackboard');
    announce(`${lesson.title || lesson.label}. Lesson shown on the blackboard.`);
  }

  function reset({ focus = true } = {}) {
    if (destroyed) return;
    selected = null;
    playing = null;
    renderWelcome();
    getEngine?.()?.resetView();
    if (focus) sceneTitle.focus({ preventScroll: true });
    announce('Classroom view. Choose a book, a desk, or the blackboard.');
  }

  function project(surfaces = []) {
    lastSurface = surfaces.find(surface => surface.id === 'blackboard') || null;
    placeBoard();
  }

  function projectHotspots(points = []) {
    if (!destroyed) positionHotspots(stations, points, { avoidOverlap: true });
  }

  // Root owns Escape routing, so a single press consumes exactly one level.
  function escape() {
    if (playing) { renderLesson(); announce('Back to the lesson.'); return true; }
    if (selected) { reset(); return true; }
    return false;
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cancelAnimationFrame(entryFrame);
    cleanups.forEach(cleanup => cleanup());
    board.replaceChildren();
    root.remove();
    document.body.classList.remove('interior-focused');
    delete host.dataset.focused;
    stations.clear();
    tabs.clear();
    selected = playing = lastSurface = null;
  }

  if (compact.addEventListener) listen(compact, 'change', placeBoard);
  root.append(heading, boardLayer, stationLayer, lessonNavigation, actions);
  host.append(root);
  renderWelcome();
  entryFrame = requestAnimationFrame(() => {
    if (!destroyed && !selected) sceneTitle.focus({ preventScroll: true });
  });
  return { select, project, projectHotspots, reset, escape, destroy };
}
