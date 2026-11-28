/** Escape author-provided strings before putting them into HTML or attributes. */
export function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}
export const e = escapeHtml;

/** Normalize a hosting subdirectory without allowing URL or traversal injection. */
export function normalizeBase(value = '') {
  const trimmed = String(value).trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed) return '';
  if (!/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(trimmed)) throw new Error('BASE_PATH must be a path such as /club-website.');
  return `/${trimmed}`;
}

/** Make all authored links work on both origin-root and GitHub project hosting. */
export function createUrls(base = '') {
  const prefix = normalizeBase(base);
  const asset = path => {
    if (typeof path !== 'string' || !path || /[\\?#]/.test(path) || path.split('/').includes('..')) throw new Error(`Invalid local asset path: ${path}`);
    return `${prefix}/${path.replace(/^\/+/, '')}`;
  };
  const page = (slug = '') => `${prefix}/${slug ? `${slug.replace(/^\/+|\/+$/g, '')}/` : ''}`;
  const href = value => {
    if (typeof value !== 'string' || !value.trim()) throw new Error('A link is missing its URL.');
    if (/^(https?:\/\/|mailto:)/i.test(value)) return value;
    if (value.startsWith('#')) return value;
    if (value.startsWith('/') && !value.startsWith('//')) return `${prefix}${value}`;
    throw new Error(`Unsupported link URL: ${value}`);
  };
  return { asset, page, href, base: prefix };
}

/** Preserve intentional heading line breaks while escaping all text. */
export const lines = value => String(value).split('\n').map(e).join('<br>');

/** Shared small icons use strokes and inherit the surrounding text color. */
export function icon(name, className = '') {
  const paths = {
    rocket: '<path d="M14 3c3-1 6-1 7 0 0 3-1 6-3 9l-6 6-6-6 8-9Z"/><path d="m7 11-4 1-1 5 5-1m6 1-1 5 5-1 1-5M6 18l-3 3m5-1-2 2"/><circle cx="16" cy="7" r="2"/>',
    orbit: '<circle cx="12" cy="12" r="6"/><ellipse cx="12" cy="12" rx="11" ry="4" transform="rotate(-35 12 12)"/>',
    draft: '<path d="m4 20 7-17 3 0 7 17M7 14h11M3 20h5m10 0h4M12 3V1"/><circle cx="12" cy="9" r="2"/>',
    tools: '<path d="m14 5 5-3-1 5-4 4-3-3 3-3ZM10 10l-7 7a2 2 0 0 0 3 3l7-7M3 3l4 2 1 3-2 2-3-2V3Zm11 11 6 6"/>',
    book: '<path d="M12 5c-4-3-8-2-10-1v15c4-1 7-1 10 1 3-2 6-2 10-1V4c-3-1-7-2-10 1Zm0 0v15"/>',
    play: '<path d="m9 5 11 7-11 7V5Z"/>',
    sliders: '<path d="M3 6h5m4 0h9M3 18h11m4 0h3"/><circle cx="10" cy="6" r="2"/><circle cx="16" cy="18" r="2"/>',
    instagram: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.5 6.5h.01"/>',
    linkedin: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 10v7m0-10v.01M11 17v-7m0 3c0-4 6-4 6 0v4"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
    star: '<path d="m12 1 2.7 7.3L22 12l-7.3 2.7L12 23l-2.7-8.3L2 12l7.3-3.7L12 1Z"/>',
    mail: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="m3 6 9 7 9-7"/>',
    plus: '<path d="M12 4v16M4 12h16"/>',
    reset: '<path d="M4 10a8 8 0 1 1 1 8M4 4v6h6"/>',
    hand: '<path d="M8 12V5a2 2 0 0 1 4 0v6-8a2 2 0 0 1 4 0v9-6a2 2 0 0 1 4 0v9c0 5-3 7-7 7-3 0-5-2-7-5l-3-5c-1-2 1-3 3-1l2 2Z"/>'
  };
  return `<svg class="icon ${e(className)}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.star}</svg>`;
}

export function button(label, href, variant = 'primary') {
  return `<a class="button button--${e(variant)}" href="${e(href)}">${e(label)}</a>`;
}

export function externalAttrs(url) {
  return /^https?:/.test(url) ? ' target="_blank" rel="noopener noreferrer"' : '';
}
