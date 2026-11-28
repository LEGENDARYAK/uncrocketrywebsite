const EPSILON = 1e-10;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);
const SHORT_YOUTUBE_HOSTS = new Set(['youtu.be', 'www.youtu.be']);

/** Build ordinary elements with text content; scene data never becomes HTML. */
export function element(tag, className = '', text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = String(text ?? '');
  return node;
}

/** Scene actions must not accidentally submit a surrounding form. */
export function button(label, className = '', onClick) {
  const node = element('button', className, label);
  node.type = 'button';
  if (typeof onClick === 'function') node.addEventListener('click', onClick);
  return node;
}

/**
 * Map an intrinsic rectangle to TL/TR/BR/BL screen corners. Solve in normalized
 * coordinates to avoid unstable determinants, then return CSS column-major
 * matrix3d values. A projective denominator maps trapezoids without an affine
 * approximation. Concave, crossed, collapsed, and horizon-crossing quads fail.
 */
export function quadToMatrix(corners, width, height) {
  if (!Array.isArray(corners) || corners.length !== 4 || !Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) return null;
  if (!corners.every(point => point && Number.isFinite(point.x) && Number.isFinite(point.y))) return null;
  const origin = corners[0];
  const extent = Math.max(...corners.flatMap(point => [Math.abs(point.x - origin.x), Math.abs(point.y - origin.y)]));
  if (!Number.isFinite(extent) || extent < EPSILON) return null;
  const points = corners.map(point => ({ x: (point.x - origin.x) / extent, y: (point.y - origin.y) / extent }));
  let winding = 0;
  for (let i = 0; i < 4; i++) {
    const a = points[i], b = points[(i + 1) % 4], c = points[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) <= EPSILON || (winding && Math.sign(cross) !== winding)) return null;
    winding = Math.sign(cross);
  }
  const [p0, p1, p2, p3] = points;
  const dx1 = p1.x - p2.x, dx2 = p3.x - p2.x, dx3 = p0.x - p1.x + p2.x - p3.x;
  const dy1 = p1.y - p2.y, dy2 = p3.y - p2.y, dy3 = p0.y - p1.y + p2.y - p3.y;
  let perspectiveX = 0, perspectiveY = 0;
  if (Math.abs(dx3) > EPSILON || Math.abs(dy3) > EPSILON) {
    const determinant = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(determinant) <= EPSILON) return null;
    perspectiveX = (dx3 * dy2 - dx2 * dy3) / determinant;
    perspectiveY = (dx1 * dy3 - dx3 * dy1) / determinant;
  }
  if ([1, 1 + perspectiveX, 1 + perspectiveY, 1 + perspectiveX + perspectiveY].some(value => !Number.isFinite(value) || value <= EPSILON)) return null;
  const a = (p1.x - p0.x + perspectiveX * p1.x) * extent + origin.x * perspectiveX;
  const b = (p3.x - p0.x + perspectiveY * p3.x) * extent + origin.x * perspectiveY;
  const d = (p1.y - p0.y + perspectiveX * p1.y) * extent + origin.y * perspectiveX;
  const e = (p3.y - p0.y + perspectiveY * p3.y) * extent + origin.y * perspectiveY;
  const matrix = [
    a / width, d / width, 0, perspectiveX / width,
    b / height, e / height, 0, perspectiveY / height,
    0, 0, 1, 0,
    origin.x, origin.y, 0, 1,
  ];
  return matrix.every(Number.isFinite) ? matrix : null;
}

/** Attach an HTML lesson/photo to its plane without overriding responsive CSS. */
export function applySurface(node, surface, width, height) {
  const depthValid = surface?.depth === undefined || Number.isFinite(surface.depth);
  const matrix = surface?.visible === true && depthValid ? quadToMatrix(surface.corners, width, height) : null;
  node.hidden = !matrix;
  node.inert = !matrix;
  if (!matrix) { node.style.transform = ''; return false; }
  node.style.position = 'absolute';
  node.style.inset = '0';
  node.style.width = `${width}px`;
  node.style.height = `${height}px`;
  node.style.transformOrigin = '0 0';
  node.style.transform = `matrix3d(${matrix.join(',')})`;
  const depth = Math.max(-1, Math.min(1, surface.depth ?? 0));
  node.style.zIndex = String(Math.round((1 - depth) * 500) + 1);
  return true;
}

/** Only recognized YouTube video links become privacy-enhanced embed URLs. */
export function safeYouTubeEmbed(value) {
  if (typeof value !== 'string') return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.port) return null;
  let id = null;
  if (SHORT_YOUTUBE_HOSTS.has(url.hostname)) {
    id = url.pathname.match(/^\/([A-Za-z0-9_-]{11})\/?$/)?.[1];
  } else if (YOUTUBE_HOSTS.has(url.hostname)) {
    if (/^\/watch\/?$/.test(url.pathname) && url.searchParams.getAll('v').length === 1) id = url.searchParams.get('v');
    else id = url.pathname.match(/^\/(?:embed|shorts)\/([A-Za-z0-9_-]{11})\/?$/)?.[1];
  }
  return id && VIDEO_ID.test(id) ? `https://www.youtube-nocookie.com/embed/${id}?rel=0&playsinline=1` : null;
}

/**
 * Position semantic controls; hidden removes unavailable anchors from tab order.
 * Optional collision avoidance keeps clear anchors fixed, then moves crowded
 * labels to the nearest free vertical slot. Persistent navigation stays separate.
 */
export function positionHotspots(elements, points, { avoidOverlap = false } = {}) {
  const byId = new Map((Array.isArray(points) ? points : []).map(point => [point.id, point]));
  const bounds = { left: 35, right: window.innerWidth - 35, top: 115, bottom: window.innerHeight - 120 };
  const candidates = [];
  for (const [id, node] of elements) {
    const point = byId.get(id);
    const visible = Boolean(point?.visible && Number.isFinite(point.x) && Number.isFinite(point.y)
      && point.x > bounds.left && point.x < bounds.right && point.y > bounds.top && point.y < bounds.bottom);
    node.hidden = !visible;
    node.inert = !visible;
    if (visible) candidates.push({ node, point });
  }
  if (!avoidOverlap) {
    for (const { node, point } of candidates) node.style.transform = `translate(${point.x}px,${point.y}px) translate(-50%,-50%)`;
    return candidates.length;
  }

  // Reveal only this label collection, then read all sizes before writing any
  // positions. This avoids repeated write/read layout flushes during camera moves.
  const measured = candidates.map(candidate => {
    const { width, height } = candidate.node.getBoundingClientRect();
    return { ...candidate, width, height, left: candidate.point.x - width / 2, right: candidate.point.x + width / 2,
      minY: bounds.top + height / 2, maxY: bounds.bottom - height / 2 };
  }).filter(item => Number.isFinite(item.width) && Number.isFinite(item.height) && item.width > 0 && item.height > 0
    && item.left >= bounds.left && item.right <= bounds.right && item.minY <= item.maxY);
  const gap = 8;
  const placed = [], pending = [], positions = new Map();
  const collides = (item, y) => placed.some(rect => item.left < rect.right + gap && item.right > rect.left - gap
    && y - item.height / 2 < rect.bottom + gap && y + item.height / 2 > rect.top - gap);
  const place = (item, y) => {
    positions.set(item.node, y);
    placed.push({ left: item.left, right: item.right, top: y - item.height / 2, bottom: y + item.height / 2 });
  };

  // Reserve all usable original anchors before shifting any crowded label, so
  // a displaced label cannot unnecessarily push a later, already-clear label.
  for (const item of measured) {
    const y = item.point.y;
    if (y >= item.minY && y <= item.maxY && !collides(item, y)) place(item, y);
    else pending.push(item);
  }
  for (const item of pending) {
    const slots = [Math.max(item.minY, Math.min(item.maxY, item.point.y)), item.minY, item.maxY];
    for (const rect of placed) slots.push(rect.top - gap - item.height / 2, rect.bottom + gap + item.height / 2);
    // A consistent upward tie-break keeps overlapping anchors from flickering
    // between equally close slots as the camera reaches a stationary pose.
    slots.sort((a, b) => Math.abs(a - item.point.y) - Math.abs(b - item.point.y) || a - b);
    const y = slots.find(value => value >= item.minY && value <= item.maxY && !collides(item, value));
    if (y !== undefined) place(item, y);
  }
  for (const { node, point } of candidates) {
    const y = positions.get(node);
    node.hidden = y === undefined;
    node.inert = node.hidden;
    if (!node.hidden) node.style.transform = `translate(${point.x}px,${y}px) translate(-50%,-50%)`;
  }
  return positions.size;
}
