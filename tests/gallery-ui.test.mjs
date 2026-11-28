import test from 'node:test';
import assert from 'node:assert/strict';
import { createGalleryUI } from '../src/scripts/gallery-ui.js';

/** A small DOM model exercises behavior without adding a browser dependency. */
class TestElement {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    this.className = '';
    this.textContent = '';
    this.style = { setProperty(name, value) { this[name] = value; } };
    this.dataset = {};
    this.attributes = new Map();
    this.children = [];
    this.listeners = new Map();
    this.hidden = false;
    this.inert = false;
    this.scrollTop = 0;
    this.classList = {
      add: (...names) => { this.className = [...new Set([...this.className.split(' ').filter(Boolean), ...names])].join(' '); },
      remove: (...names) => { this.className = this.className.split(' ').filter(name => !names.includes(name)).join(' '); },
      contains: name => this.className.split(' ').includes(name),
    };
  }
  addEventListener(type, callback, options) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Map());
    this.listeners.get(type).set(callback, Boolean(options?.once));
  }
  removeEventListener(type, callback) { this.listeners.get(type)?.delete(callback); }
  dispatch(type, event = {}) {
    event.target ??= this;
    event.preventDefault ??= () => { event.defaultPrevented = true; };
    event.stopPropagation ??= () => { event.propagationStopped = true; };
    for (const [callback, once] of [...(this.listeners.get(type) || [])]) {
      if (once) this.listeners.get(type).delete(callback);
      callback(event);
    }
    return event;
  }
  listenerCount() { return [...this.listeners.values()].reduce((sum, listeners) => sum + listeners.size, 0); }
  append(...children) { children.forEach(child => { child.parentElement = this; this.children.push(child); }); }
  replaceChildren(...children) {
    this.children.forEach(child => { child.parentElement = null; });
    this.children = [];
    this.append(...children);
  }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  contains(node) { return Boolean(node && (node === this || this.children.some(child => child.contains(node)))); }
  focus() {
    for (let node = this; node; node = node.parentElement) if (node.hidden || node.inert) return;
    document.activeElement = this;
  }
  click() { if (!this.disabled) this.dispatch('click'); }
  remove() {
    if (this.parentElement) this.parentElement.children = this.parentElement.children.filter(child => child !== this);
    this.parentElement = null;
  }
}

const descendants = node => [node, ...node.children.flatMap(descendants)];
const withClass = (root, className) => descendants(root).filter(node => node.classList.contains(className));
const one = (root, className) => withClass(root, className)[0];
const action = (root, text) => descendants(root).find(node => node.tagName === 'BUTTON' && node.textContent === text);
const photos = count => Array.from({ length: count }, (_, index) => ({
  src: `/rocketry-site/images/photo-${index}.webp`, alt: `Club members preparing rocket ${index}`,
  caption: `Launch photograph ${index}`, credit: `Photographer ${index}`, category: 'Launch days',
}));
const projectedScreen = { id: 'gallery-screen', visible: true, depth: 0,
  corners: [{ x: 200, y: 140 }, { x: 900, y: 140 }, { x: 900, y: 140 + 700 * 3.1 / 4.5 }, { x: 200, y: 140 + 700 * 3.1 / 4.5 }] };

function mount(context, collection, { compact = false } = {}) {
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const document = new TestElement('document');
  document.body = new TestElement('body');
  document.activeElement = document.body;
  const requestedSources = [];
  document.createElement = tag => {
    const node = new TestElement(tag);
    if (tag === 'img') Object.defineProperty(node, 'src', {
      get: () => node.source,
      set: value => { node.source = value; requestedSources.push(value); },
    });
    return node;
  };
  Object.defineProperty(globalThis, 'document', { value: document, configurable: true, writable: true });
  Object.defineProperty(globalThis, 'window', { value: { matchMedia: () => ({ matches: compact }) }, configurable: true, writable: true });
  let ui;
  context.after(() => {
    ui?.destroy();
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else delete globalThis.document;
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else delete globalThis.window;
  });
  const host = new TestElement();
  document.body.append(host);
  const announcements = [];
  ui = createGalleryUI({ host, data: { photos: collection }, homeUrl: '/rocketry-site/',
    getEngine: () => { throw new Error('The photo UI must not control the camera.'); }, announce: text => announcements.push(text) });
  ui.project([projectedScreen]);
  return { ui, host, document, requestedSources, announcements,
    screen: one(host, 'gallery-tv-screen'), viewport: one(host, 'gallery-tv-scroll') };
}

test('the TV stays off/inert until the camera settles, and powers off before another view', context => {
  const fixture = mount(context, photos(2));
  const { ui, screen, host, document } = fixture;
  assert.equal(screen.hidden, true);
  assert.equal(screen.inert, true);
  assert.equal(host.dataset.focused, 'false');
  assert.equal(ui.select('photo-0'), false);
  ui.project([projectedScreen]);
  assert.equal(screen.hidden, true, 'A visible projection cannot power on an unready screen.');
  ui.setReady(true);
  assert.equal(screen.hidden, false);
  assert.equal(screen.inert, false);
  assert.equal(screen.getAttribute('aria-hidden'), 'false');
  assert.equal(host.dataset.focused, 'true');
  assert.equal(document.activeElement, fixture.viewport);
  assert.match(screen.style.transform, /^matrix3d\(/);
  assert.equal(screen.style.height, `${1000 * 3.1 / 4.5}px`);
  ui.setReady(false);
  assert.equal(screen.hidden, true);
  assert.equal(screen.inert, true);
  assert.equal(document.activeElement.tagName, 'A', 'Focus leaves hidden screen content.');
  assert.equal(document.activeElement.href, '/rocketry-site/');
  assert.equal(document.activeElement.dataset.route, '');
  ui.project([projectedScreen]);
  assert.equal(screen.hidden, true);
});

test('one scroll page includes all thirteen photos, preserving their data and native scrolling', context => {
  const collection = photos(13);
  const fixture = mount(context, collection);
  fixture.ui.setReady(true);
  const images = withClass(fixture.host, 'gallery-tv-photo');
  assert.equal(withClass(fixture.host, 'gallery-tv-card').length, 13);
  assert.deepEqual(images.map(image => image.src), collection.map(photo => photo.src));
  assert.deepEqual(images.map(image => image.alt), collection.map(photo => photo.alt));
  assert.ok(images.every(image => image.loading === 'lazy' && image.decoding === 'async'));
  assert.equal(fixture.viewport.tabIndex, 0);
  assert.equal(fixture.document.listenerCount(), 0, 'Gallery must not install document wheel/keyboard interception.');
  for (const key of ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End']) {
    const event = fixture.screen.dispatch('keydown', { key });
    assert.notEqual(event.defaultPrevented, true, `${key} must keep native scrolling.`);
  }
  const wheel = fixture.screen.dispatch('wheel', { deltaY: 300 });
  assert.notEqual(wheel.defaultPrevented, true);
  assert.equal(wheel.propagationStopped, true);
  withClass(fixture.host, 'gallery-tv-card')[12].click();
  assert.equal(one(fixture.host, 'gallery-tv-caption').textContent, collection[12].caption);
  assert.equal(one(fixture.host, 'gallery-tv-credit').textContent, collection[12].credit);
  assert.equal(one(fixture.host, 'gallery-tv-category').textContent, collection[12].category);
  assert.equal(one(fixture.host, 'gallery-tv-detail-count').textContent, '13 / 13');
  const selectedImage = one(one(fixture.host, 'gallery-tv-detail'), 'gallery-tv-photo');
  assert.equal(selectedImage.loading, 'eager');
  assert.equal(selectedImage.alt, collection[12].alt);
});

test('detail navigation crosses every photo and Back preserves grid scroll and originating focus', context => {
  const collection = photos(13);
  const fixture = mount(context, collection);
  fixture.ui.setReady(true);
  fixture.viewport.scrollTop = 820;
  assert.equal(fixture.ui.select('photo-12'), true);
  assert.equal(fixture.viewport.scrollTop, 0);
  assert.equal(one(fixture.host, 'gallery-tv-grid').hidden, true);
  action(fixture.host, 'Next').click();
  assert.equal(one(fixture.host, 'gallery-tv-caption').textContent, collection[0].caption);
  const arrow = fixture.screen.dispatch('keydown', { key: 'ArrowLeft' });
  assert.equal(arrow.defaultPrevented, true);
  assert.equal(one(fixture.host, 'gallery-tv-caption').textContent, collection[12].caption);
  action(fixture.host, 'Previous').click();
  assert.equal(one(fixture.host, 'gallery-tv-caption').textContent, collection[11].caption);
  action(fixture.host, 'Back to photos').click();
  assert.equal(fixture.viewport.scrollTop, 820);
  assert.equal(fixture.document.activeElement, withClass(fixture.host, 'gallery-tv-card')[12]);
  assert.equal(one(fixture.host, 'gallery-tv-detail').hidden, true);
  assert.equal(one(fixture.host, 'gallery-tv-grid').inert, false);
  assert.equal(fixture.ui.escape(), false, 'The parent can leave Gallery from the photo grid.');
  fixture.ui.select('photo-4');
  assert.equal(fixture.ui.escape(), true);
  assert.equal(fixture.viewport.scrollTop, 820);
});

test('a current image failure remains honest and stale detail errors cannot poison other photos', context => {
  const collection = photos(2);
  const fixture = mount(context, collection);
  fixture.ui.setReady(true);
  fixture.ui.select('photo-0');
  const stale = one(one(fixture.host, 'gallery-tv-detail'), 'gallery-tv-photo');
  const staleCallback = [...stale.listeners.get('error').keys()][0];
  action(fixture.host, 'Next').click();
  staleCallback();
  assert.equal(one(fixture.host, 'gallery-tv-caption').textContent, collection[1].caption);
  assert.equal(withClass(fixture.host, 'gallery-tv-unavailable').length, 0);
  const failed = one(one(fixture.host, 'gallery-tv-detail'), 'gallery-tv-photo');
  failed.dispatch('error');
  assert.equal(withClass(fixture.host, 'gallery-tv-unavailable').length, 2, 'Both the thumbnail and selected image explain the failure.');
  assert.equal(one(fixture.host, 'gallery-tv-caption').textContent, collection[1].caption, 'Original metadata stays available.');
  assert.equal(one(fixture.host, 'gallery-tv-credit').textContent, collection[1].credit);
  const attempts = fixture.requestedSources.filter(src => src === collection[1].src).length;
  fixture.ui.escape();
  fixture.ui.select('photo-1');
  assert.equal(fixture.requestedSources.filter(src => src === collection[1].src).length, attempts, 'Failed files are not requested repeatedly.');
  fixture.ui.select('photo-0');
  assert.equal(one(one(fixture.host, 'gallery-tv-detail'), 'gallery-tv-photo').src, collection[0].src);
});

test('empty and compact galleries remain honest and readable without selectable fake photographs', context => {
  const fixture = mount(context, [], { compact: true });
  fixture.ui.project([{ ...projectedScreen, visible: false }]);
  assert.equal(fixture.screen.hidden, true);
  fixture.ui.setReady(true);
  assert.equal(fixture.screen.hidden, false, 'Compact reading layout need not depend on a tiny projected quad.');
  assert.equal(withClass(fixture.host, 'gallery-tv-photo').length, 0);
  assert.equal(withClass(fixture.host, 'gallery-tv-card').length, 0);
  assert.ok(descendants(fixture.host).some(node => node.textContent === 'Photos coming soon'));
  assert.equal(fixture.ui.escape(), false);
  fixture.ui.setReady(false);
  assert.equal(fixture.screen.hidden, true, 'The mobile override must still respect power-off.');
  assert.equal(fixture.screen.inert, true);
});

test('disposal removes owned input/image listeners and DOM, even during pending image loads', context => {
  const fixture = mount(context, photos(2));
  fixture.ui.setReady(true);
  fixture.ui.select('photo-1');
  const images = withClass(fixture.host, 'gallery-tv-photo');
  const buttons = descendants(fixture.host).filter(node => node.tagName === 'BUTTON');
  const staleCallback = [...images[0].listeners.get('error').keys()][0];
  assert.ok(fixture.screen.listenerCount() > 0);
  assert.equal(fixture.document.body.classList.contains('interior-focused'), true);
  fixture.ui.destroy();
  fixture.ui.destroy();
  assert.equal(fixture.screen.listenerCount(), 0);
  assert.ok(buttons.every(node => node.listenerCount() === 0));
  assert.ok(images.every(image => image.listenerCount() === 0));
  assert.equal(fixture.document.listenerCount(), 0);
  assert.equal(fixture.document.body.classList.contains('interior-focused'), false);
  assert.equal(fixture.host.dataset.focused, undefined);
  assert.equal(fixture.host.children.length, 0);
  assert.doesNotThrow(staleCallback);
  assert.doesNotThrow(() => fixture.ui.setReady(true));
  assert.equal(fixture.host.children.length, 0);
});
