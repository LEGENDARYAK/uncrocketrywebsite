import { element, button, applySurface } from './scene-dom.js';

// Match the launch world's 4.5 × 3.1 television face without stretching photos.
const SURFACE_WIDTH = 1000;
const SURFACE_HEIGHT = SURFACE_WIDTH * 3.1 / 4.5;
const COMPACT_QUERY = '(max-width: 760px), (max-height: 500px)';

/**
 * One ordinary, scrollable photo page on the launch world's primary television.
 * The route/engine owns the camera; this module can only power its HTML on once
 * the caller confirms that the gallery view has settled. It never orbits it.
 */
export function createGalleryUI({ host, data, homeUrl, announce = () => {} }) {
  const photos = Array.isArray(data?.photos) ? data.photos : [];
  const titleText = data?.title || 'Flight gallery';
  const failedPhotos = new Set();
  const activeImages = new Set();
  const cleanups = [];
  const cards = [];
  let lastSurfaces = [];
  let ready = false;
  let destroyed = false;
  let selectedIndex = null;
  let gridScrollTop = 0;
  let gridReturnIndex = null;
  let detailImage = null;
  let hasEntered = false;

  const ui = element('div', 'gallery-tv-ui');
  const layer = element('div', 'gallery-tv-surfaces');
  const heading = element('div', 'interior-heading gallery-tv-heading');
  const returnLink = element('a', 'interior-return', 'Return to launch site');
  returnLink.href = homeUrl;
  returnLink.dataset.route = '';
  heading.append(returnLink);

  const screen = element('section', 'gallery-tv-screen');
  screen.setAttribute('aria-label', titleText);
  screen.hidden = true;
  screen.inert = true;
  screen.setAttribute('aria-hidden', 'true');
  const header = element('header', 'gallery-tv-header');
  const identity = element('div', 'gallery-tv-identity');
  const title = element('h2', 'gallery-tv-title', titleText);
  title.id = 'gallery-tv-title';
  identity.append(element('p', 'gallery-tv-eyebrow', data?.eyebrow || 'Gallery'), title);
  const count = element('p', 'gallery-tv-count', `${photos.length} ${photos.length === 1 ? 'photo' : 'photos'}`);
  header.append(identity, count);

  const viewport = element('div', 'gallery-tv-scroll');
  viewport.tabIndex = 0;
  viewport.setAttribute('role', 'region');
  viewport.setAttribute('aria-labelledby', title.id);
  viewport.setAttribute('aria-label', 'Photographs. Scroll to browse.');
  const grid = element('div', 'gallery-tv-grid');
  const detail = element('figure', 'gallery-tv-detail');
  detail.hidden = true;
  detail.inert = true;
  const detailFrame = element('div', 'gallery-tv-detail-frame');
  const detailMetadata = element('figcaption', 'gallery-tv-metadata');
  const detailTop = element('div', 'gallery-tv-metadata-top');
  const category = element('p', 'gallery-tv-category');
  const detailCount = element('p', 'gallery-tv-detail-count');
  const caption = element('h3', 'gallery-tv-caption');
  caption.tabIndex = -1;
  const credit = element('p', 'gallery-tv-credit');
  detailTop.append(category, detailCount);
  detailMetadata.append(detailTop, caption, credit);
  detail.append(detailFrame, detailMetadata);
  viewport.append(grid, detail);

  const footer = element('footer', 'gallery-tv-footer');
  const guide = element('p', 'gallery-tv-guide', photos.length ? 'Scroll to explore · select to view' : 'Awaiting the first transmission');
  const actions = element('nav', 'gallery-tv-actions');
  actions.setAttribute('aria-label', 'Photograph controls');
  actions.hidden = true;
  const back = actionButton('Back to photos', 'gallery-tv-button', () => showGrid(true));
  const previous = actionButton('Previous', 'gallery-tv-button', () => stepPhoto(-1));
  const next = actionButton('Next', 'gallery-tv-button', () => stepPhoto(1));
  previous.setAttribute('aria-label', 'Previous photo');
  next.setAttribute('aria-label', 'Next photo');
  previous.disabled = next.disabled = photos.length < 2;
  actions.append(back, previous, next);
  footer.append(guide, actions);
  screen.append(header, viewport, footer);
  layer.append(screen);
  ui.append(layer, heading);
  host.append(ui);
  host.classList.add('gallery-tv-view');
  host.dataset.focused = 'false';
  document.body.classList.add('interior-focused');

  function listen(target, type, handler, options) {
    target.addEventListener(type, handler, options);
    cleanups.push(() => target.removeEventListener(type, handler, options));
  }

  function actionButton(label, className, handler) {
    const node = button(label, className);
    listen(node, 'click', handler);
    return node;
  }

  function photoLabel(index) {
    const photo = photos[index];
    return `View photo ${index + 1}: ${photo.alt || photo.caption || 'Club photograph'}`;
  }

  function unavailable() {
    const state = element('span', 'gallery-tv-unavailable');
    const mark = element('span', 'gallery-tv-unavailable-mark', '×');
    mark.setAttribute('aria-hidden', 'true');
    state.append(mark, element('span', '', 'Photo unavailable'));
    return state;
  }

  /** Removing a listener also invalidates any already-queued, stale image event. */
  function disposeImage(record) {
    if (!record) return;
    record.active = false;
    record.image.removeEventListener('error', record.onError);
    activeImages.delete(record);
  }

  function createImage(index, eager = false) {
    const photo = photos[index];
    const image = element('img', 'gallery-tv-photo');
    image.alt = photo.alt || '';
    image.loading = eager ? 'eager' : 'lazy';
    image.decoding = 'async';
    image.draggable = false;
    const record = { image, active: true, onError: null };
    record.onError = () => {
      if (destroyed || !record.active) return;
      disposeImage(record);
      failedPhotos.add(index);
      const card = cards[index];
      if (card) {
        disposeImage(card.image);
        card.image = null;
        card.frame.replaceChildren(unavailable());
        card.button.setAttribute('aria-label', `${photoLabel(index)}. Photo unavailable.`);
      }
      if (selectedIndex === index) {
        renderDetailImage();
        announce('This photo is unavailable.');
      }
    };
    image.addEventListener('error', record.onError, { once: true });
    activeImages.add(record);
    image.src = photo.src;
    return record;
  }

  // All entries belong to this page. Native overflow and lazy images handle long
  // collections; there is no coupling between photo count and the 3-D model.
  photos.forEach((photo, index) => {
    const cardButton = actionButton('', 'gallery-tv-card', () => showDetail(index));
    cardButton.dataset.photoIndex = String(index);
    cardButton.setAttribute('aria-label', photoLabel(index));
    const frame = element('span', 'gallery-tv-thumb-frame');
    const card = { button: cardButton, frame, image: null };
    cards.push(card);
    if (photo.src) {
      card.image = createImage(index);
      frame.append(card.image.image);
    } else {
      failedPhotos.add(index);
      frame.append(unavailable());
    }
    const label = element('span', 'gallery-tv-card-label');
    label.append(element('span', 'gallery-tv-card-number', String(index + 1).padStart(2, '0')),
      element('span', 'gallery-tv-card-caption', photo.caption || photo.alt || 'Club photograph'));
    cardButton.append(frame, label);
    grid.append(cardButton);
  });
  if (!photos.length) {
    const empty = element('div', 'gallery-tv-empty');
    const mark = element('span', 'gallery-tv-empty-mark', '＋');
    mark.setAttribute('aria-hidden', 'true');
    empty.append(mark, element('h3', '', 'Photos coming soon'));
    grid.append(empty);
    grid.dataset.empty = 'true';
  }

  function renderDetailImage() {
    disposeImage(detailImage);
    detailImage = null;
    if (selectedIndex === null) { detailFrame.replaceChildren(); return; }
    if (failedPhotos.has(selectedIndex)) {
      detailFrame.replaceChildren(unavailable());
      return;
    }
    detailImage = createImage(selectedIndex, true);
    detailFrame.replaceChildren(detailImage.image);
  }

  /** Keep the native grid's scroll offset while its selected photo is enlarged. */
  function showDetail(index, moveFocus = true) {
    if (destroyed || !ready || screen.hidden || !Number.isInteger(index) || !photos[index]) return false;
    if (selectedIndex === null) {
      gridScrollTop = viewport.scrollTop;
      gridReturnIndex = index;
    }
    selectedIndex = index;
    const photo = photos[index];
    grid.hidden = true;
    grid.inert = true;
    detail.hidden = false;
    detail.inert = false;
    guide.hidden = true;
    actions.hidden = false;
    category.textContent = photo.category || '';
    category.hidden = !category.textContent;
    detailCount.textContent = `${index + 1} / ${photos.length}`;
    caption.textContent = photo.caption || photo.alt || 'Club photograph';
    credit.textContent = photo.credit || '';
    credit.hidden = !credit.textContent;
    renderDetailImage();
    viewport.scrollTop = 0;
    if (moveFocus) caption.focus({ preventScroll: true });
    announce(`Photo ${index + 1} of ${photos.length}. ${caption.textContent}`);
    return true;
  }

  function showGrid(moveFocus = false) {
    if (destroyed || selectedIndex === null) return false;
    const previousIndex = gridReturnIndex ?? selectedIndex;
    selectedIndex = null;
    gridReturnIndex = null;
    renderDetailImage();
    detail.hidden = true;
    detail.inert = true;
    grid.hidden = false;
    grid.inert = false;
    guide.hidden = false;
    actions.hidden = true;
    if (moveFocus && ready) cards[previousIndex]?.button.focus({ preventScroll: true });
    viewport.scrollTop = gridScrollTop;
    return true;
  }

  function stepPhoto(direction) {
    if (selectedIndex === null || photos.length < 2) return;
    showDetail((selectedIndex + direction + photos.length) % photos.length, false);
  }

  function isCompact() {
    return typeof window !== 'undefined' && Boolean(window.matchMedia?.(COMPACT_QUERY).matches);
  }

  /** CSS projection is allowed only after the engine has locked its final pose. */
  function project(surfaces) {
    if (destroyed) return;
    lastSurfaces = Array.isArray(surfaces) ? surfaces : [];
    if (!ready) {
      screen.hidden = true;
      screen.inert = true;
      screen.setAttribute('aria-hidden', 'true');
      return;
    }
    const surface = lastSurfaces.find(item => item.id === 'gallery-screen');
    const visible = applySurface(screen, surface, SURFACE_WIDTH, SURFACE_HEIGHT);
    if (isCompact()) {
      // A deliberate reading layout on phones/short landscape screens keeps the
      // same TV page accessible even when the underlying face is perspective-small.
      screen.hidden = false;
      screen.inert = false;
    } else if (visible) {
      const [a, b, c, d] = surface.corners;
      const width = (Math.hypot(b.x - a.x, b.y - a.y) + Math.hypot(c.x - d.x, c.y - d.y)) / 2;
      // Counter projection scaling for readable type and actual 44px controls.
      screen.style.setProperty('--gallery-tv-unit', `${SURFACE_WIDTH / Math.max(200, width)}px`);
      screen.style.setProperty('--gallery-tv-columns', width >= 640 ? '3' : width >= 400 ? '2' : '1');
    }
    screen.setAttribute('aria-hidden', String(screen.hidden));
    if (!screen.hidden && !hasEntered) {
      hasEntered = true;
      viewport.focus({ preventScroll: true });
    }
  }

  function setReady(value) {
    if (destroyed) return;
    ready = Boolean(value);
    host.dataset.focused = String(ready);
    if (ready) screen.classList.add('is-ready');
    else {
      screen.classList.remove('is-ready');
      if (screen.contains(document.activeElement)) returnLink.focus({ preventScroll: true });
    }
    project(lastSurfaces);
  }

  function select(id) {
    if (id === 'gallery' || id === 'gallery-screen') {
      if (ready && !screen.hidden) viewport.focus({ preventScroll: true });
      return ready;
    }
    const index = typeof id === 'number' ? id : /^photo-\d+$/.test(id) ? Number(id.slice(6)) : NaN;
    return showDetail(index);
  }

  // Contain gestures on the TV without cancelling browser scrolling. Keyboard
  // paging remains native; only deliberate left/right photo changes are custom.
  const containGesture = event => event.stopPropagation();
  listen(screen, 'pointerdown', containGesture);
  listen(screen, 'wheel', containGesture, { passive: true });
  listen(screen, 'touchstart', containGesture, { passive: true });
  listen(screen, 'keydown', event => {
    if (!ready || destroyed || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (selectedIndex !== null && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      stepPhoto(event.key === 'ArrowRight' ? 1 : -1);
    } else if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) {
      event.stopPropagation();
    }
  });

  return {
    project, setReady, select,
    projectHotspots() {},
    reset() { showGrid(true); },
    escape() { return showGrid(true); },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cleanups.forEach(cleanup => cleanup());
      [...activeImages].forEach(disposeImage);
      detailImage = null;
      lastSurfaces = [];
      document.body.classList.remove('interior-focused');
      host.classList.remove('gallery-tv-view');
      delete host.dataset.focused;
      ui.remove();
    },
  };
}
