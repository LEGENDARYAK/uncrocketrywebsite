import test from 'node:test';
import assert from 'node:assert/strict';
import { element, button, quadToMatrix, applySurface, safeYouTubeEmbed, positionHotspots } from '../src/scripts/scene-dom.js';

/** Apply CSS's column-major matrix convention, including perspective division. */
function project(matrix, x, y) {
  const denominator = matrix[3] * x + matrix[7] * y + matrix[15];
  return { x: (matrix[0] * x + matrix[4] * y + matrix[12]) / denominator, y: (matrix[1] * x + matrix[5] * y + matrix[13]) / denominator };
}

function near(actual, expected) {
  assert.ok(Math.abs(actual.x - expected.x) < 1e-7, `x: ${actual.x} versus ${expected.x}`);
  assert.ok(Math.abs(actual.y - expected.y) < 1e-7, `y: ${actual.y} versus ${expected.y}`);
}

function node(tag = 'div') {
  const events = new Map();
  return {
    tagName: tag.toUpperCase(), className: '', textContent: '', style: {}, hidden: false, inert: false, tabIndex: 0,
    addEventListener(type, callback) { events.set(type, callback); },
    click(event) { events.get('click')?.(event); },
  };
}

function installGlobal(context, key, value) {
  const original = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  context.after(() => {
    if (original) Object.defineProperty(globalThis, key, original);
    else delete globalThis[key];
  });
}

test('scene element builders keep supplied strings as text and create non-submitting action buttons', context => {
  installGlobal(context, 'document', { createElement: node });
  const text = '<img src=x onerror="alert(1)"> & lesson';
  const heading = element('h2', 'lesson-title', text);
  assert.equal(heading.tagName, 'H2');
  assert.equal(heading.className, 'lesson-title');
  assert.equal(heading.textContent, text);
  assert.equal(Object.hasOwn(heading, 'innerHTML'), false);
  let received;
  const action = button(text, 'lesson-action', event => { received = event; });
  assert.equal(action.tagName, 'BUTTON');
  assert.equal(action.type, 'button');
  assert.equal(action.textContent, text);
  const event = { type: 'click' };
  action.click(event);
  assert.equal(received, event);
});

test('affine surface matrices map all four intrinsic corners without reversing their order', () => {
  for (const corners of [
    [{ x: 20, y: 30 }, { x: 420, y: 30 }, { x: 420, y: 230 }, { x: 20, y: 230 }],
    [{ x: 110, y: 50 }, { x: 410, y: 90 }, { x: 350, y: 290 }, { x: 50, y: 250 }],
  ]) {
    const matrix = quadToMatrix(corners, 800, 400);
    assert.equal(matrix.length, 16);
    assert.ok(matrix.every(Number.isFinite));
    [[0, 0], [800, 0], [800, 400], [0, 400]].forEach(([x, y], index) => near(project(matrix, x, y), corners[index]));
    assert.equal(matrix[3], 0);
    assert.equal(matrix[7], 0);
  }
});

test('a non-affine homography maps a trapezoid and its diagonal intersection accurately', () => {
  const corners = [{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 250, y: 200 }, { x: 150, y: 200 }];
  const matrix = quadToMatrix(corners, 800, 400);
  assert.notEqual(matrix[7], 0, 'Perspective must not be replaced with an affine skew.');
  [[0, 0], [800, 0], [800, 400], [0, 400]].forEach(([x, y], index) => near(project(matrix, x, y), corners[index]));
  near(project(matrix, 400, 200), { x: 200, y: 500 / 3 });
});

test('invalid dimensions and non-finite, collapsed, concave, or crossed corners fail without CSS values', () => {
  const rect = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
  for (const [width, height] of [[0, 100], [-1, 100], [100, 0], [NaN, 100], [100, Infinity]]) assert.equal(quadToMatrix(rect, width, height), null);
  for (const corners of [
    [], rect.slice(0, 3), [...rect.slice(0, 3), { x: Infinity, y: 0 }],
    Array.from({ length: 4 }, () => ({ x: 1, y: 1 })),
    [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 0 }, { x: 300, y: 0 }],
    [rect[0], rect[2], rect[1], rect[3]],
    [rect[0], rect[1], { x: 20, y: 20 }, rect[3]],
    [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 1e-12 }, { x: 0, y: 1e-12 }],
  ]) assert.equal(quadToMatrix(corners, 800, 400), null);
});

test('surface application restores valid planes, hides invalid ones, and preserves independent layout styles', () => {
  const surface = { visible: true, depth: -0.5, corners: [{ x: 20, y: 30 }, { x: 420, y: 30 }, { x: 420, y: 230 }, { x: 20, y: 230 }] };
  const target = node();
  target.className = 'board responsive-board'; target.style.display = 'grid';
  assert.equal(applySurface(target, surface, 800, 400), true);
  assert.equal(target.hidden, false); assert.equal(target.inert, false);
  assert.equal(target.style.position, 'absolute'); assert.equal(target.style.inset, '0');
  assert.equal(target.style.width, '800px'); assert.equal(target.style.height, '400px');
  assert.equal(target.style.transformOrigin, '0 0'); assert.match(target.style.transform, /^matrix3d\(/);
  assert.equal(target.style.display, 'grid'); assert.equal(target.className, 'board responsive-board');
  const nearDepth = Number(target.style.zIndex);
  applySurface(target, { ...surface, depth: 0.5 }, 800, 400);
  assert.ok(Number(target.style.zIndex) < nearDepth);
  for (const invalid of [{ ...surface, visible: false }, { ...surface, corners: [] }, { ...surface, depth: NaN }, null]) {
    assert.equal(applySurface(target, invalid, 800, 400), false);
    assert.equal(target.hidden, true); assert.equal(target.inert, true); assert.equal(target.style.transform, '');
  }
  assert.equal(applySurface(target, surface, 800, 400), true);
  assert.equal(target.hidden, false); assert.equal(target.inert, false);
});

test('recognized YouTube links produce only the privacy-enhanced player URL', () => {
  const id = 'abcDEF_12-3';
  const expected = `https://www.youtube-nocookie.com/embed/${id}?rel=0&playsinline=1`;
  for (const url of [
    `https://youtube.com/watch?v=${id}`, `https://www.youtube.com/watch?v=${id}&list=ignored#t=12`,
    `http://m.youtube.com/watch?v=${id}`, `https://youtu.be/${id}?si=ignored`,
    `https://www.youtu.be/${id}/`, `https://www.youtube.com/shorts/${id}`, `https://www.youtube.com/embed/${id}`,
  ]) assert.equal(safeYouTubeEmbed(url), expected);
});

test('embed conversion rejects lookalike hosts, credentials, extra paths, invalid IDs, and executable schemes', () => {
  const id = 'abcDEF_12-3';
  for (const url of [
    null, 42, '', 'javascript:alert(1)', `//youtube.com/watch?v=${id}`, `ftp://youtube.com/watch?v=${id}`,
    `https://youtube.com.evil.example/watch?v=${id}`, `https://notyoutube.com/watch?v=${id}`,
    `https://youtube.com@evil.example/watch?v=${id}`, `https://someone@youtube.com/watch?v=${id}`,
    `https://youtube.com:8443/watch?v=${id}`, `https://youtube.com/watch?v=${id}&v=${id}`,
    `https://youtu.be/${id}/extra`, 'https://youtube.com/watch?v=too-short', 'https://youtube.com/playlist?list=abc',
    'https://youtube.com/watch?v=abcdefghij!', `https://example.org/embed/${id}`,
  ]) assert.equal(safeYouTubeEmbed(url), null, String(url));
});

test('hotspot placement excludes absent or unsafe anchors and retains existing tab-index choices', context => {
  installGlobal(context, 'window', { innerWidth: 1000, innerHeight: 800 });
  const elements = new Map(['center', 'header', 'footer', 'invalid', 'missing'].map(id => [id, node('button')]));
  elements.get('center').tabIndex = -1;
  const count = positionHotspots(elements, [
    { id: 'center', visible: true, x: 350.25, y: 200.5 }, { id: 'header', visible: true, x: 200, y: 114 },
    { id: 'footer', visible: true, x: 200, y: 681 }, { id: 'invalid', visible: true, x: NaN, y: 200 },
  ]);
  assert.equal(count, 1);
  assert.equal(elements.get('center').style.transform, 'translate(350.25px,200.5px) translate(-50%,-50%)');
  assert.equal(elements.get('center').tabIndex, -1);
  for (const id of ['header', 'footer', 'invalid', 'missing']) {
    assert.equal(elements.get(id).hidden, true); assert.equal(elements.get(id).inert, true);
  }
  positionHotspots(elements, [{ id: 'header', visible: true, x: 200, y: 200 }]);
  assert.equal(elements.get('center').hidden, true);
  assert.equal(elements.get('header').hidden, false); assert.equal(elements.get('header').inert, false);
  assert.equal(elements.get('header').tabIndex, 0);
});

/** Model real label dimensions, including display:none before the sizing pass. */
function label(width, height) {
  const target = node('button');
  target.hidden = true;
  target.getBoundingClientRect = () => target.hidden ? { width: 0, height: 0 } : { width, height };
  return target;
}

test('collision-aware hotspots use real label sizes and move only crowded labels to the nearest free slot', context => {
  installGlobal(context, 'window', { innerWidth: 1000, innerHeight: 800 });
  const elements = new Map([
    ['anatomy', label(140, 44)], ['launch', label(180, 52)],
    ['stability', label(160, 36)], ['recovery', label(100, 44)],
  ]);
  const points = [
    { id: 'anatomy', visible: true, x: 300, y: 300 },
    { id: 'launch', visible: true, x: 310, y: 305 },
    { id: 'stability', visible: true, x: 320, y: 248 },
    { id: 'recovery', visible: true, x: 600.25, y: 305.5 },
  ];
  assert.equal(positionHotspots(elements, points, { avoidOverlap: true }), 4);
  assert.equal(elements.get('anatomy').style.transform, 'translate(300px,300px) translate(-50%,-50%)');
  assert.equal(elements.get('launch').style.transform, 'translate(310px,356px) translate(-50%,-50%)');
  assert.equal(elements.get('stability').style.transform, 'translate(320px,248px) translate(-50%,-50%)', 'Reserve later clear anchors before displacing a crowded label.');
  assert.equal(elements.get('recovery').style.transform, 'translate(600.25px,305.5px) translate(-50%,-50%)', 'Clear anchors retain full-precision placement.');
  const original = [...elements.values()].map(item => item.style.transform);
  positionHotspots(elements, points, { avoidOverlap: true });
  assert.deepEqual([...elements.values()].map(item => item.style.transform), original, 'An unchanged camera yields deterministic label placement.');
});

test('collision-aware hotspots respect narrow safe bounds and hide only labels without a usable slot', context => {
  installGlobal(context, 'window', { innerWidth: 320, innerHeight: 400 });
  const elements = new Map([
    ['first', label(140, 44)], ['second', label(140, 44)], ['third', label(140, 44)],
    ['crowded', label(140, 44)], ['too-wide', label(260, 44)], ['edge', label(80, 44)],
  ]);
  const points = [...elements.keys()].map(id => ({ id, visible: true, x: id === 'edge' ? 60 : 160, y: 200 }));
  assert.equal(positionHotspots(elements, points, { avoidOverlap: true }), 3);
  for (const [id, y] of [['first', 200], ['second', 148], ['third', 252]]) {
    const target = elements.get(id);
    assert.equal(target.style.transform, `translate(160px,${y}px) translate(-50%,-50%)`);
    assert.equal(target.hidden, false);
    assert.equal(target.inert, false);
    assert.ok(y - 22 >= 115 && y + 22 <= 280);
  }
  for (const id of ['crowded', 'too-wide', 'edge']) {
    assert.equal(elements.get(id).hidden, true);
    assert.equal(elements.get(id).inert, true, 'Unplaceable floating labels must leave the keyboard order.');
  }
  // The same control becomes usable again when its projected anchor has room.
  positionHotspots(elements, [{ id: 'crowded', visible: true, x: 160, y: 200 }], { avoidOverlap: true });
  assert.equal(elements.get('crowded').hidden, false);
  assert.equal(elements.get('crowded').inert, false);
});

test('collision-aware hotspots keep the entire label below navigation and above bottom controls', context => {
  installGlobal(context, 'window', { innerWidth: 390, innerHeight: 400 });
  const elements = new Map([
    ['top', label(130, 44)], ['center', label(130, 44)], ['bottom', label(130, 44)],
  ]);
  const points = [
    { id: 'top', visible: true, x: 195, y: 125 },
    { id: 'center', visible: true, x: 195, y: 200 },
    { id: 'bottom', visible: true, x: 195, y: 270 },
  ];
  assert.equal(positionHotspots(elements, points, { avoidOverlap: true }), 3);
  assert.equal(elements.get('top').style.transform, 'translate(195px,137px) translate(-50%,-50%)');
  assert.equal(elements.get('center').style.transform, 'translate(195px,200px) translate(-50%,-50%)');
  assert.equal(elements.get('bottom').style.transform, 'translate(195px,258px) translate(-50%,-50%)');
});
