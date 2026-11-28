import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT_ROOT = fileURLToPath(new URL('../', import.meta.url));
const STATIONS = new Set(['rocket', 'club', 'projects', 'learn', 'gallery', 'join']);
const RESOURCE_TYPES = new Set(['Video', 'Guide', 'Tool guide', 'Reference']);
const PALETTE_COLORS = ['background', 'ground', 'groundDark', 'rock', 'ink', 'rocket', 'accent', 'secondary', 'glow'];
const RESERVED_SLUGS = new Set(['404', 'index', 'images', 'fonts', 'styles', 'scripts', 'vendor', 'assets', 'content', 'public', 'src', 'dist']);
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** Read editor-owned files and attach their filenames to helpful parsing errors. */
export function loadContent(root = PROJECT_ROOT) {
  function read(relative) {
    try { return JSON.parse(readFileSync(path.join(root, relative), 'utf8')); }
    catch (error) { throw new Error(`Cannot read ${relative}: ${error.message}`, { cause: error }); }
  }
  const pages = readdirSync(path.join(root, 'content/pages'))
    .filter(name => name.endsWith('.json') && !name.startsWith('_')).sort()
    .map(name => ({ ...read(`content/pages/${name}`), _sourceFile: `content/pages/${name}` }));
  return {
    site: read('content/site.json'),
    experience: read('content/experience.json'),
    resources: read('content/resources.json'),
    gallery: read('content/gallery.json'),
    classroom: read('content/classroom.json'),
    pages,
  };
}

/** Reject executable URLs, credentials, malformed origins, and control characters. */
export function validateExternalUrl(value, { originOnly = false } = {}) {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value) || /[\s\\\u0000-\u001f\u007f]/u.test(value)) return false;
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && Boolean(url.hostname) && !url.username && !url.password
      && (!originOnly || (url.pathname === '/' && !url.search && !url.hash));
  } catch { return false; }
}

/**
 * Validate author-edited data before replacing any generated output. Additional
 * metadata is permitted, but every value used by a renderer has a checked shape.
 * Text remains plain text and is escaped by the rendering layer.
 */
export function validateContent(content, { root = PROJECT_ROOT, checkFiles = true } = {}) {
  const errors = [];
  const fail = (at, message) => errors.push(`${at}: ${message}`);
  const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  function object(value, at) {
    if (!isObject(value)) { fail(at, 'must be an object'); return {}; }
    return value;
  }
  function string(value, at, { optional = false, empty = false } = {}) {
    if (value === undefined && optional) return;
    if (typeof value !== 'string' || (!empty && !value.trim())) fail(at, empty ? 'must be a text string' : 'must be a nonempty text string');
  }
  function fields(value, names, at) {
    const item = object(value, at);
    for (const name of names) string(item[name], `${at}.${name}`);
    return item;
  }
  function array(value, at, minimum = 0) {
    if (!Array.isArray(value)) { fail(at, 'must be an array'); return []; }
    if (value.length < minimum) fail(at, `needs at least ${minimum} item(s)`);
    return value;
  }
  function strings(value, at, minimum = 0) {
    array(value, at, minimum).forEach((item, index) => string(item, `${at}[${index}]`));
  }
  function external(value, at, options) {
    if (!validateExternalUrl(value, options)) fail(at, options?.originOnly ? 'must be an http(s) origin without a path prefix' : 'must be an http(s) URL without credentials or whitespace');
  }
  function localFile(value, at) {
    if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._/-]*$/.test(value)
      || value.split('/').some(part => !part || part === '.' || part === '..' || part.startsWith('.'))) {
      fail(at, 'must be a safe path inside public/, such as images/build-night.webp');
      return;
    }
    if (!checkFiles) return;
    const publicRoot = path.resolve(root, 'public');
    const target = path.resolve(publicRoot, value);
    if (!existsSync(target) || !statSync(target).isFile()) fail(at, `file is missing: public/${value}`);
    else if (!realpathSync(target).startsWith(`${realpathSync(publicRoot)}${path.sep}`)) fail(at, 'must stay inside public/');
  }
  function image(item, at) {
    localFile(item.src, `${at}.src`);
    string(item.alt, `${at}.alt`);
    string(item.caption, `${at}.caption`, { optional: true, empty: true });
  }
  function email(value, at) {
    if (value && (typeof value !== 'string' || !/^[^\s@<>"'?&#]+@[^\s@<>"'?&#]+\.[^\s@<>"'?&#]+$/.test(value))) fail(at, 'must be a single email address');
  }

  const data = object(content, 'content');
  const site = fields(data.site, ['name', 'description', 'location', 'logo'], 'site');
  localFile(site.logo, 'site.logo');
  string(site.email, 'site.email', { optional: true, empty: true });
  email(site.email, 'site.email');
  string(site.meetingDetails, 'site.meetingDetails', { optional: true, empty: true });
  for (const name of ['shortName', 'brandSubtitle', 'university', 'joinLabel']) string(site[name], `site.${name}`, { optional: true, empty: true });
  if (site.siteUrl !== undefined && site.siteUrl !== '') external(site.siteUrl, 'site.siteUrl', { originOnly: true });
  array(site.socials, 'site.socials').forEach((entry, index) => {
    const at = `site.socials[${index}]`;
    const social = fields(entry, ['label', 'icon'], at);
    external(social.url, `${at}.url`);
  });

  const experience = fields(data.experience, ['defaultPalette'], 'experience');
  const paletteIds = new Set();
  array(experience.palettes, 'experience.palettes', 1).forEach((raw, index) => {
    const at = `experience.palettes[${index}]`;
    const palette = fields(raw, ['id', 'label'], at);
    if (typeof palette.id !== 'string' || !SLUG.test(palette.id) || paletteIds.has(palette.id)) fail(`${at}.id`, 'must be a unique lowercase hyphenated ID');
    paletteIds.add(palette.id);
    for (const name of PALETTE_COLORS) {
      if (typeof palette[name] !== 'string' || !HEX_COLOR.test(palette[name])) fail(`${at}.${name}`, 'must be a six-digit #RRGGBB color');
    }
  });
  if (!paletteIds.has(experience.defaultPalette)) fail('experience.defaultPalette', 'must name an existing palette ID');
  fields(experience.labels, ['launch', 'reset', 'display', 'hint', 'subtitle'], 'experience.labels');

  const pages = array(data.pages, 'pages', 1);
  const slugs = new Set();
  for (const [index, rawPage] of pages.entries()) {
    const at = rawPage?._sourceFile || `pages[${index}]`;
    const page = fields(rawPage, ['title', 'description', 'template', 'station', 'heading'], at);
    if (typeof page.slug !== 'string' || (page.slug !== '' && !SLUG.test(page.slug))) fail(`${at}.slug`, 'use lowercase words joined by hyphens, or an empty string for home');
    else if (RESERVED_SLUGS.has(page.slug)) fail(`${at}.slug`, 'is reserved for generated files or assets');
    if (slugs.has(page.slug)) fail(`${at}.slug`, `duplicate route: /${page.slug}`);
    slugs.add(page.slug);
    if (page.template !== 'world') fail(`${at}.template`, `unsupported template: ${page.template}; use world`);
    if (!STATIONS.has(page.station)) fail(`${at}.station`, `unknown station: ${page.station}`);
    if (page.scene !== undefined && !['launch', 'classroom'].includes(page.scene)) fail(`${at}.scene`, 'must be launch or classroom');
    if (page.view !== undefined && (page.view !== 'gallery' || (page.scene || 'launch') !== 'launch')) fail(`${at}.view`, 'only gallery in the launch scene is supported');
    string(page.eyebrow, `${at}.eyebrow`, { optional: true, empty: true });
    string(page.intro, `${at}.intro`, { optional: true, empty: true });
    string(page.navLabel, `${at}.navLabel`, { optional: true });
    if (page.navOrder !== undefined && !Number.isFinite(page.navOrder)) fail(`${at}.navOrder`, 'must be a finite number');
  }
  if (!slugs.has('')) fail('pages', 'one homepage with an empty slug is required');
  for (const page of pages) {
    if (!page.sceneLink) continue;
    const at = `${page._sourceFile || page.slug}.sceneLink`;
    const sceneLink = fields(page.sceneLink, ['page', 'label'], at);
    if (!slugs.has(sceneLink.page)) fail(`${at}.page`, 'must name an existing page');
    if (sceneLink.transition !== undefined && sceneLink.transition !== 'launch') fail(`${at}.transition`, 'only launch is supported');
  }

  const resources = object(data.resources, 'resources');
  if (resources.verifiedOn !== undefined) {
    const date = resources.verifiedOn;
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))
      || new Date(date).toISOString().slice(0, 10) !== date) fail('resources.verifiedOn', 'use a valid YYYY-MM-DD date');
  }
  if (resources.editorNotes !== undefined) strings(resources.editorNotes, 'resources.editorNotes');
  const resourceIds = new Set();
  array(resources.resources, 'resources.resources').forEach((raw, index) => {
    const at = `resources.resources[${index}]`;
    const item = fields(raw, ['id', 'title', 'sourceTitle', 'provider', 'type', 'topic', 'level', 'description'], at);
    if (typeof item.id !== 'string' || !SLUG.test(item.id) || resourceIds.has(item.id)) fail(`${at}.id`, 'must be a unique lowercase hyphenated ID');
    resourceIds.add(item.id);
    if (!RESOURCE_TYPES.has(item.type)) fail(`${at}.type`, `unsupported resource format: ${item.type}`);
    external(item.url, `${at}.url`);
  });
  const primer = fields(resources.flightPrimer, ['title'], 'resources.flightPrimer');
  external(primer.source, 'resources.flightPrimer.source');
  array(primer.phases, 'resources.flightPrimer.phases').forEach((item, index) => fields(item, ['title', 'description'], `resources.flightPrimer.phases[${index}]`));
  const highPower = fields(resources.highPower, ['title', 'description'], 'resources.highPower');
  external(highPower.url, 'resources.highPower.url');

  const classroom = fields(data.classroom, ['title', 'eyebrow', 'welcomeTitle', 'welcomeHint'], 'classroom');
  const lessonIds = new Set();
  const lessonHotspots = new Set();
  const supportedLessons = new Set(['lesson-anatomy', 'lesson-stability', 'lesson-recovery', 'lesson-launch']);
  array(classroom.lessons, 'classroom.lessons', 1).forEach((raw, index) => {
    const at = `classroom.lessons[${index}]`;
    const lesson = fields(raw, ['id', 'hotspot', 'label', 'title', 'eyebrow'], at);
    if (!SLUG.test(lesson.id || '') || lessonIds.has(lesson.id)) fail(`${at}.id`, 'must be a unique lowercase hyphenated ID');
    if (!supportedLessons.has(lesson.hotspot) || lessonHotspots.has(lesson.hotspot)) fail(`${at}.hotspot`, 'must name a unique supported classroom station');
    lessonIds.add(lesson.id); lessonHotspots.add(lesson.hotspot);
    strings(lesson.paragraphs, `${at}.paragraphs`);
    array(lesson.resourceIds, `${at}.resourceIds`).forEach((id, resourceIndex) => {
      if (!resourceIds.has(id)) fail(`${at}.resourceIds[${resourceIndex}]`, `unknown resource ID: ${id}`);
    });
  });

  /** Keep content routes host-independent; the HTML layer adds BASE_PATH later. */
  function link(value, at) {
    if (typeof value !== 'string' || !value || /[\s\\\u0000-\u001f\u007f]/u.test(value)) { fail(at, 'must be a URL or a local route'); return; }
    if (/^https?:\/\//i.test(value)) { external(value, at); return; }
    if (/^mailto:/i.test(value)) {
      if (!value.slice(7)) fail(at, 'mailto: must include an email address');
      else {
        try { email(decodeURIComponent(value.slice(7)), at); }
        catch { fail(at, 'contains malformed URL encoding'); }
      }
      return;
    }
    if (value.startsWith('#') && value.length > 1) return;
    if (!value.startsWith('/') || value.startsWith('//')) { fail(at, 'use an http(s) URL, mailto:, or a local /page/ route'); return; }
    let pathname;
    let rawPath;
    try {
      pathname = decodeURIComponent(new URL(value, 'https://local.invalid').pathname);
      rawPath = decodeURIComponent(value.split(/[?#]/)[0]);
    } catch { fail(at, 'contains malformed URL encoding'); return; }
    if (rawPath.split('/').some(part => part === '.' || part === '..') || /[\\\u0000-\u001f\u007f]/u.test(rawPath) || rawPath.startsWith('//')) { fail(at, 'must not contain path traversal or control characters'); return; }
    const route = pathname.replace(/^\/+|\/+$/g, '');
    if (!slugs.has(route)) {
      const publicFile = path.resolve(root, 'public', route);
      if (!existsSync(publicFile) || !statSync(publicFile).isFile()) fail(at, `local destination does not exist: ${pathname}`);
      else localFile(route, at);
    }
  }

  /** Resolve reusable sections against known routes, assets, and resource IDs. */
  function sections(value, at) {
    array(value, at).forEach((raw, index) => {
      const here = `${at}[${index}]`;
      const section = object(raw, here);
      switch (section.type) {
        case 'prose':
          fields(section, ['title'], here);
          strings(section.paragraphs, `${here}.paragraphs`, 1);
          break;
        case 'links':
          fields(section, ['title'], here);
          array(section.items, `${here}.items`).forEach((rawItem, itemIndex) => {
            const itemAt = `${here}.items[${itemIndex}]`;
            const item = object(rawItem, itemAt);
            string(item.label || item.title, `${itemAt}.title`, {});
            string(item.label, `${itemAt}.label`, { optional: true });
            string(item.title, `${itemAt}.title`, { optional: true });
            string(item.description, `${itemAt}.description`, { optional: true, empty: true });
            link(item.url, `${itemAt}.url`);
          });
          break;
        case 'resources': {
          fields(section, ['title'], here);
          const selected = new Set();
          array(section.ids, `${here}.ids`).forEach((id, resourceIndex) => {
            const resourceAt = `${here}.ids[${resourceIndex}]`;
            if (typeof id !== 'string' || !resourceIds.has(id)) fail(resourceAt, `unknown resource ID: ${id}`);
            if (selected.has(id)) fail(resourceAt, `duplicate resource reference: ${id}`);
            selected.add(id);
          });
          break;
        }
        case 'image': image(section, here); break;
        case 'faq':
          fields(section, ['title'], here);
          array(section.items, `${here}.items`).forEach((item, itemIndex) => fields(item, ['question', 'answer'], `${here}.items[${itemIndex}]`));
          break;
        case 'cta':
          fields(section, ['title', 'description'], here);
          string(section.linkLabel, `${here}.linkLabel`, { optional: true });
          link(section.url, `${here}.url`);
          break;
        default: fail(`${here}.type`, `unsupported section: ${section.type}`);
      }
    });
  }
  for (const [index, rawPage] of pages.entries()) {
    const page = isObject(rawPage) ? rawPage : {};
    sections(page.sections, `${page._sourceFile || `pages[${index}]`}.sections`);
  }

  const gallery = object(data.gallery, 'gallery');
  array(gallery.photos, 'gallery.photos').forEach((raw, index) => {
    const at = `gallery.photos[${index}]`;
    const item = object(raw, at);
    image(item, at);
    string(item.category, `${at}.category`, { optional: true, empty: true });
    string(item.credit, `${at}.credit`, { optional: true, empty: true });
  });

  if (errors.length) {
    const error = new Error(`Content validation failed:\n${errors.map(message => `  • ${message}`).join('\n')}`);
    error.name = 'ContentValidationError';
    error.errors = errors;
    throw error;
  }
  return content;
}
